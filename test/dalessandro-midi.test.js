const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

describe('D\'Alessandro Hybrid B+C MIDI Bridge & Visual Sync', () => {
    beforeEach(() => {
        const dom = new JSDOM('<!DOCTYPE html><html><body><div id="hex-container"></div></body></html>', {
            url: 'http://127.0.0.1:8080/'
        });
        global.window = dom.window;
        global.document = dom.window.document;
        global.DOMParser = dom.window.DOMParser;
        global.TextEncoder = require('util').TextEncoder;
    });

    test('maps all 757 presets deterministically across Banks 0..49 with Eikosany Wilson->Real degree conversion', async () => {
        const mapMod = await import('../dalessandro-midi-map.js');
        assert.equal(mapMod.getDalessandroPresetCount(), 757);

        // Bank 0 PC 0: Eikosany Dyany 1 (Wilson [4, 22] -> Real degrees in Eikosany)
        const eikFirst = mapMod.resolvePresetByBankProgram(0, 0);
        assert.ok(eikFirst);
        assert.equal(eikFirst.structure, 'Eikosany');
        assert.equal(eikFirst.type, 'Dyanies');
        assert.equal(eikFirst.index, 0);
        assert.deepEqual(eikFirst.degrees, [6, 30]);

        // Bank 1 PC 119: Eikosany Triany #120
        const eikTriLast = mapMod.resolvePresetByBankProgram(1, 119);
        assert.ok(eikTriLast);
        assert.equal(eikTriLast.structure, 'Eikosany');
        assert.equal(eikTriLast.type, 'Trianies');
        assert.equal(eikTriLast.index, 119);

        // Bank 23: 0)6 Monany (PC 0) & 6)6 Monany (PC 1)
        const mon0 = mapMod.resolvePresetByBankProgram(23, 0);
        const mon6 = mapMod.resolvePresetByBankProgram(23, 1);
        assert.equal(mon0.structure, '0_6_Monany');
        assert.deepEqual(mon0.degrees, [0]);
        assert.equal(mon6.structure, '6_6_Monany');
        assert.deepEqual(mon6.degrees, [15]);

        // Bank 49 PC 4: last Ptolemy Even Diatonic Utonal preset
        const lastPreset = mapMod.resolvePresetByBankProgram(49, 4);
        assert.ok(lastPreset);
        assert.equal(lastPreset.structure, 'Ptolemy_Even_Diatonic_Utonal');
        assert.equal(lastPreset.index, 4);

        // Out-of-range returns null
        assert.equal(mapMod.resolvePresetByBankProgram(50, 0), null);
        assert.equal(mapMod.resolvePresetByBankProgram(0, 90), null);
    });

    test('detects pigtail split-key overrides for degrees 4/5, 10/11, 18/19, 38/39', async () => {
        const mapMod = await import('../dalessandro-midi-map.js');
        assert.deepEqual(mapMod.getSplitOverridesForDegrees([0, 7, 14]), {});
        assert.deepEqual(mapMod.getSplitOverridesForDegrees([0, 5, 11, 19, 39]), {
            1: 'B',
            2: 'B',
            3: 'B',
            4: 'B'
        });
        assert.deepEqual(mapMod.getSplitOverridesForDegrees([4, 10, 18, 38]), {
            1: 'A',
            2: 'A',
            3: 'A',
            4: 'A'
        });
    });

    test('Hybrid B+C controller switches atomically on program_change and manages Channel 16 live degrees', async () => {
        const mapMod = await import('../dalessandro-midi-map.js');
        const ctrl = mapMod.createDalessandroLiveController();

        // Strategy B: atomic preset load (Bank 26 PC 0 -> Tetrachord_Major #1, contains pigtails)
        const resPreset = ctrl.handleMidiControl({
            protocol: 'control',
            type: 'program_change',
            channel: 1,
            bank: 26,
            program: 0
        });
        assert.equal(resPreset.action, 'preset');
        assert.equal(resPreset.preset.structure, 'Tetrachord_Major');
        assert.ok(resPreset.degrees.length > 0);

        // Strategy C: Channel 16 Note On switches cleanly to live chord lighting without leaking old preset
        const resOn1 = ctrl.handleMidiControl({ protocol: 'control', type: 'noteon', channel: 16, note: 5, velocity: 100 });
        assert.equal(resOn1.action, 'live_update');
        assert.deepEqual(resOn1.degrees, [5]);
        assert.deepEqual(resOn1.splitOverrides, { 1: 'B' });

        const resOn2 = ctrl.handleMidiControl({ protocol: 'control', type: 'noteon', channel: 16, note: 14, velocity: 90 });
        assert.deepEqual(resOn2.degrees, [5, 14]);

        // Ignore out-of-range degrees (> 41)
        const resOut = ctrl.handleMidiControl({ protocol: 'control', type: 'noteon', channel: 16, note: 60, velocity: 100 });
        assert.equal(resOut.action, 'ignored');

        // Note Off removes single degree
        const resOff = ctrl.handleMidiControl({ protocol: 'control', type: 'noteoff', channel: 16, note: 5, velocity: 0 });
        assert.deepEqual(resOff.degrees, [14]);

        // Note On with velocity 0 acts as Note Off
        const resOnZero = ctrl.handleMidiControl({ protocol: 'control', type: 'noteon', channel: 16, note: 21, velocity: 100 });
        assert.deepEqual(resOnZero.degrees, [14, 21]);
        const resVelZero = ctrl.handleMidiControl({ protocol: 'control', type: 'noteon', channel: 16, note: 21, velocity: 0 });
        assert.equal(resVelZero.action, 'live_update');
        assert.deepEqual(resVelZero.degrees, [14]);

        // CC 123 All Notes Off clears everything
        const resPanic = ctrl.handleMidiControl({ protocol: 'control', type: 'all_notes_off', channel: 16, controller: 123 });
        assert.equal(resPanic.action, 'clear');
        assert.deepEqual(resPanic.degrees, []);
    });

    test('updateHighlightsOnly updates polygon strokes without rebuilding SVG text nodes, and splitStates switch swaps degree', async () => {
        const mod = await import('../dalessandro.js');
        const HexGrid = (await import('../hexgrid.js')).default;

        mod.initDalessandroModule('hex-container');
        const targetHex = HexGrid.hexagons.find(h => h.id === 'hex-16-13'); // degree 0
        const splitHex = HexGrid.hexagons.find(h => h.id === 'hex-15-9');   // splitGroup 1 (deg 4/5)
        assert.ok(targetHex);
        assert.equal(targetHex.noteDegree, 0);
        assert.equal(splitHex.noteDegree, 4);

        const initialTextRef = targetHex.textNode;

        // Lightweight highlight update preserves DOM nodes
        mod.activeHighlightSet.length = 0;
        mod.activeHighlightSet.push(0);
        mod.updateHighlightsOnly();

        assert.equal(targetHex.textNode, initialTextRef);
        assert.equal(targetHex.polygon.style.stroke, 'rgb(255, 234, 0)');
        assert.equal(targetHex.polygon.style.strokeWidth, '4px');

        // Clearing highlight restores base stroke
        mod.activeHighlightSet.length = 0;
        mod.updateHighlightsOnly();
        assert.notEqual(targetHex.polygon.style.stroke, 'rgb(255, 234, 0)');
        assert.equal(targetHex.polygon.style.strokeWidth, '1px');

        // Switching splitState 1 -> B updates hex-15-9 to degree 5 on re-render
        mod.splitStates[1] = 'B';
        mod.renderDalessandroKeyboard();
        assert.equal(splitHex.noteDegree, 5);
    });
});
