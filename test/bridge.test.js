const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const dgram = require('node:dgram');
const WebSocket = require('ws');
const {
    createBridge,
    encodeOscMessage,
    isAllowedUdpHost,
    isAllowedOrigin
} = require('../bridge.js');

function httpRequest(port, method, reqPath) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: reqPath,
            method
        }, (res) => {
            res.resume();
            res.on('end', () => resolve(res));
        });
        req.on('error', reject);
        req.end();
    });
}

describe('Bridge Security & Network Tests', () => {
    let bridge;
    let ports;

    before(async () => {
        bridge = createBridge({ httpPort: 0, wsPort: 0, silent: true });
        ports = await bridge.start();
    });

    after(async () => {
        if (bridge) {
            await bridge.close();
        }
    });

    describe('isAllowedUdpHost', () => {
        test('permite localhost y loopbacks', () => {
            assert.equal(isAllowedUdpHost('localhost'), true);
            assert.equal(isAllowedUdpHost('127.0.0.1'), true);
            assert.equal(isAllowedUdpHost('::1'), true);
        });

        test('permite rangos privados RFC 1918', () => {
            assert.equal(isAllowedUdpHost('192.168.1.50'), true);
            assert.equal(isAllowedUdpHost('10.0.0.1'), true);
            assert.equal(isAllowedUdpHost('172.20.10.2'), true);
        });

        test('bloquea IPs públicas e internet abierta', () => {
            assert.equal(isAllowedUdpHost('8.8.8.8'), false);
            assert.equal(isAllowedUdpHost('1.1.1.1'), false);
            assert.equal(isAllowedUdpHost('142.250.190.46'), false);
            assert.equal(isAllowedUdpHost(''), false);
            assert.equal(isAllowedUdpHost(null), false);
        });
    });

    describe('isAllowedOrigin', () => {
        test('permite orígenes locales, IPv6 loopback, link-local y Bonjour .local', () => {
            assert.equal(isAllowedOrigin(undefined), true);
            assert.equal(isAllowedOrigin('http://localhost:3000'), true);
            assert.equal(isAllowedOrigin('http://127.0.0.1:3000'), true);
            assert.equal(isAllowedOrigin('http://[::1]:3000'), true);
            assert.equal(isAllowedOrigin('http://Byrons-MacBook-Pro.local:8080'), true);
            assert.equal(isAllowedOrigin('http://[fe80::1]:8080'), true);
        });

        test('bloquea orígenes externos maliciosos y esquemas no HTTP (anti-CSWSH)', () => {
            assert.equal(isAllowedOrigin('http://evil.com'), false);
            assert.equal(isAllowedOrigin('https://attacker.site:8080'), false);
            assert.equal(isAllowedOrigin('http://evil.local.attacker.com'), false);
            assert.equal(isAllowedOrigin('javascript:alert(1)'), false);
            assert.equal(isAllowedOrigin('not-a-valid-url'), false);
        });
    });

    describe('HTTP Server Hardening', () => {
        test('responde 405 Method Not Allowed a métodos no-GET/HEAD', async () => {
            const res = await httpRequest(ports.httpPort, 'POST', '/index.html');
            assert.equal(res.statusCode, 405);
            assert.equal(res.headers['x-content-type-options'], 'nosniff');
        });

        test('bloquea intentos de Path Traversal', async () => {
            const res = await httpRequest(ports.httpPort, 'GET', '/../../../../Windows/win.ini');
            assert.ok(res.statusCode === 403 || res.statusCode === 404);
            assert.equal(res.headers['x-content-type-options'], 'nosniff');
        });

        test('bloquea peticiones con null byte', async () => {
            const res = await httpRequest(ports.httpPort, 'GET', '/index.html%00.png');
            assert.equal(res.statusCode, 400);
        });

        test('bloquea acceso HTTP a archivos internos con 403', async () => {
            const blockedPaths = [
                '/.git/config',
                '/.env',
                '/package.json',
                '/bridge.js',
                '/node_modules/ws/package.json'
            ];
            for (const reqPath of blockedPaths) {
                const res = await httpRequest(ports.httpPort, 'GET', reqPath);
                assert.equal(res.statusCode, 403, `Expected 403 for ${reqPath}, got ${res.statusCode}`);
                assert.equal(res.headers['x-content-type-options'], 'nosniff');
            }
        });

        test('sirve archivos estáticos válidos con Content-Length y cabeceras de seguridad', async () => {
            const res = await httpRequest(ports.httpPort, 'GET', '/index.html');
            assert.equal(res.statusCode, 200);
            assert.ok(Number(res.headers['content-length']) > 0);
            assert.equal(res.headers['x-content-type-options'], 'nosniff');
            assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
        });
    });

    describe('OSC Encoding & MIDI-to-OSC UDP Forwarding', () => {
        test('encodeOscMessage produce layout binario OSC 1.0 alineado a 4 bytes', () => {
            const buf = encodeOscMessage('/mnote', 'ff', [172.0, 127.0]);
            const expected = Buffer.alloc(20);
            expected.write('/mnote\0\0', 0, 'ascii');
            expected.write(',ff\0', 8, 'ascii');
            expected.writeFloatBE(172.0, 12);
            expected.writeFloatBE(127.0, 16);
            assert.deepEqual(buf, expected);
        });

        test('reenvía eventos midi con oscEnabled=true como /mnote por UDP y omite cuando oscEnabled=false', async () => {
            const receiver = dgram.createSocket('udp4');
            await new Promise((resolve) => receiver.bind(0, '127.0.0.1', resolve));
            const udpPort = receiver.address().port;

            const ws = new WebSocket(`ws://127.0.0.1:${ports.wsPort}`, {
                origin: `http://127.0.0.1:${ports.httpPort}`
            });
            await new Promise((resolve, reject) => {
                ws.once('open', resolve);
                ws.once('error', reject);
            });

            try {
                const received = [];
                receiver.on('message', (msg) => received.push(Buffer.from(msg)));

                ws.send(JSON.stringify({
                    type: 'midi',
                    event: 'noteon',
                    channel: 1,
                    note: 60,
                    velocity: 127,
                    noteFloat: 172.0,
                    oscEnabled: true,
                    ip: '127.0.0.1',
                    port: udpPort
                }));

                await new Promise((resolve, reject) => {
                    const timeout = setTimeout(() => reject(new Error('Timed out waiting for UDP /mnote')), 1000);
                    receiver.once('message', () => {
                        clearTimeout(timeout);
                        resolve();
                    });
                });

                assert.equal(received.length, 1);
                assert.deepEqual(received[0], encodeOscMessage('/mnote', 'ff', [172.0, 127.0]));

                ws.send(JSON.stringify({
                    type: 'midi',
                    event: 'noteon',
                    channel: 1,
                    note: 60,
                    velocity: 127,
                    noteFloat: 172.0,
                    oscEnabled: false,
                    ip: '127.0.0.1',
                    port: udpPort
                }));

                await new Promise((resolve) => setTimeout(resolve, 150));
                assert.equal(received.length, 1);
            } finally {
                ws.close();
                await new Promise((resolve) => receiver.close(resolve));
            }
        });
    });
});
