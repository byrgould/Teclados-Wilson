const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

class MockWebSocket {
    static OPEN = 1;
    static CLOSED = 3;
    static instances = [];

    constructor(url) {
        this.url = url;
        this.readyState = 0;
        this.binaryType = '';
        this.sent = [];
        this.closed = false;
        this.onopen = null;
        this.onmessage = null;
        this.onclose = null;
        this.onerror = null;
        MockWebSocket.instances.push(this);
    }

    open() {
        this.readyState = MockWebSocket.OPEN;
        if (this.onopen) this.onopen();
    }

    receive(data) {
        if (this.onmessage) this.onmessage({ data });
    }

    send(data) {
        this.sent.push(data);
    }

    close() {
        this.closed = true;
        this.readyState = MockWebSocket.CLOSED;
        if (this.onclose) this.onclose();
    }
}

function createFixtureDom() {
    return new JSDOM(`<!DOCTYPE html><html><body>
        <span id="osc-led-send"></span>
        <span id="osc-led-link"></span>
        <input id="osc-ip" value="127.0.0.1">
        <input id="osc-port" value="57120">
        <input id="osc-toggle" type="checkbox">
        <select id="osc-octave">
            <option value="0.0" selected>0.0</option>
            <option value="1.0">1.0</option>
        </select>
        <button id="btn-panic-notes">All Notes Off</button>
        <button id="btn-panic-sound">All Sound Off</button>
        <div id="osc-monitor"></div>
    </body></html>`, { url: 'http://127.0.0.1:8080/' });
}

describe('Shared OSC Client (osc-client.js)', () => {
    test('OSCMessage.encode produces 4-byte padded OSC 1.0 binary buffer', async () => {
        const { OSCMessage } = await import('../osc-client.js');
        const msg = new OSCMessage('/mnote', 'ff', [172.0, 127.0]);
        const bytes = new Uint8Array(msg.encode());
        const expected = new Uint8Array(20);
        const buf = Buffer.from(expected.buffer);
        buf.write('/mnote\0\0', 0, 'ascii');
        buf.write(',ff\0', 8, 'ascii');
        buf.writeFloatBE(172.0, 12);
        buf.writeFloatBE(127.0, 16);
        assert.deepEqual(bytes, expected);
    });

    test('initOscClient exposes globals, formats monitor safely (max 3), and sends only when enabled and linked', async () => {
        const { initOscClient } = await import('../osc-client.js');
        MockWebSocket.instances = [];
        const dom = createFixtureDom();
        const { window, document } = dom.window;
        const client = initOscClient({
            precision: 2,
            doc: document,
            win: window,
            WebSocketImpl: MockWebSocket,
            reconnectMs: 60000,
            hexGrid: { releaseAllNotes() {} }
        });

        try {
            assert.equal(typeof window.oscStatus, 'object');
            assert.equal(typeof window.dispatchOSC, 'function');

            const ws = MockWebSocket.instances[0];
            assert.equal(ws.url, 'ws://127.0.0.1:8081');

            // Not enabled or linked yet -> monitor updates, nothing sent
            window.dispatchOSC('/a', 'f', [1.234]);
            assert.equal(ws.sent.length, 0);

            ws.open();
            assert.equal(window.oscStatus.linked, true);
            const toggle = document.getElementById('osc-toggle');
            toggle.checked = true;
            toggle.dispatchEvent(new window.Event('change'));
            assert.equal(window.oscStatus.enabled, true);

            window.dispatchOSC('/mnote', 'ff', [172.5, 127]);
            assert.equal(ws.sent.length, 1);
            const payload = JSON.parse(ws.sent[0]);
            assert.equal(payload.type, 'osc');
            assert.equal(payload.ip, '127.0.0.1');
            assert.equal(payload.port, 57120);
            assert.ok(Array.isArray(payload.message));

            // Monitor keeps only last 3 entries and uses precision=2
            window.dispatchOSC('/m1', 'f', [1]);
            window.dispatchOSC('/m2', 'f', [2]);
            window.dispatchOSC('/m3', 'f', [3]);
            const monitorText = document.getElementById('osc-monitor').textContent;
            assert.ok(!monitorText.includes('/mnote'));
            assert.ok(monitorText.includes('[/m1, 1.00]'));
            assert.ok(monitorText.includes('[/m2, 2.00]'));
            assert.ok(monitorText.includes('[/m3, 3.00]'));
        } finally {
            client.destroy();
        }
    });

    test('reconnect timer guard prevents duplicate timers and detaches old socket handlers', async () => {
        const { initOscClient } = await import('../osc-client.js');
        MockWebSocket.instances = [];
        const dom = createFixtureDom();
        const { window, document } = dom.window;
        const client = initOscClient({
            doc: document,
            win: window,
            WebSocketImpl: MockWebSocket,
            reconnectMs: 30,
            hexGrid: { releaseAllNotes() {} }
        });

        try {
            const firstWs = MockWebSocket.instances[0];
            assert.equal(MockWebSocket.instances.length, 1);

            // Reconnecting immediately must detach firstWs handlers so closing it does NOT schedule extra reconnects
            client.reconnect();
            assert.equal(MockWebSocket.instances.length, 2);
            assert.equal(firstWs.closed, true);

            const secondWs = MockWebSocket.instances[1];
            secondWs.close();
            // Even if close fires again, only one reconnect timer should run
            secondWs.onclose();

            await new Promise((r) => setTimeout(r, 70));
            assert.equal(MockWebSocket.instances.length, 3);
        } finally {
            client.destroy();
        }
    });

    test('forwards onMessage, respects bindOctaveSelect, and wires panic buttons to releaseAllNotes', async () => {
        const { initOscClient } = await import('../osc-client.js');
        MockWebSocket.instances = [];

        // Case 1: bindOctaveSelect = true
        const dom1 = createFixtureDom();
        let releaseCount1 = 0;
        const receivedMsgs = [];
        const client1 = initOscClient({
            bindOctaveSelect: true,
            doc: dom1.window.document,
            win: dom1.window,
            WebSocketImpl: MockWebSocket,
            reconnectMs: 60000,
            hexGrid: { releaseAllNotes() { releaseCount1++; } },
            onMessage: (evt, ctx) => {
                receivedMsgs.push(evt.data);
                ctx.updateOscMonitor('custom-msg');
            }
        });

        try {
            const ws1 = MockWebSocket.instances[0];
            ws1.open();
            const toggle1 = dom1.window.document.getElementById('osc-toggle');
            toggle1.checked = true;
            toggle1.dispatchEvent(new dom1.window.Event('change'));

            ws1.receive('{"type":"midi_control"}');
            assert.deepEqual(receivedMsgs, ['{"type":"midi_control"}']);
            assert.ok(dom1.window.document.getElementById('osc-monitor').textContent.includes('custom-msg'));

            const octSelect1 = dom1.window.document.getElementById('osc-octave');
            octSelect1.value = '1.0';
            octSelect1.dispatchEvent(new dom1.window.Event('change'));
            assert.equal(ws1.sent.length, 1);

            dom1.window.document.getElementById('btn-panic-notes').click();
            assert.equal(releaseCount1, 1);
            assert.equal(ws1.sent.length, 1);

            dom1.window.document.getElementById('btn-panic-sound').click();
            assert.equal(releaseCount1, 2);
            assert.equal(ws1.sent.length, 2);
        } finally {
            client1.destroy();
        }

        // Case 2: bindOctaveSelect = false (centaur.html)
        const dom2 = createFixtureDom();
        const client2 = initOscClient({
            bindOctaveSelect: false,
            doc: dom2.window.document,
            win: dom2.window,
            WebSocketImpl: MockWebSocket,
            reconnectMs: 60000,
            hexGrid: { releaseAllNotes() {} }
        });

        try {
            const ws2 = MockWebSocket.instances[1];
            ws2.open();
            const toggle2 = dom2.window.document.getElementById('osc-toggle');
            toggle2.checked = true;
            toggle2.dispatchEvent(new dom2.window.Event('change'));

            const octSelect2 = dom2.window.document.getElementById('osc-octave');
            octSelect2.value = '1.0';
            octSelect2.dispatchEvent(new dom2.window.Event('change'));
            assert.equal(ws2.sent.length, 0);
        } finally {
            client2.destroy();
        }
    });
});
