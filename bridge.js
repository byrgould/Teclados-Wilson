/**
 * BRIDGE OSC (WebSocket to UDP)
 *
 * Why does this file exist?
 * Web browsers block sending raw UDP packets (used by OSC) for security reasons.
 *
 * Solution:
 * 1. The browser sends notes using WebSocket (TCP) to this script.
 * 2. This script translates/forwards OSC buffers (and MIDI noteFloat events when
 *    oscEnabled is true) as binary OSC 1.0 datagrams over UDP (dgram) to
 *    SuperCollider or other audio software.
 */
const WebSocket = require('ws');
const dgram = require('dgram');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

// --- Configuration ---
const HTTP_PORT = parseInt(process.env.HTTP_PORT, 10) || 3000;
const WS_PORT = parseInt(process.env.WS_PORT, 10) || 8081;
const WS_MAX_PAYLOAD = 65536; // 64 KB max
const RATE_LIMIT_WINDOW_MS = 1000;
const RATE_LIMIT_MAX_MESSAGES = 600; // Max 600 events/second per client (enough for intense glissandi)
const ROOT_DIR = path.resolve(__dirname);

const BLOCKED_TOP_LEVEL_ENTRIES = new Set([
    'node_modules',
    'test',
    'bridge.js',
    'package.json',
    'package-lock.json',
    'run_bridge.bat',
    'run_bridge_mac.sh'
]);

const BLOCKED_EXTENSIONS = new Set(['.py', '.bat', '.sh']);

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.pdf': 'application/pdf'
};

function isPrivateIPv4(ip) {
    const match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!match) return false;
    const octets = match.slice(1).map(Number);
    if (octets.some(o => o < 0 || o > 255)) return false;
    if (octets[0] === 127) return true;
    if (octets[0] === 10) return true;
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
    if (octets[0] === 192 && octets[1] === 168) return true;
    return false;
}

function getLocalIPs() {
    const interfaces = os.networkInterfaces();
    const ips = new Set();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name] || []) {
            if (!iface.internal && iface.address) {
                ips.add(iface.address.toLowerCase().split('%')[0]);
            }
        }
    }
    return Array.from(ips);
}

function getLocalIP() {
    const ips = getLocalIPs();
    const privateV4 = ips.find(ip => isPrivateIPv4(ip) && !ip.startsWith('127.'));
    if (privateV4) return privateV4;
    const anyV4 = ips.find(ip => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip));
    return anyV4 || 'localhost';
}

// WebSocket Origin validation (CSWSH protection with LAN/IPv6/Bonjour iPad support)
function isAllowedOrigin(origin) {
    if (!origin) return true; // Local native clients or tools without Origin header
    try {
        const parsed = new URL(origin);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return false;
        }
        const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
        if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
            return true;
        }
        if (host.endsWith('.local') && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.local$/.test(host)) {
            return true;
        }
        if (host.startsWith('fe80:')) {
            return true;
        }
        return getLocalIPs().includes(host);
    } catch {
        return false;
    }
}

// Block dotfiles, node_modules, tests, server source, and launcher/helper scripts
function isAllowedHttpPath(relativePath) {
    const normalized = String(relativePath || '').replace(/\\/g, '/');
    const segments = normalized.split('/').filter(Boolean);
    if (segments.length === 0) return true;
    if (segments.some(seg => seg.startsWith('.'))) return false;
    if (BLOCKED_TOP_LEVEL_ENTRIES.has(segments[0].toLowerCase())) return false;
    const ext = path.extname(segments[segments.length - 1]).toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) return false;
    return true;
}

// Strict validation of allowed UDP targets (localhost, loopback, and RFC 1918 private subnets)
function isAllowedUdpHost(ip) {
    if (!ip || typeof ip !== 'string') return false;
    const cleanIp = ip.trim().toLowerCase();
    if (cleanIp === 'localhost' || cleanIp === '127.0.0.1' || cleanIp === '::1') return true;
    return isPrivateIPv4(cleanIp);
}

function normalizeUdpHost(host) {
    const clean = String(host || '127.0.0.1').trim().toLowerCase();
    if (clean === 'localhost' || clean === '::1') return '127.0.0.1';
    return clean;
}

function encodeOscString(str) {
    const content = Buffer.from(String(str), 'utf8');
    const paddedLen = Math.ceil((content.length + 1) / 4) * 4;
    const buf = Buffer.alloc(paddedLen);
    content.copy(buf);
    return buf;
}

function encodeOscMessage(address, types = '', args = []) {
    const addrBuf = encodeOscString(address);
    const typeTag = `,${types}`;
    const typeBuf = encodeOscString(typeTag);

    let argSize = 0;
    for (const t of types) {
        if (t === 'i' || t === 'f') argSize += 4;
    }
    const argBuf = Buffer.alloc(argSize);
    let offset = 0;
    for (let idx = 0; idx < types.length; idx++) {
        const t = types[idx];
        const val = Number(args[idx]);
        if (t === 'i') {
            argBuf.writeInt32BE(Number.isFinite(val) ? Math.trunc(val) : 0, offset);
            offset += 4;
        } else if (t === 'f') {
            argBuf.writeFloatBE(Number.isFinite(val) ? val : 0.0, offset);
            offset += 4;
        }
    }

    return Buffer.concat([addrBuf, typeBuf, argBuf]);
}

function createBridge({ httpPort = HTTP_PORT, wsPort = WS_PORT, silent = false } = {}) {
    const log = silent ? () => {} : (...args) => console.log(...args);
    const warn = silent ? () => {} : (...args) => console.warn(...args);
    const logError = silent ? () => {} : (...args) => console.error(...args);

    const server = http.createServer((req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, {
                'Content-Type': 'text/plain; charset=utf-8',
                'Allow': 'GET, HEAD',
                'X-Content-Type-Options': 'nosniff'
            });
            res.end('Method Not Allowed');
            return;
        }

        const rawUrl = (req.url || '/').split('?')[0];
        let decodedUrl;
        try {
            decodedUrl = decodeURIComponent(rawUrl);
        } catch {
            res.writeHead(400, {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-Content-Type-Options': 'nosniff'
            });
            res.end('Bad Request: Invalid URL encoding');
            return;
        }

        if (decodedUrl.includes('\0')) {
            res.writeHead(400, {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-Content-Type-Options': 'nosniff'
            });
            res.end('Bad Request: Null byte detected');
            return;
        }

        const safeUrlPath = path.normalize(decodedUrl);
        let relativePath = safeUrlPath === '/' ? 'index.html' : safeUrlPath.replace(/^(\.\.[\/\\])+/, '');
        if (relativePath.startsWith('/') || relativePath.startsWith('\\')) {
            relativePath = relativePath.slice(1);
        }
        if (!relativePath) relativePath = 'index.html';

        const resolvedPath = path.resolve(ROOT_DIR, relativePath);

        if (!resolvedPath.startsWith(ROOT_DIR + path.sep) && resolvedPath !== ROOT_DIR) {
            res.writeHead(403, {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-Content-Type-Options': 'nosniff'
            });
            res.end('Forbidden');
            return;
        }

        if (!isAllowedHttpPath(relativePath)) {
            res.writeHead(403, {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-Content-Type-Options': 'nosniff'
            });
            res.end('Forbidden');
            return;
        }

        const extname = String(path.extname(resolvedPath)).toLowerCase();
        const contentType = MIME_TYPES[extname] || 'application/octet-stream';
        const securityHeaders = {
            'Content-Type': contentType,
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'SAMEORIGIN',
            'Cache-Control': 'no-cache'
        };

        fs.stat(resolvedPath, (error, stats) => {
            if (error) {
                if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
                    res.writeHead(404, {
                        'Content-Type': 'text/plain; charset=utf-8',
                        'X-Content-Type-Options': 'nosniff'
                    });
                    res.end(req.method === 'HEAD' ? undefined : 'File not found');
                } else {
                    logError('[HTTP ERROR]', error.code, resolvedPath);
                    res.writeHead(500, {
                        'Content-Type': 'text/plain; charset=utf-8',
                        'X-Content-Type-Options': 'nosniff'
                    });
                    res.end(req.method === 'HEAD' ? undefined : 'Internal Server Error');
                }
                return;
            }

            if (!stats.isFile()) {
                res.writeHead(404, {
                    'Content-Type': 'text/plain; charset=utf-8',
                    'X-Content-Type-Options': 'nosniff'
                });
                res.end(req.method === 'HEAD' ? undefined : 'File not found');
                return;
            }

            const headers = { ...securityHeaders, 'Content-Length': stats.size };
            if (req.method === 'HEAD') {
                res.writeHead(200, headers);
                res.end();
                return;
            }

            res.writeHead(200, headers);
            const stream = fs.createReadStream(resolvedPath);
            stream.on('error', (streamErr) => {
                logError('[HTTP STREAM ERROR]', streamErr.code, resolvedPath);
                if (!res.headersSent) {
                    res.writeHead(500, {
                        'Content-Type': 'text/plain; charset=utf-8',
                        'X-Content-Type-Options': 'nosniff'
                    });
                    res.end('Internal Server Error');
                } else {
                    res.destroy(streamErr);
                }
            });
            stream.pipe(res);
        });
    });

    const udpClient = dgram.createSocket('udp4');
    let wss = null;
    let heartbeatInterval = null;
    let closed = false;

    server.on('error', (err) => {
        logError('[HTTP SERVER ERROR]', err.message);
    });

    udpClient.on('error', (err) => {
        logError('[UDP SOCKET ERROR]', err.message);
    });

    function start() {
        return new Promise((resolve, reject) => {
            const onStartError = (err) => reject(err);
            server.once('error', onStartError);

            server.listen(httpPort, '0.0.0.0', () => {
                server.removeListener('error', onStartError);

                wss = new WebSocket.Server({
                    port: wsPort,
                    maxPayload: WS_MAX_PAYLOAD,
                    verifyClient: (info, callback) => {
                        const origin = info.origin || info.req.headers.origin;
                        if (!isAllowedOrigin(origin)) {
                            warn(`[SECURITY BLOCKED] Conexión WebSocket rechazada desde Origin no autorizado: ${origin}`);
                            callback(false, 403, 'Forbidden Origin');
                            return;
                        }
                        callback(true);
                    }
                });

                wss.once('error', reject);
                wss.on('error', (err) => {
                    logError('[WS SERVER ERROR]', err.message);
                });

                wss.on('connection', (ws) => {
                    log('[BRIDGE] Teclado vinculado.');

                    ws.isAlive = true;
                    ws.on('pong', () => {
                        ws.isAlive = true;
                    });

                    let messageCount = 0;
                    let windowStart = Date.now();

                    ws.on('message', (data) => {
                        const now = Date.now();
                        if (now - windowStart > RATE_LIMIT_WINDOW_MS) {
                            windowStart = now;
                            messageCount = 0;
                        }
                        messageCount++;
                        if (messageCount > RATE_LIMIT_MAX_MESSAGES) {
                            warn('[SECURITY] Rate limit excedido para cliente WebSocket. Mensaje descartado.');
                            return;
                        }

                        try {
                            const msg = JSON.parse(data);

                            if (msg.type === 'osc') {
                                const targetPort = parseInt(msg.port, 10);
                                const targetHost = (msg.ip || '127.0.0.1').trim();

                                if (!targetPort || targetPort < 1 || targetPort > 65535) {
                                    warn(`[SECURITY] Descartado paquete OSC con puerto inválido: ${msg.port}`);
                                    return;
                                }

                                if (!isAllowedUdpHost(targetHost)) {
                                    warn(`[SECURITY BLOCKED] Intento de reenvío UDP no autorizado hacia: ${targetHost}:${targetPort}`);
                                    return;
                                }

                                if (!Array.isArray(msg.message) && !Buffer.isBuffer(msg.message)) {
                                    warn('[SECURITY] Mensaje OSC con formato de payload inválido.');
                                    return;
                                }

                                const buffer = Buffer.from(msg.message);
                                if (buffer.length > 65507) {
                                    warn('[SECURITY] Paquete OSC excede el tamaño máximo UDP permitido.');
                                    return;
                                }

                                udpClient.send(buffer, 0, buffer.length, targetPort, normalizeUdpHost(targetHost), (err) => {
                                    if (err) {
                                        logError('[UDP ERROR]', err);
                                    }
                                });
                            } else if (msg.type === 'midi') {
                                log(`[MIDI EVENT] ${String(msg.event).toUpperCase()} -> Ch: ${parseInt(msg.channel, 10) || 1}, Nota: ${parseInt(msg.note, 10) || 0}, Vel: ${msg.velocity !== undefined ? parseInt(msg.velocity, 10) : 127}`);

                                if (
                                    msg.oscEnabled === true &&
                                    (msg.event === 'noteon' || msg.event === 'noteoff') &&
                                    typeof msg.noteFloat === 'number' &&
                                    Number.isFinite(msg.noteFloat)
                                ) {
                                    const targetHost = (typeof msg.ip === 'string' && msg.ip.trim()) || '127.0.0.1';
                                    const targetPort = parseInt(msg.port, 10) || 57120;

                                    if (targetPort < 1 || targetPort > 65535) {
                                        warn(`[SECURITY] Descartado /mnote con puerto inválido: ${msg.port}`);
                                        return;
                                    }

                                    if (!isAllowedUdpHost(targetHost)) {
                                        warn(`[SECURITY BLOCKED] Intento de reenvío UDP no autorizado hacia: ${targetHost}:${targetPort}`);
                                        return;
                                    }

                                    const vel = msg.event === 'noteoff'
                                        ? 0.0
                                        : (Number.isFinite(Number(msg.velocity)) ? Number(msg.velocity) : 127.0);
                                    const oscPacket = encodeOscMessage('/mnote', 'ff', [msg.noteFloat, vel]);
                                    udpClient.send(oscPacket, 0, oscPacket.length, targetPort, normalizeUdpHost(targetHost), (err) => {
                                        if (err) {
                                            logError('[UDP ERROR]', err);
                                        }
                                    });
                                }
                            }
                        } catch (e) {
                            logError('[PROCESS ERROR]', e.message);
                        }
                    });

                    ws.on('close', () => {
                        log('[BRIDGE] Teclado desvinculado.');
                    });
                });

                heartbeatInterval = setInterval(() => {
                    wss.clients.forEach((ws) => {
                        if (ws.isAlive === false) {
                            log('[BRIDGE] Terminando cliente WebSocket zombi inactivo.');
                            return ws.terminate();
                        }
                        ws.isAlive = false;
                        ws.ping();
                    });
                }, 30000);

                wss.on('close', () => {
                    if (heartbeatInterval) {
                        clearInterval(heartbeatInterval);
                        heartbeatInterval = null;
                    }
                });

                wss.once('listening', () => {
                    wss.removeListener('error', reject);
                    const actualHttpPort = server.address().port;
                    const actualWsPort = wss.address().port;
                    const localIp = getLocalIP();
                    log('=========================================');
                    log('   WILSON T41 - MASTER BRIDGE - v1.1    ');
                    log('=========================================');
                    log(`[HTTP] Interfaz: http://${localIp}:${actualHttpPort}`);
                    log(`[WS]   Puente:   ws://${localIp}:${actualWsPort}`);
                    log('-----------------------------------------');
                    log('Instrucciones para iPad:');
                    log('1. Conectá el iPad a la misma red Wi-Fi.');
                    log(`2. Abrí Safari e ingresá: http://${localIp}:${actualHttpPort}`);
                    log('=========================================');
                    resolve({ httpPort: actualHttpPort, wsPort: actualWsPort });
                });
            });
        });
    }

    function close() {
        if (closed) return Promise.resolve();
        closed = true;

        if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
            heartbeatInterval = null;
        }

        const closeTasks = [];

        if (wss) {
            for (const client of wss.clients) {
                try {
                    client.terminate();
                } catch {}
            }
            closeTasks.push(new Promise((resolve) => {
                wss.close(() => resolve());
            }));
        }

        if (server.listening) {
            closeTasks.push(new Promise((resolve) => {
                server.close(() => resolve());
            }));
        }

        closeTasks.push(new Promise((resolve) => {
            try {
                udpClient.close(() => resolve());
            } catch {
                resolve();
            }
        }));

        return Promise.all(closeTasks).then(() => undefined);
    }

    return { server, get wss() { return wss; }, udpClient, start, close };
}

if (require.main === module) {
    const bridge = createBridge();
    bridge.start().catch((err) => {
        console.error('[BRIDGE START ERROR]', err.message);
        process.exit(1);
    });

    const shutdown = () => {
        console.log('\n[BRIDGE] Cerrando servidores...');
        bridge.close().then(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

module.exports = {
    createBridge,
    encodeOscMessage,
    isAllowedUdpHost,
    isAllowedOrigin,
    isAllowedHttpPath,
    getLocalIP,
    getLocalIPs,
    HTTP_PORT,
    WS_PORT,
    WS_MAX_PAYLOAD,
    RATE_LIMIT_MAX_MESSAGES
};
