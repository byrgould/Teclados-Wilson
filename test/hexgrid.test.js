const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

describe('HexGrid Lifecycle & Microtonal Kinematics Tests', () => {
    let dom;
    let window;
    let document;
    let HexGrid;

    beforeEach(async () => {
        dom = new JSDOM(`<!DOCTYPE html><html><body><div id="grid-container"></div></body></html>`, {
            url: 'http://localhost:3000/'
        });
        window = dom.window;
        document = window.document;
        global.window = window;
        global.document = document;
        global.DOMParser = window.DOMParser;
        global.TextEncoder = require('util').TextEncoder;

        const mod = await import('../hexgrid.js');
        HexGrid = mod.default;
        HexGrid.activeNotesMap.clear();
        HexGrid._boundDoc = null;
    });

    test('wilsonWalk y getWilsonVector calculan cinemática bidireccional correctamente', () => {
        HexGrid.config.cols = 10;
        HexGrid.config.rows = 10;
        HexGrid.config.totalCells = 100;
        HexGrid.generate();
        
        // Caminata desde (0,0) con dx=2, dy=1
        const target = HexGrid.wilsonWalk(0, 0, 2, 1);
        assert.ok(target.col >= 0 && target.row >= 0);

        // Vector inverso
        const vector = HexGrid.getWilsonVector(0, 0, target.col, target.row);
        assert.equal(vector.dx, 2);
        assert.equal(vector.dy, 1);
    });

    test('setText sanitiza y renderiza tspan de forma segura sin raw innerHTML', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 3;
        HexGrid.config.rows = 3;
        HexGrid.config.totalCells = 9;
        HexGrid.generate();
        HexGrid.render(container);

        const hex = HexGrid.hexagons[0];
        assert.ok(hex);

        // Actualizar con markup tspan seguro
        HexGrid.setText(hex.id, '<tspan dy="-0.3em">53</tspan>');
        assert.equal(hex.textNode.children.length, 1);
        assert.equal(hex.textNode.children[0].tagName.toLowerCase(), 'tspan');
        assert.equal(hex.textNode.children[0].textContent, '53');
    });

    test('releaseAllNotes dispara Note Off y limpia activeNotesMap', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 3;
        HexGrid.config.rows = 3;
        HexGrid.config.totalCells = 9;
        HexGrid.generate();
        HexGrid.render(container);

        let oscCalls = [];
        window.dispatchOSC = (addr, types, args) => {
            oscCalls.push({ addr, types, args });
        };

        const hex = HexGrid.hexagons[0];
        hex.noteDegree = 12;
        hex.noteOctave = 0;

        // Encender nota
        hex.turnOn();
        assert.equal(hex.isPressed, true);
        assert.equal(HexGrid.activeNotesMap.size > 0, true);

        // Disparar liberación general
        HexGrid.releaseAllNotes();
        assert.equal(hex.isPressed, false);
        assert.equal(HexGrid.activeNotesMap.size, 0);

        // Debe registrar la nota apagada y el panic /allnotesoff
        const panicCall = oscCalls.find(c => c.addr === '/allnotesoff');
        assert.ok(panicCall, 'Debe haber disparado /allnotesoff');
    });

    test('Page Visibility API apaga notas cuando document.hidden es true', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 3;
        HexGrid.config.rows = 3;
        HexGrid.config.totalCells = 9;
        HexGrid.generate();
        HexGrid.render(container);

        let oscPanic = false;
        window.dispatchOSC = (addr) => {
            if (addr === '/allnotesoff') oscPanic = true;
        };

        HexGrid.initVisibilityHandler(document, window);

        const hex = HexGrid.hexagons[1];
        hex.turnOn();
        assert.equal(hex.isPressed, true);

        // Simular que el usuario apaga la pantalla del iPad o minimiza la pestaña
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new window.Event('visibilitychange'));

        assert.equal(hex.isPressed, false);
        assert.equal(oscPanic, true);
    });

    test('pinch-to-zoom with two touches clamps zoom without throwing ReferenceError', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 5;
        HexGrid.config.rows = 5;
        HexGrid.config.totalCells = 25;
        HexGrid.generate();
        HexGrid.render(container);

        const svg = container.querySelector('svg');
        const viewportGroup = svg.querySelector('#viewport-group');

        const touchStart = new window.Event('touchstart', { bubbles: true, cancelable: true });
        Object.defineProperty(touchStart, 'touches', {
            value: [{ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 100 }]
        });
        svg.dispatchEvent(touchStart);

        const touchMove = new window.Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperty(touchMove, 'touches', {
            value: [{ clientX: 50, clientY: 100 }, { clientX: 250, clientY: 100 }]
        });
        assert.doesNotThrow(() => svg.dispatchEvent(touchMove));

        const transform = viewportGroup.getAttribute('transform') || '';
        assert.match(transform, /scale\(2\)/);
    });

    test('pan and zoom respect updated viewBox after autoCropSvg', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 5;
        HexGrid.config.rows = 5;
        HexGrid.config.totalCells = 25;
        HexGrid.generate();
        HexGrid.render(container);

        const svg = container.querySelector('svg');
        const viewportGroup = svg.querySelector('#viewport-group');
        svg.setAttribute('viewBox', '200 100 300 200');
        svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 200 });

        const touchStart = new window.Event('touchstart', { bubbles: true, cancelable: true });
        Object.defineProperty(touchStart, 'touches', {
            value: [{ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 100 }]
        });
        svg.dispatchEvent(touchStart);

        const touchMove = new window.Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperty(touchMove, 'touches', {
            value: [{ clientX: 50, clientY: 100 }, { clientX: 250, clientY: 100 }]
        });
        svg.dispatchEvent(touchMove);

        // At zoom=2 with viewBox x=200, width=300: maxPanX = 200*(1-2) = -200, minPanX = 500*(1-2) = -500
        const wheelEvent = new window.Event('wheel', { bubbles: true, cancelable: true });
        Object.defineProperty(wheelEvent, 'deltaX', { value: -1000 });
        Object.defineProperty(wheelEvent, 'deltaY', { value: 0 });
        svg.dispatchEvent(wheelEvent);

        const transform = viewportGroup.getAttribute('transform') || '';
        const match = transform.match(/translate\(([-\d.]+),\s*([-\d.]+)\)\s*scale\(([-\d.]+)\)/);
        assert.ok(match, `Expected translate/scale transform, got: ${transform}`);
        const panX = parseFloat(match[1]);
        const panY = parseFloat(match[2]);
        assert.ok(panX <= -200 && panX >= -500, `panX ${panX} should be clamped within [-500, -200]`);
        assert.ok(panY <= -100 && panY >= -300, `panY ${panY} should be clamped within [-300, -100]`);
    });

    test('turnOff dispatches the same midiNote sent on turnOn even if base note changes while held', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 3;
        HexGrid.config.rows = 3;
        HexGrid.config.totalCells = 9;
        HexGrid.generate();
        HexGrid.render(container);

        const midiCalls = [];
        window.userBaseMidiNote = 60;
        window.getActiveEdo = () => 12;
        window.getOscBaseFloat = () => 100.0;
        window.dispatchMIDI = (event, note, velocity, noteFloat) => {
            midiCalls.push({ event, note, velocity, noteFloat });
        };

        const hex = HexGrid.hexagons[0];
        hex.noteDegree = 7;
        hex.noteOctave = 0;

        hex.turnOn();
        window.userBaseMidiNote = 72;
        hex.turnOff();

        assert.equal(midiCalls.length, 2);
        assert.equal(midiCalls[0].event, 'noteon');
        assert.equal(midiCalls[0].note, 67);
        assert.equal(midiCalls[1].event, 'noteoff');
        assert.equal(midiCalls[1].note, 67);
    });

    test('clearText clears text, noteDegree, noteOctave, and textNode content', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 3;
        HexGrid.config.rows = 3;
        HexGrid.config.totalCells = 9;
        HexGrid.generate();
        HexGrid.render(container);

        const hex = HexGrid.hexagons[0];
        HexGrid.setNoteData(hex.id, '5', 1);
        assert.equal(hex.noteDegree, 5);
        assert.equal(hex.noteOctave, 1);

        HexGrid.clearText(hex.id);
        assert.equal(hex.text, '');
        assert.equal(hex.noteDegree, undefined);
        assert.equal(hex.noteOctave, undefined);
        assert.equal(hex.textNode.textContent, '');
    });

    test('generate populates hexById Map for O(1) getHex and setText lookups', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 4;
        HexGrid.config.rows = 4;
        HexGrid.config.totalCells = 16;
        HexGrid.generate();
        HexGrid.render(container);

        assert.ok(HexGrid.hexById instanceof Map);
        assert.equal(HexGrid.hexById.size, 16);
        const hex = HexGrid.getHex(2, 3);
        assert.equal(hex, HexGrid.hexById.get('hex-2-3'));
        HexGrid.setText('hex-2-3', '11');
        assert.equal(hex.textNode.textContent, '11');
    });

    test('MIDI config UI injector attaches to #panel-content and #side-panel', async () => {
        const { injectMidiConfigUI } = await import('../hexgrid.js');
        assert.equal(typeof injectMidiConfigUI, 'function');

        for (const panelId of ['panel-content', 'side-panel']) {
            const localDom = new JSDOM(`<!DOCTYPE html><html><body><div id="${panelId}"></div></body></html>`, {
                url: 'http://localhost:3000/'
            });
            injectMidiConfigUI(localDom.window.document, localDom.window);
            assert.ok(localDom.window.document.getElementById('global-midi-channel'), `missing select in #${panelId}`);
            assert.ok(localDom.window.document.getElementById('global-midi-base'), `missing base input in #${panelId}`);
            // Idempotent when invoked twice
            injectMidiConfigUI(localDom.window.document, localDom.window);
            assert.equal(localDom.window.document.querySelectorAll('#global-midi-channel').length, 1);
        }
    });

    test('releaseAllNotes dispatches /allnotesoff plus MIDI controlchange 123 and panic', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 3;
        HexGrid.config.rows = 3;
        HexGrid.config.totalCells = 9;
        HexGrid.generate();
        HexGrid.render(container);

        const oscCalls = [];
        const midiCalls = [];
        window.dispatchOSC = (addr, types, args) => oscCalls.push({ addr, types, args });
        window.dispatchMIDI = (event, note, velocity) => midiCalls.push({ event, note, velocity });

        HexGrid.releaseAllNotes();

        assert.ok(oscCalls.some(c => c.addr === '/allnotesoff'));
        assert.ok(midiCalls.some(c => c.event === 'controlchange' && c.note === 123 && c.velocity === 0));
        assert.ok(midiCalls.some(c => c.event === 'panic' && c.note === 0 && c.velocity === 0));
    });

    test('setText builds safe tspan nodes without calling DOMParser and strips disallowed tags/attrs', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 3;
        HexGrid.config.rows = 3;
        HexGrid.config.totalCells = 9;
        HexGrid.generate();
        HexGrid.render(container);

        const hex = HexGrid.hexagons[0];
        const origDOMParser = global.DOMParser;
        let domParserCalled = false;
        global.DOMParser = class {
            constructor() {
                domParserCalled = true;
            }
        };

        try {
            HexGrid.setText(
                hex.id,
                '<tspan x="0" dy="-0.3em" font-size="0.6em" font-weight="bold" fill="#a0a0ff" opacity="0.8" onclick="alert(1)">3/2</tspan>' +
                '<script>alert(1)</script><img src="x" onload="alert(1)">' +
                '<tspan x="0" dy="1.4em">25</tspan>'
            );
        } finally {
            global.DOMParser = origDOMParser;
        }

        assert.equal(domParserCalled, false, 'DOMParser should not be called in setText');
        assert.equal(hex.textNode.children.length, 2);
        const first = hex.textNode.children[0];
        const second = hex.textNode.children[1];
        assert.equal(first.tagName.toLowerCase(), 'tspan');
        assert.equal(first.getAttribute('x'), '0');
        assert.equal(first.getAttribute('dy'), '-0.3em');
        assert.equal(first.getAttribute('font-size'), '0.6em');
        assert.equal(first.getAttribute('font-weight'), 'bold');
        assert.equal(first.getAttribute('fill'), '#a0a0ff');
        assert.equal(first.getAttribute('opacity'), '0.8');
        assert.equal(first.getAttribute('onclick'), null);
        assert.equal(first.textContent, '3/2');
        assert.equal(second.tagName.toLowerCase(), 'tspan');
        assert.equal(second.textContent, '25');
        assert.equal(hex.textNode.querySelector('script'), null);
        assert.equal(hex.textNode.querySelector('img'), null);
    });

    test('hover layer reuses a single polygon element across mouseenter and mouseleave', () => {
        const container = document.getElementById('grid-container');
        HexGrid.config.cols = 3;
        HexGrid.config.rows = 3;
        HexGrid.config.totalCells = 9;
        HexGrid.generate();
        HexGrid.render(container);

        const hoverLayer = container.querySelector('#hover-layer');
        assert.ok(hoverLayer);
        const initialPoly = hoverLayer.querySelector('polygon');
        assert.ok(initialPoly, 'hoverLayer should contain a pre-created reusable polygon');
        assert.equal(initialPoly.style.display, 'none');

        const hex0 = HexGrid.hexagons[0];
        const hex1 = HexGrid.hexagons[1];

        hex0.polygon.dispatchEvent(new window.Event('mouseenter'));
        assert.equal(hoverLayer.children.length, 1);
        assert.equal(hoverLayer.firstElementChild, initialPoly);
        assert.notEqual(initialPoly.style.display, 'none');
        const transform0 = initialPoly.getAttribute('transform');

        hex0.polygon.dispatchEvent(new window.Event('mouseleave'));
        assert.equal(initialPoly.style.display, 'none');

        hex1.polygon.dispatchEvent(new window.Event('mouseenter'));
        assert.equal(hoverLayer.children.length, 1);
        assert.equal(hoverLayer.firstElementChild, initialPoly);
        assert.notEqual(initialPoly.style.display, 'none');
        assert.notEqual(initialPoly.getAttribute('transform'), transform0);
    });

    test('getHexById returns the indexed hexagon in O(1)', () => {
        HexGrid.config.cols = 4;
        HexGrid.config.rows = 4;
        HexGrid.config.totalCells = 16;
        HexGrid.generate();

        assert.equal(typeof HexGrid.getHexById, 'function');
        assert.equal(HexGrid.getHexById('hex-2-3'), HexGrid.hexById.get('hex-2-3'));
        assert.equal(HexGrid.getHexById('hex-99-99'), null);
    });
});
