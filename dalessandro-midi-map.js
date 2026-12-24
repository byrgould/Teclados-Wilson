import { DALESSANDRO_DEGREES } from './dalessandro.js';
import { EIKOSANY_DATA } from './eikosany-data.js';
import { PENTADEKANY_2_6, PENTADEKANY_4_6 } from './pentadekany-data.js';
import { HEXANY_1_6, HEXANY_5_6 } from './hexany-data.js';
import { MONANY_0_6, MONANY_6_6 } from './monany-data.js';
import { OTHER_COLLECTIONS } from './other-collections.js';

const EIKOSANY_WILSON_TO_REAL = new Map();
for (const node of DALESSANDRO_DEGREES) {
  if (node.cpsCategory && node.cpsCategory.includes('Eikosany') && !EIKOSANY_WILSON_TO_REAL.has(node.wilsonDegree)) {
    EIKOSANY_WILSON_TO_REAL.set(node.wilsonDegree, node.degree);
  }
}

const SPLIT_NODE_BY_DEGREE = new Map();
for (const node of DALESSANDRO_DEGREES) {
  if (node.splitGroup) {
    SPLIT_NODE_BY_DEGREE.set(node.degree, { group: node.splitGroup, option: node.splitOption });
  }
}

/**
 * Converts a preset's degree list into valid real degrees (0-41).
 * Eikosany data stores Wilson degrees (0-30), which are mapped to real degrees.
 */
export function resolvePresetDegrees(structure, rawDegrees) {
  if (!Array.isArray(rawDegrees)) return [];
  const mapped = structure === 'Eikosany'
    ? rawDegrees.map(wd => (EIKOSANY_WILSON_TO_REAL.has(wd) ? EIKOSANY_WILSON_TO_REAL.get(wd) : wd))
    : rawDegrees;
  const seen = new Set();
  const out = [];
  for (const deg of mapped) {
    if (Number.isInteger(deg) && deg >= 0 && deg <= 41 && !seen.has(deg)) {
      seen.add(deg);
      out.push(deg);
    }
  }
  return out;
}

/**
 * Ordered Bank Select (CC 0 = 0..49) definitions covering all 757 D'Alessandro presets.
 * Each entry yields Program Change 0..(N-1) matching #1..#N in the UI selector.
 */
export const DALESSANDRO_BANK_DEFINITIONS = [
  // 3)6 Eikosany (282 presets: Banks 0..4)
  { bank: 0, label: '3)6 Eikosany > Dyanies', entries: [{ structure: 'Eikosany', type: 'Dyanies', sets: EIKOSANY_DATA.Dyanies }] },
  { bank: 1, label: '3)6 Eikosany > Trianies', entries: [{ structure: 'Eikosany', type: 'Trianies', sets: EIKOSANY_DATA.Trianies }] },
  { bank: 2, label: '3)6 Eikosany > Tetranies', entries: [{ structure: 'Eikosany', type: 'Tetranies', sets: EIKOSANY_DATA.Tetranies }] },
  { bank: 3, label: '3)6 Eikosany > Hexanies', entries: [{ structure: 'Eikosany', type: 'Hexanies', sets: EIKOSANY_DATA.Hexanies }] },
  { bank: 4, label: '3)6 Eikosany > Dekanies', entries: [{ structure: 'Eikosany', type: 'Dekanies', sets: EIKOSANY_DATA.Dekanies }] },

  // 2)6 Pentadekany (107 presets: Banks 5..9)
  { bank: 5, label: '2)6 Pentadekany > Dyanies', entries: [{ structure: '2_6_Pentadekany', type: 'Dyanies', sets: PENTADEKANY_2_6.Dyanies }] },
  { bank: 6, label: '2)6 Pentadekany > Trianies', entries: [{ structure: '2_6_Pentadekany', type: 'Trianies', sets: PENTADEKANY_2_6.Trianies }] },
  { bank: 7, label: '2)6 Pentadekany > Pentanies', entries: [{ structure: '2_6_Pentadekany', type: 'Pentanies', sets: PENTADEKANY_2_6.Pentanies }] },
  { bank: 8, label: '2)6 Pentadekany > Hexanies', entries: [{ structure: '2_6_Pentadekany', type: 'Hexanies', sets: PENTADEKANY_2_6.Hexanies }] },
  { bank: 9, label: '2)6 Pentadekany > Dekanies', entries: [{ structure: '2_6_Pentadekany', type: 'Dekanies', sets: PENTADEKANY_2_6.Dekanies }] },

  // 4)6 Pentadekany (107 presets: Banks 10..14, +5 mirror of 2)6)
  { bank: 10, label: '4)6 Pentadekany > Dyanies', entries: [{ structure: '4_6_Pentadekany', type: 'Dyanies', sets: PENTADEKANY_4_6.Dyanies }] },
  { bank: 11, label: '4)6 Pentadekany > Trianies', entries: [{ structure: '4_6_Pentadekany', type: 'Trianies', sets: PENTADEKANY_4_6.Trianies }] },
  { bank: 12, label: '4)6 Pentadekany > Pentanies', entries: [{ structure: '4_6_Pentadekany', type: 'Pentanies', sets: PENTADEKANY_4_6.Pentanies }] },
  { bank: 13, label: '4)6 Pentadekany > Hexanies', entries: [{ structure: '4_6_Pentadekany', type: 'Hexanies', sets: PENTADEKANY_4_6.Hexanies }] },
  { bank: 14, label: '4)6 Pentadekany > Dekanies', entries: [{ structure: '4_6_Pentadekany', type: 'Dekanies', sets: PENTADEKANY_4_6.Dekanies }] },

  // 1)6 Hexany (56 presets: Banks 15..18)
  { bank: 15, label: '1)6 Hexany > Dyanies', entries: [{ structure: '1_6_Hexany', type: 'Dyanies', sets: HEXANY_1_6.Dyanies }] },
  { bank: 16, label: '1)6 Hexany > Trianies', entries: [{ structure: '1_6_Hexany', type: 'Trianies', sets: HEXANY_1_6.Trianies }] },
  { bank: 17, label: '1)6 Hexany > Tetranies', entries: [{ structure: '1_6_Hexany', type: 'Tetranies', sets: HEXANY_1_6.Tetranies }] },
  { bank: 18, label: '1)6 Hexany > Pentanies', entries: [{ structure: '1_6_Hexany', type: 'Pentanies', sets: HEXANY_1_6.Pentanies }] },

  // 5)6 Hexany (56 presets: Banks 19..22, +4 mirror of 1)6)
  { bank: 19, label: '5)6 Hexany > Dyanies', entries: [{ structure: '5_6_Hexany', type: 'Dyanies', sets: HEXANY_5_6.Dyanies }] },
  { bank: 20, label: '5)6 Hexany > Trianies', entries: [{ structure: '5_6_Hexany', type: 'Trianies', sets: HEXANY_5_6.Trianies }] },
  { bank: 21, label: '5)6 Hexany > Tetranies', entries: [{ structure: '5_6_Hexany', type: 'Tetranies', sets: HEXANY_5_6.Tetranies }] },
  { bank: 22, label: '5)6 Hexany > Pentanies', entries: [{ structure: '5_6_Hexany', type: 'Pentanies', sets: HEXANY_5_6.Pentanies }] },

  // 0)6 & 6)6 Monany (2 presets: Bank 23, PC 0 and PC 1)
  {
    bank: 23,
    label: '0)6 & 6)6 Monany',
    entries: [
      { structure: '0_6_Monany', type: 'Monanies', sets: MONANY_0_6.Monanies },
      { structure: '6_6_Monany', type: 'Monanies', sets: MONANY_6_6.Monanies }
    ]
  },

  // Ptolemaic Sequence (45 presets: Banks 24..29)
  { bank: 24, label: 'Escala pentatónica', entries: [{ structure: 'Pentatonic', type: 'Pentatonic', sets: OTHER_COLLECTIONS.Pentatonic }] },
  { bank: 25, label: 'Escala diatónica', entries: [{ structure: 'Diatonic', type: 'Diatonic', sets: OTHER_COLLECTIONS.Diatonic }] },
  { bank: 26, label: 'Tetracordio Mayor', entries: [{ structure: 'Tetrachord_Major', type: 'Tetrachord_Major', sets: OTHER_COLLECTIONS.Tetrachord_Major }] },
  { bank: 27, label: 'Tetracordio Mayor (Recíproco)', entries: [{ structure: 'Tetrachord_Major_Utonal', type: 'Tetrachord_Major_Utonal', sets: OTHER_COLLECTIONS.Tetrachord_Major_Utonal }] },
  { bank: 28, label: 'Tetracordio Menor', entries: [{ structure: 'Tetrachord_Minor', type: 'Tetrachord_Minor', sets: OTHER_COLLECTIONS.Tetrachord_Minor }] },
  { bank: 29, label: 'Tetracordio Menor (Recíproco)', entries: [{ structure: 'Tetrachord_Minor_Utonal', type: 'Tetrachord_Minor_Utonal', sets: OTHER_COLLECTIONS.Tetrachord_Minor_Utonal }] },

  // 10 Ptolemy Genera (102 presets: Banks 30..49, even = Otonal, odd = Recíproco)
  { bank: 30, label: 'Enarmónico de Arquitas', entries: [{ structure: 'Archytas_Enharmonic', type: 'Archytas_Enharmonic', sets: OTHER_COLLECTIONS.Archytas_Enharmonic }] },
  { bank: 31, label: 'Enarmónico de Arquitas (Recíproco)', entries: [{ structure: 'Archytas_Enharmonic_Utonal', type: 'Archytas_Enharmonic_Utonal', sets: OTHER_COLLECTIONS.Archytas_Enharmonic_Utonal }] },
  { bank: 32, label: 'Cromático de Arquitas', entries: [{ structure: 'Archytas_Chromatic', type: 'Archytas_Chromatic', sets: OTHER_COLLECTIONS.Archytas_Chromatic }] },
  { bank: 33, label: 'Cromático de Arquitas (Recíproco)', entries: [{ structure: 'Archytas_Chromatic_Utonal', type: 'Archytas_Chromatic_Utonal', sets: OTHER_COLLECTIONS.Archytas_Chromatic_Utonal }] },
  { bank: 34, label: 'Cromático blando de Ptolomeo', entries: [{ structure: 'Ptolemy_Soft_Chromatic', type: 'Ptolemy_Soft_Chromatic', sets: OTHER_COLLECTIONS.Ptolemy_Soft_Chromatic }] },
  { bank: 35, label: 'Cromático blando de Ptolomeo (Recíproco)', entries: [{ structure: 'Ptolemy_Soft_Chromatic_Utonal', type: 'Ptolemy_Soft_Chromatic_Utonal', sets: OTHER_COLLECTIONS.Ptolemy_Soft_Chromatic_Utonal }] },
  { bank: 36, label: 'Cromático tenso de Ptolomeo', entries: [{ structure: 'Ptolemy_Tense_Chromatic', type: 'Ptolemy_Tense_Chromatic', sets: OTHER_COLLECTIONS.Ptolemy_Tense_Chromatic }] },
  { bank: 37, label: 'Cromático tenso de Ptolomeo (Recíproco)', entries: [{ structure: 'Ptolemy_Tense_Chromatic_Utonal', type: 'Ptolemy_Tense_Chromatic_Utonal', sets: OTHER_COLLECTIONS.Ptolemy_Tense_Chromatic_Utonal }] },
  { bank: 38, label: 'Diatónico tónico de Arquitas/Ptolomeo', entries: [{ structure: 'Archytas_Ptolemy_Tonic_Diatonic', type: 'Archytas_Ptolemy_Tonic_Diatonic', sets: OTHER_COLLECTIONS.Archytas_Ptolemy_Tonic_Diatonic }] },
  { bank: 39, label: 'Diatónico tónico de Arquitas/Ptolomeo (Recíproco)', entries: [{ structure: 'Archytas_Ptolemy_Tonic_Diatonic_Utonal', type: 'Archytas_Ptolemy_Tonic_Diatonic_Utonal', sets: OTHER_COLLECTIONS.Archytas_Ptolemy_Tonic_Diatonic_Utonal }] },
  { bank: 40, label: 'Diatónico de Dídimo', entries: [{ structure: 'Didymus_Diatonic', type: 'Didymus_Diatonic', sets: OTHER_COLLECTIONS.Didymus_Diatonic }] },
  { bank: 41, label: 'Diatónico de Dídimo (Recíproco)', entries: [{ structure: 'Didymus_Diatonic_Utonal', type: 'Didymus_Diatonic_Utonal', sets: OTHER_COLLECTIONS.Didymus_Diatonic_Utonal }] },
  { bank: 42, label: 'Diatónico blando de Ptolomeo', entries: [{ structure: 'Ptolemy_Soft_Diatonic', type: 'Ptolemy_Soft_Diatonic', sets: OTHER_COLLECTIONS.Ptolemy_Soft_Diatonic }] },
  { bank: 43, label: 'Diatónico blando de Ptolomeo (Recíproco)', entries: [{ structure: 'Ptolemy_Soft_Diatonic_Utonal', type: 'Ptolemy_Soft_Diatonic_Utonal', sets: OTHER_COLLECTIONS.Ptolemy_Soft_Diatonic_Utonal }] },
  { bank: 44, label: 'Diatónico ditónico de Ptolomeo', entries: [{ structure: 'Ptolemy_Ditonic_Diatonic', type: 'Ptolemy_Ditonic_Diatonic', sets: OTHER_COLLECTIONS.Ptolemy_Ditonic_Diatonic }] },
  { bank: 45, label: 'Diatónico ditónico de Ptolomeo (Recíproco)', entries: [{ structure: 'Ptolemy_Ditonic_Diatonic_Utonal', type: 'Ptolemy_Ditonic_Diatonic_Utonal', sets: OTHER_COLLECTIONS.Ptolemy_Ditonic_Diatonic_Utonal }] },
  { bank: 46, label: 'Diatónico tenso de Ptolomeo', entries: [{ structure: 'Ptolemy_Tense_Diatonic', type: 'Ptolemy_Tense_Diatonic', sets: OTHER_COLLECTIONS.Ptolemy_Tense_Diatonic }] },
  { bank: 47, label: 'Diatónico tenso de Ptolomeo (Recíproco)', entries: [{ structure: 'Ptolemy_Tense_Diatonic_Utonal', type: 'Ptolemy_Tense_Diatonic_Utonal', sets: OTHER_COLLECTIONS.Ptolemy_Tense_Diatonic_Utonal }] },
  { bank: 48, label: 'Diatónico equitativo de Ptolomeo', entries: [{ structure: 'Ptolemy_Even_Diatonic', type: 'Ptolemy_Even_Diatonic', sets: OTHER_COLLECTIONS.Ptolemy_Even_Diatonic }] },
  { bank: 49, label: 'Diatónico equitativo de Ptolomeo (Recíproco)', entries: [{ structure: 'Ptolemy_Even_Diatonic_Utonal', type: 'Ptolemy_Even_Diatonic_Utonal', sets: OTHER_COLLECTIONS.Ptolemy_Even_Diatonic_Utonal }] }
];

const BANK_LOOKUP = new Map();
let TOTAL_PRESETS = 0;

for (const bankDef of DALESSANDRO_BANK_DEFINITIONS) {
  const bankPrograms = new Map();
  let program = 0;
  for (const entry of bankDef.entries) {
    const sets = Array.isArray(entry.sets) ? entry.sets : [];
    for (let idx = 0; idx < sets.length; idx++) {
      const s = sets[idx];
      bankPrograms.set(program, {
        bank: bankDef.bank,
        program,
        structure: entry.structure,
        type: entry.type,
        index: idx,
        name: s.name,
        group: s.group,
        degrees: resolvePresetDegrees(entry.structure, s.degrees)
      });
      program++;
      TOTAL_PRESETS++;
    }
  }
  BANK_LOOKUP.set(bankDef.bank, bankPrograms);
}

/** Returns the exact count of indexed presets (expected: 757). */
export function getDalessandroPresetCount() {
  return TOTAL_PRESETS;
}

/** Resolves a (bank, program) pair to a preset descriptor, or null when out of range. */
export function resolvePresetByBankProgram(bank, program) {
  const bankMap = BANK_LOOKUP.get(Number(bank));
  if (!bankMap) return null;
  return bankMap.get(Number(program)) || null;
}

/**
 * Returns required splitStates[1..4] overrides ('A' | 'B') for any pigtail degrees
 * (4/5, 10/11, 18/19, 38/39) in `degrees`.
 */
export function getSplitOverridesForDegrees(degrees) {
  const overrides = {};
  if (!Array.isArray(degrees)) return overrides;
  for (const deg of degrees) {
    const split = SPLIT_NODE_BY_DEGREE.get(deg);
    if (split) {
      overrides[split.group] = split.option;
    }
  }
  return overrides;
}

/**
 * Stateful Hybrid B+C controller translating incoming `midi_control` events into
 * active degree lists and pigtail split overrides.
 */
export function createDalessandroLiveController() {
  let presetDegrees = [];
  const liveDegrees = new Set();

  function currentDegrees() {
    if (liveDegrees.size > 0) {
      return Array.from(liveDegrees);
    }
    return [...presetDegrees];
  }

  return {
    handleMidiControl(event) {
      if (!event || typeof event !== 'object') {
        return { action: 'ignored', degrees: currentDegrees(), splitOverrides: {} };
      }

      if (event.type === 'program_change') {
        const preset = resolvePresetByBankProgram(event.bank ?? 0, event.program);
        if (!preset) {
          return { action: 'ignored', degrees: currentDegrees(), splitOverrides: {} };
        }
        liveDegrees.clear();
        presetDegrees = [...preset.degrees];
        return {
          action: 'preset',
          preset,
          degrees: [...presetDegrees],
          splitOverrides: getSplitOverridesForDegrees(presetDegrees)
        };
      }

      if (event.type === 'noteon') {
        const deg = Number(event.note);
        if (!Number.isInteger(deg) || deg < 0 || deg > 41) {
          return { action: 'ignored', degrees: currentDegrees(), splitOverrides: {} };
        }
        if (event.velocity !== undefined && Number(event.velocity) === 0) {
          liveDegrees.delete(deg);
          const degrees = Array.from(liveDegrees);
          return {
            action: 'live_update',
            degrees,
            splitOverrides: getSplitOverridesForDegrees(degrees)
          };
        }
        presetDegrees = [];
        liveDegrees.add(deg);
        const degrees = Array.from(liveDegrees);
        return {
          action: 'live_update',
          degrees,
          splitOverrides: getSplitOverridesForDegrees([deg])
        };
      }

      if (event.type === 'noteoff') {
        const deg = Number(event.note);
        if (!Number.isInteger(deg) || deg < 0 || deg > 41) {
          return { action: 'ignored', degrees: currentDegrees(), splitOverrides: {} };
        }
        liveDegrees.delete(deg);
        const degrees = Array.from(liveDegrees);
        return {
          action: 'live_update',
          degrees,
          splitOverrides: getSplitOverridesForDegrees(degrees)
        };
      }

      if (event.type === 'all_notes_off') {
        presetDegrees = [];
        liveDegrees.clear();
        return {
          action: 'clear',
          degrees: [],
          splitOverrides: {}
        };
      }

      return { action: 'ignored', degrees: currentDegrees(), splitOverrides: {} };
    },

    getDegrees() {
      return currentDegrees();
    }
  };
}
