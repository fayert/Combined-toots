import type { TuningProfileState, TuningScaleId } from '../types';

export const MIN_OCTAVE = 4;
export const MAX_OCTAVE = 7;

export const ORIGINAL_WHISTLE_BASE_HZ: readonly number[] = [
  986, 1112, 1223, 1405, 1488, 1645, 1832, 1993,
];

const IONIAN_SEMIS: readonly number[] = [0, 2, 4, 5, 7, 9, 11, 12];
const NOTE_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'] as const;

export const SCALE_META: Record<
  TuningScaleId,
  { id: TuningScaleId; name: string; shortName: string; baseOctave: number; description: string }
> = {
  ionian: {
    id: 'ionian',
    name: 'C Major (Ionian)',
    shortName: 'C Major',
    baseOctave: 5,
    description: 'Equal-tempered C major diatonic whistle set',
  },
  original: {
    id: 'original',
    name: 'Original Whistles',
    shortName: 'Original',
    baseOctave: 6,
    description: 'Physical whistle set from Tootunes (986–1993 Hz)',
  },
};

export function getTuningKey(scaleId: TuningScaleId, octave: number): string {
  return `${scaleId}:${octave}`;
}

export function getScaleDefaults(scaleId: TuningScaleId, octave: number): number[] {
  const baseOct = SCALE_META[scaleId].baseOctave;
  const shift = Math.pow(2, octave - baseOct);
  if (scaleId === 'original') {
    return ORIGINAL_WHISTLE_BASE_HZ.map((hz) => Math.round(hz * shift * 10) / 10);
  }
  return IONIAN_SEMIS.map(
    (semi) => Math.round(440 * Math.pow(2, (3 + semi) / 12) * shift * 100) / 100
  );
}

export function formatOctaveRange(scaleId: TuningScaleId, octave: number): string {
  if (scaleId === 'original') {
    const diff = octave - SCALE_META.original.baseOctave;
    if (diff === 0) return 'Original';
    return `${diff > 0 ? '+' : ''}${diff} oct`;
  }
  return `C${octave}–C${octave + 1}`;
}

export function getSlotDisplayNote(scaleId: TuningScaleId, octave: number, idx: number): string {
  if (scaleId === 'original') {
    return `#${idx + 1}`;
  }
  const letter = NOTE_LETTERS[idx] ?? 'C';
  return `${letter}${octave + (idx === 7 ? 1 : 0)}`;
}

export function createDefaultTuningState(): TuningProfileState {
  return {
    scaleId: 'ionian',
    octaveByScale: {
      ionian: SCALE_META.ionian.baseOctave,
      original: SCALE_META.original.baseOctave,
    },
    overrides: {},
    gateDb: -54,
    tolCents: 68,
  };
}

export function getActiveOctave(state: TuningProfileState): number {
  return state.octaveByScale[state.scaleId] ?? SCALE_META[state.scaleId].baseOctave;
}

export function getActiveOverrides(state: TuningProfileState): (number | null)[] {
  const oct = getActiveOctave(state);
  const saved = state.overrides[getTuningKey(state.scaleId, oct)];
  if (Array.isArray(saved) && saved.length === 8) {
    return saved;
  }
  return Array(8).fill(null);
}

export function getActiveFreqs(state: TuningProfileState): number[] {
  const oct = getActiveOctave(state);
  const defaults = getScaleDefaults(state.scaleId, oct);
  const overrides = getActiveOverrides(state);
  return defaults.map((defHz, i) => {
    const custom = overrides[i];
    return typeof custom === 'number' && Number.isFinite(custom) && custom > 80 ? custom : defHz;
  });
}

export function getActiveCustomMask(state: TuningProfileState): boolean[] {
  return getActiveOverrides(state).map((v) => typeof v === 'number' && Number.isFinite(v));
}

export function getActiveCustomCount(state: TuningProfileState): number {
  return getActiveCustomMask(state).filter(Boolean).length;
}

export function getCentsDelta(measuredHz: number, defaultHz: number): number {
  if (measuredHz <= 0 || defaultHz <= 0) return 0;
  return Math.round(1200 * Math.log2(measuredHz / defaultHz));
}

const STORAGE_TUNING_V3 = 'tootunes_tuning_v3';
const LEGACY_STORAGE_CAL = 'ttr_saved_calibration_v2';

export function loadTuningState(): TuningProfileState {
  const fallback = createDefaultTuningState();
  try {
    const raw = localStorage.getItem(STORAGE_TUNING_V3);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TuningProfileState>;
      const scaleId: TuningScaleId = parsed.scaleId === 'original' ? 'original' : 'ionian';
      const ionianOct = Math.max(
        MIN_OCTAVE,
        Math.min(MAX_OCTAVE, Number(parsed.octaveByScale?.ionian ?? SCALE_META.ionian.baseOctave))
      );
      const originalOct = Math.max(
        MIN_OCTAVE,
        Math.min(
          MAX_OCTAVE,
          Number(parsed.octaveByScale?.original ?? SCALE_META.original.baseOctave)
        )
      );
      const cleanOverrides: Record<string, (number | null)[]> = {};
      if (parsed.overrides && typeof parsed.overrides === 'object') {
        for (const [k, arr] of Object.entries(parsed.overrides)) {
          if (Array.isArray(arr) && arr.length === 8) {
            cleanOverrides[k] = arr.map((v) =>
              typeof v === 'number' && Number.isFinite(v) && v >= 120 && v <= 6000 ? v : null
            );
          }
        }
      }
      return {
        scaleId,
        octaveByScale: { ionian: ionianOct, original: originalOct },
        overrides: cleanOverrides,
        gateDb: typeof parsed.gateDb === 'number' ? parsed.gateDb : -54,
        tolCents: typeof parsed.tolCents === 'number' ? parsed.tolCents : 68,
      };
    }

    // One-time migration from legacy saved calibration if present
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_CAL);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as {
        freqs?: number[];
        mask?: boolean[];
        gateDb?: number;
        tolCents?: number;
      };
      if (Array.isArray(legacy.freqs) && legacy.freqs.length === 8) {
        const mask =
          Array.isArray(legacy.mask) && legacy.mask.length === 8
            ? legacy.mask
            : Array(8).fill(true);
        const migrated: (number | null)[] = legacy.freqs.map((hz, i) =>
          mask[i] && Number.isFinite(Number(hz)) ? Math.round(Number(hz) * 10) / 10 : null
        );
        return {
          ...fallback,
          overrides: {
            [getTuningKey('ionian', 5)]: migrated,
          },
          gateDb: typeof legacy.gateDb === 'number' ? legacy.gateDb : -54,
          tolCents: typeof legacy.tolCents === 'number' ? legacy.tolCents : 68,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return fallback;
}

export function saveTuningState(state: TuningProfileState): void {
  try {
    localStorage.setItem(STORAGE_TUNING_V3, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}
