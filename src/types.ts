export type ScreenView = 'setup' | 'playing' | 'end';

export type SongCategory =
  | 'all'
  | 'christmas'
  | 'nursery'
  | 'classic'
  | 'pop'
  | 'movies'
  | 'disney'
  | 'hiphop'
  | 'kpop';

export type Difficulty = 'easy' | 'medium' | 'hard';

export type TuningScaleId = 'ionian' | 'original';

export type MicStatus = 'OFF' | 'LISTENING' | 'BLOCKED';

export interface ScaleNote {
  deg: number; // 1..8
  name: string;
  label: string;
  color: string;
  dark: string;
  semi: number;
}

/** Tuple: [scaleDegree (1..8), startBeat, durationBeats] */
export type RawNoteTuple = [number, number, number];

export interface SongDefinition {
  id: string;
  title: string;
  category: Exclude<SongCategory, 'all'>;
  bpm: number;
  notes: RawNoteTuple[];
}

export interface ChartNote {
  deg: number;
  beat: number;
  dur: number;
  chordId: number | null;
}

export interface WhistleResult {
  deg: number;
  perf: number;
  great: number;
  good: number;
  miss: number;
  points: number;
  maxStreak: number;
  acc: number;
  total: number;
  grade: string;
}

export interface SongResult {
  song: SongDefinition;
  difficulty: Difficulty;
  tempoMult: number;
  score: number;
  acc: number;
  grade: string;
  maxCombo: number;
  tPerf: number;
  tGreat: number;
  tGood: number;
  tMiss: number;
  /** Graded human whistles only (CPU whistlers are excluded) */
  perWhistle: WhistleResult[];
  /** Scale degrees (1..8) played automatically by computer whistlers (ungraded) */
  cpuDegs: number[];
}

export interface SessionWhistleRecord {
  deg: number;
  perf: number;
  great: number;
  good: number;
  miss: number;
  points: number;
  bestStreak: number;
}

export interface SessionStats {
  songsPlayed: number;
  whistles: SessionWhistleRecord[];
}

export interface TuningProfileState {
  scaleId: TuningScaleId;
  octaveByScale: Record<TuningScaleId, number>;
  /** Keyed by `${scaleId}:${octave}` -> 8 nullable custom Hz overrides (null = scale default) */
  overrides: Record<string, (number | null)[]>;
  gateDb: number;
  tolCents: number;
}

export interface MicAnalysisFrame {
  db: number;
  peakHz: number;
  detectedDegs: Set<number>;
}
