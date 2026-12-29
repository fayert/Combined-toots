import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Play, Plus, RotateCcw, Square } from 'lucide-react';
import { whistleAudio } from './audio/whistleAudio';
import { CalibrationModal } from './components/CalibrationModal';
import { EndScreen } from './components/EndScreen';
import { GameplayCanvas } from './components/GameplayCanvas';
import { SessionModal } from './components/SessionModal';
import { SetupSeatWheel } from './components/SetupSeatWheel';
import {
  CATEGORY_ORDER,
  CAT_ICONS,
  CAT_LABELS,
  SCALE,
  SONGS,
  buildDefaultCpuMask,
  createEmptySession,
  getUniqueNoteCount,
  hzToNoteName,
} from './data/songs';
import {
  MAX_OCTAVE,
  MIN_OCTAVE,
  SCALE_META,
  formatOctaveRange,
  getActiveCustomCount,
  getActiveCustomMask,
  getActiveFreqs,
  getActiveOctave,
  getScaleDefaults,
  getTuningKey,
  loadTuningState,
  saveTuningState,
} from './data/tuning';
import type {
  Difficulty,
  MicAnalysisFrame,
  MicStatus,
  ScreenView,
  SessionStats,
  SongCategory,
  SongResult,
  TuningProfileState,
  TuningScaleId,
} from './types';

declare global {
  interface Window {
    __tootunesHandleBack?: () => boolean;
  }
}

const STORAGE_SESS = 'ttr_session_stats_v2';

function loadSavedSession(): SessionStats {
  try {
    const raw = localStorage.getItem(STORAGE_SESS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SessionStats>;
      if (parsed && Array.isArray(parsed.whistles) && parsed.whistles.length === 8) {
        return {
          songsPlayed: typeof parsed.songsPlayed === 'number' ? parsed.songsPlayed : 0,
          whistles: parsed.whistles,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return createEmptySession();
}

export default function App() {
  const [screen, setScreen] = useState<ScreenView>('setup');
  const [players, setPlayers] = useState<number>(8);
  const [cpuMask, setCpuMask] = useState<boolean[]>(() => buildDefaultCpuMask(8));
  const [category, setCategory] = useState<SongCategory>('all');
  const [selectedSongId, setSelectedSongId] = useState<string>(SONGS[0].id);
  const [mysteryMode, setMysteryMode] = useState<boolean>(false);
  const [mysteryRevealed, setMysteryRevealed] = useState<boolean>(true);
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [tempoMult, setTempoMult] = useState<number>(1.0);
  const [metronomeOn, setMetronomeOn] = useState<boolean>(true);

  const [tuning, setTuning] = useState<TuningProfileState>(() => loadTuningState());

  const [micStatus, setMicStatus] = useState<MicStatus>('OFF');
  const [micError, setMicError] = useState<string | null>(null);
  const [calOpen, setCalOpen] = useState<boolean>(false);
  const [sessionOpen, setSessionOpen] = useState<boolean>(false);
  const [session, setSession] = useState<SessionStats>(() => loadSavedSession());
  const [lastResult, setLastResult] = useState<SongResult | null>(null);

  // Setup-screen Song Preview state (ported from Tootunes)
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [previewProgress, setPreviewProgress] = useState<number>(0);
  const previewTimersRef = useRef<number[]>([]);
  const previewRafRef = useRef<number>(0);

  // Setup screen live meter UI snapshot (~20fps throttled so setup React tree stays effortless)
  const [setupLiveDb, setSetupLiveDb] = useState<number>(-90);
  const [setupLiveHz, setSetupLiveHz] = useState<number>(0);
  const [setupDetectedDegs, setSetupDetectedDegs] = useState<Set<number>>(new Set());

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Derived active tuning arrays for current (scaleId, octave)
  const activeOctave = getActiveOctave(tuning);
  const activeDefaults = useMemo(
    () => getScaleDefaults(tuning.scaleId, activeOctave),
    [tuning.scaleId, activeOctave]
  );
  const freqs = useMemo(() => getActiveFreqs(tuning), [tuning]);
  const customMask = useMemo(() => getActiveCustomMask(tuning), [tuning]);
  const customCount = useMemo(() => getActiveCustomCount(tuning), [tuning]);

  // High-frequency live mic analysis ref shared directly with GameplayCanvas & CalibrationModal at 60fps
  const liveFrameRef = useRef<MicAnalysisFrame>({
    db: -90,
    peakHz: 0,
    detectedDegs: new Set<number>(),
  });

  const freqsRef = useRef(freqs);
  freqsRef.current = freqs;
  const gateDbRef = useRef(tuning.gateDb);
  gateDbRef.current = tuning.gateDb;
  const tolCentsRef = useRef(tuning.tolCents);
  tolCentsRef.current = tuning.tolCents;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const calOpenRef = useRef(calOpen);
  calOpenRef.current = calOpen;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const stopPreview = useCallback(() => {
    previewTimersRef.current.forEach((id) => window.clearTimeout(id));
    previewTimersRef.current = [];
    if (previewRafRef.current) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = 0;
    }
    setIsPreviewing(false);
    setPreviewProgress(0);
  }, []);

  useEffect(() => {
    return () => {
      previewTimersRef.current.forEach((id) => window.clearTimeout(id));
      if (previewRafRef.current) cancelAnimationFrame(previewRafRef.current);
    };
  }, []);

  const updateTuning = useCallback(
    (updater: (prev: TuningProfileState) => TuningProfileState) => {
      setTuning((prev) => {
        const next = updater(prev);
        saveTuningState(next);
        return next;
      });
    },
    []
  );

  const handleSelectPlayerCount = useCallback((n: number) => {
    setPlayers(n);
    setCpuMask(buildDefaultCpuMask(n));
  }, []);

  const handleToggleSeatCpu = useCallback(
    (idx: number) => {
      setCpuMask((prev) => {
        const next = [...prev];
        const humanCount = prev.filter((isCpu) => !isCpu).length;
        if (!prev[idx] && humanCount <= 1) {
          showToast('Keep at least 1 human player seat!');
          return prev;
        }
        next[idx] = !prev[idx];
        const nextHumans = next.filter((isCpu) => !isCpu).length;
        setPlayers(nextHumans);
        return next;
      });
    },
    [showToast]
  );

  // Master 60fps microphone analysis loop (never stalls gameplay canvas)
  useEffect(() => {
    let rafId = 0;
    let lastUiSync = 0;

    const tick = (now: number) => {
      const frame = whistleAudio.analyzeFrame(
        freqsRef.current,
        gateDbRef.current,
        tolCentsRef.current
      );
      liveFrameRef.current = frame;

      // Throttle setup-screen React meter updates to ~20fps while on setup screen (and not in tuner modal)
      if (screenRef.current === 'setup' && !calOpenRef.current && now - lastUiSync >= 50) {
        lastUiSync = now;
        setSetupLiveDb(frame.db);
        setSetupLiveHz(frame.peakHz);
        setSetupDetectedDegs(new Set(frame.detectedDegs));
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleEnsureMic = useCallback(async (): Promise<boolean> => {
    if (whistleAudio.isMicActive()) {
      setMicStatus('LISTENING');
      return true;
    }
    setMicError(null);
    const res = await whistleAudio.enableMic();
    if (res.ok) {
      setMicStatus('LISTENING');
      return true;
    }
    setMicStatus('BLOCKED');
    setMicError(res.error);
    return false;
  }, []);

  const handleReleaseMic = useCallback(() => {
    whistleAudio.stopMic();
    setMicStatus('OFF');
    setMicError(null);
    setSetupLiveDb(-90);
    setSetupLiveHz(0);
    setSetupDetectedDegs(new Set());
  }, []);

  const handleToggleMic = useCallback(async () => {
    if (micStatus === 'LISTENING') {
      handleReleaseMic();
      return;
    }
    const ok = await handleEnsureMic();
    if (ok) {
      showToast('🎙️ Microphone active — blow a whistle!');
    }
  }, [micStatus, handleEnsureMic, handleReleaseMic, showToast]);

  // Tuning profile actions
  const handleSelectScale = useCallback(
    (scaleId: TuningScaleId) => {
      stopPreview();
      updateTuning((prev) => ({ ...prev, scaleId }));
      showToast(`Scale set to ${SCALE_META[scaleId].name}`);
    },
    [stopPreview, updateTuning, showToast]
  );

  const handleStepOctave = useCallback(
    (delta: number) => {
      stopPreview();
      updateTuning((prev) => {
        const cur = getActiveOctave(prev);
        const nextOct = Math.max(MIN_OCTAVE, Math.min(MAX_OCTAVE, cur + delta));
        if (nextOct === cur) return prev;
        return {
          ...prev,
          octaveByScale: {
            ...prev.octaveByScale,
            [prev.scaleId]: nextOct,
          },
        };
      });
    },
    [stopPreview, updateTuning]
  );

  const handleChangeGate = useCallback(
    (db: number) => {
      updateTuning((prev) => ({ ...prev, gateDb: db }));
    },
    [updateTuning]
  );

  const handleChangeTolerance = useCallback(
    (tol: number) => {
      updateTuning((prev) => ({ ...prev, tolCents: tol }));
    },
    [updateTuning]
  );

  const handleSaveCustomFreq = useCallback(
    (slotIdx: number, hz: number) => {
      updateTuning((prev) => {
        const oct = getActiveOctave(prev);
        const key = getTuningKey(prev.scaleId, oct);
        const existing = prev.overrides[key] ? [...prev.overrides[key]] : Array(8).fill(null);
        existing[slotIdx] = Math.round(hz * 10) / 10;
        return {
          ...prev,
          overrides: {
            ...prev.overrides,
            [key]: existing,
          },
        };
      });
    },
    [updateTuning]
  );

  const handleResetSlot = useCallback(
    (slotIdx: number) => {
      updateTuning((prev) => {
        const oct = getActiveOctave(prev);
        const key = getTuningKey(prev.scaleId, oct);
        const existing = prev.overrides[key] ? [...prev.overrides[key]] : Array(8).fill(null);
        existing[slotIdx] = null;
        return {
          ...prev,
          overrides: {
            ...prev.overrides,
            [key]: existing,
          },
        };
      });
    },
    [updateTuning]
  );

  const handleResetScale = useCallback(() => {
    updateTuning((prev) => {
      const oct = getActiveOctave(prev);
      const key = getTuningKey(prev.scaleId, oct);
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[key];
      return {
        ...prev,
        overrides: nextOverrides,
      };
    });
    showToast('Scale defaults restored');
  }, [updateTuning, showToast]);

  const handleAutoFillFromFirst = useCallback(() => {
    const root = freqsRef.current[0];
    const derived = SCALE.map((n) => Math.round(root * Math.pow(2, n.semi / 12) * 10) / 10);
    updateTuning((prev) => {
      const oct = getActiveOctave(prev);
      const key = getTuningKey(prev.scaleId, oct);
      return {
        ...prev,
        overrides: {
          ...prev.overrides,
          [key]: derived,
        },
      };
    });
    showToast('✨ Auto-filled whistles 2–8 in C Major from #1!');
  }, [updateTuning, showToast]);

  const categoryCounts = useMemo(() => {
    const counts: Record<SongCategory, number> = {
      all: SONGS.length,
      christmas: 0,
      nursery: 0,
      classic: 0,
      pop: 0,
      movies: 0,
      disney: 0,
      hiphop: 0,
      kpop: 0,
    };
    for (const s of SONGS) {
      counts[s.category] += 1;
    }
    return counts;
  }, []);

  const filteredSongs = useMemo(
    () => (category === 'all' ? SONGS : SONGS.filter((s) => s.category === category)),
    [category]
  );

  const activeSong = useMemo(
    () => SONGS.find((s) => s.id === selectedSongId) ?? SONGS[0],
    [selectedSongId]
  );

  // Setup-screen Song Preview (plays selected song at active tempo & tuning with progress bar)
  const handleToggleSetupPreview = useCallback(() => {
    if (isPreviewing) {
      stopPreview();
      return;
    }
    if (mysteryMode) {
      showToast('Preview is hidden while Mystery Mode is active!');
      return;
    }
    stopPreview();
    whistleAudio.ensureAudioCtx();

    const beatSec = 60 / (activeSong.bpm * tempoMult);
    const activeFreqs = freqsRef.current;
    let totalMs = 0;

    for (const [deg, beat, dur] of activeSong.notes) {
      const startMs = Math.round(beat * beatSec * 1000);
      const dSec = Math.max(0.14, dur * beatSec * 0.9);
      totalMs = Math.max(totalMs, startMs + dSec * 1000);
      const id = window.setTimeout(() => {
        whistleAudio.muteMicFor(dSec * 1000 + 100);
        whistleAudio.playWhistleTone(activeFreqs[deg - 1], dSec, 0.2);
      }, startMs);
      previewTimersRef.current.push(id);
    }

    const startPerf = performance.now();
    const safeTotalMs = Math.max(400, totalMs);
    setIsPreviewing(true);
    setPreviewProgress(0);

    const stepProgress = () => {
      const frac = Math.min(1, (performance.now() - startPerf) / safeTotalMs);
      setPreviewProgress(frac);
      if (frac < 1) {
        previewRafRef.current = requestAnimationFrame(stepProgress);
      }
    };
    previewRafRef.current = requestAnimationFrame(stepProgress);

    const doneId = window.setTimeout(() => {
      stopPreview();
    }, safeTotalMs + 120);
    previewTimersRef.current.push(doneId);
  }, [isPreviewing, mysteryMode, activeSong, tempoMult, stopPreview, showToast]);

  // Check if the selected song has at least one note on an assigned human seat
  const activeSongHasHumanNotes = useMemo(() => {
    if (mysteryMode) return true;
    return activeSong.notes.some(([deg]) => !cpuMask[deg - 1]);
  }, [activeSong, cpuMask, mysteryMode]);

  const pickRandomMysterySong = useCallback(() => {
    stopPreview();
    const pool = category === 'all' ? SONGS : SONGS.filter((s) => s.category === category);
    let pick = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && pick.id === selectedSongId) {
      const idx = pool.indexOf(pick);
      pick = pool[(idx + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length];
    }
    setSelectedSongId(pick.id);
    setMysteryMode(true);
    setMysteryRevealed(false);
    showToast('🎲 Mystery Song locked in — title hidden!');
  }, [category, selectedSongId, stopPreview, showToast]);

  // Merge ONLY human-graded whistles into the persistent session leaderboard (CPU seats are never included!)
  const handleFinishGame = useCallback((result: SongResult) => {
    setLastResult(result);
    setSession((prev) => {
      const byDeg = new Map(result.perWhistle.map((w) => [w.deg, w]));
      const next: SessionStats = {
        songsPlayed: prev.songsPlayed + 1,
        whistles: prev.whistles.map((sw) => {
          const w = byDeg.get(sw.deg);
          if (!w) return sw;
          return {
            ...sw,
            perf: sw.perf + w.perf,
            great: sw.great + w.great,
            good: sw.good + w.good,
            miss: sw.miss + w.miss,
            points: sw.points + w.points,
            bestStreak: Math.max(sw.bestStreak, w.maxStreak),
          };
        }),
      };
      try {
        localStorage.setItem(STORAGE_SESS, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setScreen('end');
  }, []);

  const handleResetSession = useCallback(() => {
    const empty = createEmptySession();
    setSession(empty);
    try {
      localStorage.setItem(STORAGE_SESS, JSON.stringify(empty));
    } catch {
      // ignore
    }
    showToast('🗑 Session leaderboard reset');
  }, [showToast]);

  // Android WebView hardware Back button bridge
  useEffect(() => {
    window.__tootunesHandleBack = () => {
      if (calOpen) {
        setCalOpen(false);
        return true;
      }
      if (sessionOpen) {
        setSessionOpen(false);
        return true;
      }
      if (screen === 'playing') {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        return true;
      }
      if (screen === 'end') {
        setScreen('setup');
        return true;
      }
      if (isPreviewing) {
        stopPreview();
        return true;
      }
      return false;
    };
    return () => {
      delete window.__tootunesHandleBack;
    };
  }, [calOpen, sessionOpen, screen, isPreviewing, stopPreview]);

  const meterPct = Math.max(0, Math.min(100, ((setupLiveDb + 90) / 70) * 100));
  const gatePct = Math.max(0, Math.min(100, ((tuning.gateDb + 90) / 70) * 100));
  const cpuCount = cpuMask.filter(Boolean).length;
  const humanCount = 8 - cpuCount;
  const tempoPct = Math.round(tempoMult * 100);
  const effectiveBpm = Math.round(activeSong.bpm * tempoMult);

  return (
    <div className="min-h-dvh w-full">
      {/* ==================== SETUP SCREEN ==================== */}
      {screen === 'setup' && (
        <div className="w-full max-w-6xl mx-auto px-4 pt-4 pb-10">
          {/* Top Header */}
          <header className="flex items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-display text-xl sm:text-2xl font-black tracking-tight bg-gradient-to-r from-[#ffd026] via-[#ff7a2f] via-60% to-[#00d4ff] bg-clip-text text-transparent whitespace-nowrap">
                🎺 Tootunes
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  stopPreview();
                  setSessionOpen(true);
                }}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#9c5bff]/45 bg-[#9c5bff]/16 hover:bg-[#9c5bff]/26 text-xs font-bold text-[#e2d1ff] whitespace-nowrap cursor-pointer"
              >
                🏆 Scores{session.songsPlayed > 0 ? ` (${session.songsPlayed})` : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPreview();
                  setCalOpen(true);
                }}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#00d4ff]/40 bg-[#00d4ff]/14 hover:bg-[#00d4ff]/24 text-xs font-bold text-[#ccf5ff] whitespace-nowrap cursor-pointer"
              >
                🎯 Tuner{customCount > 0 ? ` (${customCount})` : ''}
              </button>
            </div>
          </header>

          {/* Compact Intro Line */}
          <p className="text-sm text-[#98a3c7] mb-5">
            Tabletop Whistle Rhythm Showdown — place your phone flat in the center of the table so
            the 8 radial lanes radiate out toward every player.
          </p>

          {/* Responsive 2-column Desktop / Stacked Mobile Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LEFT COLUMN: Locked 8-Note Seat Wheel + Tootunes Tuner & Mic Strip */}
            <div className="lg:col-span-5 space-y-4">
              {/* Seat Wheel Card */}
              <section className="rounded-2xl bg-gradient-to-b from-[#181e38]/92 to-[#0e1224]/96 border border-white/10 p-4 shadow-xl">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-[#dbe4ff]">
                    Locked 8-Note Seat Wheel
                  </h2>
                  <span className="text-xs font-bold text-[#e2d1ff] tabular-nums whitespace-nowrap">
                    {cpuCount > 0
                      ? `${humanCount} Human · ${cpuCount} 🤖 CPU`
                      : '8 Players · All Human'}
                  </span>
                </div>
                <p className="text-xs text-[#98a3c7] mb-2">
                  Clockwise 1•C → 8•C↑ never swaps seats. Open seats auto-play with 🤖 CPU
                  (perfect timing, not graded).
                </p>

                <SetupSeatWheel
                  cpuMask={cpuMask}
                  freqs={freqs}
                  micActive={micStatus === 'LISTENING'}
                  detectedDegs={setupDetectedDegs}
                />

                <div className="text-[11px] font-bold uppercase tracking-wider text-[#98a3c7] text-center mt-2 mb-2">
                  Human Players (Open Seats Auto-Fill with 🤖 CPU)
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => handleSelectPlayerCount(n)}
                      className={`min-h-[42px] rounded-xl border font-display text-sm font-bold transition-all cursor-pointer ${
                        players === n
                          ? 'bg-gradient-to-br from-[#9c5bff]/32 to-[#00d4ff]/28 border-[#79c9ff] text-white shadow-[0_0_14px_rgba(0,212,255,0.26)]'
                          : 'border-white/10 bg-white/[0.04] text-[#dbe4ff] hover:bg-white/[0.08]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>

                {/* Per-Seat Human / CPU Assignment Chips */}
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#98a3c7] text-center mt-3 mb-1.5">
                  Tap Any Seat to Toggle Human 👤 vs 🤖 CPU
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {SCALE.map((n, idx) => {
                    const isCpu = Boolean(cpuMask[idx]);
                    return (
                      <button
                        key={`seat-${n.deg}`}
                        type="button"
                        onClick={() => handleToggleSeatCpu(idx)}
                        className={`min-h-[38px] px-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-between gap-1 transition-all cursor-pointer ${
                          isCpu
                            ? 'border-dashed border-slate-500/60 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                            : 'border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.11]'
                        }`}
                      >
                        <span
                          className="font-display font-black"
                          style={{ color: isCpu ? '#94a3b8' : n.color }}
                        >
                          {n.label}
                        </span>
                        <span className="text-[10.5px] whitespace-nowrap">
                          {isCpu ? '🤖 CPU' : '👤'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Live Mic Diagnostic Strip & Tootunes Scale/Octave Tuner Controls */}
              <section className="rounded-2xl bg-gradient-to-b from-[#181e38]/92 to-[#0e1224]/96 border border-white/10 p-4 shadow-xl">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-[#dbe4ff]">
                    🎙️ Mic &amp; Whistle Tuner
                  </h2>
                  <span
                    className={`text-[11px] font-extrabold uppercase tracking-wider ${
                      micStatus === 'LISTENING'
                        ? 'text-[#6dffb0]'
                        : micStatus === 'BLOCKED'
                          ? 'text-[#ff8aa8]'
                          : 'text-[#98a3c7]'
                    }`}
                  >
                    {micStatus === 'LISTENING'
                      ? 'LISTENING'
                      : micStatus === 'BLOCKED'
                        ? 'BLOCKED'
                        : 'MIC OFF'}
                  </span>
                </div>
                <p className="text-xs text-[#98a3c7] mb-3">
                  Blow a whistle to test live, or open the Tuner to sample &amp; auto-lock custom
                  pitches. Multi-touch tapping on the outer rings works anytime.
                </p>

                <div className="grid grid-cols-2 gap-2 mb-3">
                  <button
                    type="button"
                    onClick={handleToggleMic}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      micStatus === 'LISTENING'
                        ? 'bg-[#2be07a]/20 border-[#2be07a]/60 text-[#b9ffda]'
                        : 'bg-gradient-to-br from-[#9c5bff]/30 to-[#00d4ff]/26 border-[#79c9ff] text-white'
                    }`}
                  >
                    {micStatus === 'LISTENING'
                      ? '🎙️ Mic ON (Mute)'
                      : micStatus === 'BLOCKED'
                        ? '🎙️ Retry Mic'
                        : '🎙️ Enable Mic'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopPreview();
                      setCalOpen(true);
                    }}
                    className="min-h-[44px] px-3 rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-bold text-white whitespace-nowrap cursor-pointer"
                  >
                    🎯 Tune Whistles
                  </button>
                </div>

                {micError && (
                  <div className="rounded-xl bg-[#ff3b6b]/14 border border-[#ff3b6b]/40 text-[#ffc5d4] px-3 py-2.5 text-xs leading-relaxed mb-3">
                    {micError}
                  </div>
                )}

                {/* Live Hz + Note & Level Meter */}
                <div className="flex items-center justify-between text-xs text-[#98a3c7] font-mono-tabular">
                  <span>
                    Detected:{' '}
                    <strong className="text-white">
                      {setupLiveHz > 0
                        ? `${Math.round(setupLiveHz)} Hz (${hzToNoteName(setupLiveHz)})`
                        : '--- Hz'}
                    </strong>
                  </span>
                  <span
                    className={
                      setupDetectedDegs.size > 0 ? 'font-bold text-[#6dffb0]' : 'text-[#98a3c7]'
                    }
                  >
                    {setupDetectedDegs.size > 0
                      ? `🎵 ${[...setupDetectedDegs].map((d) => SCALE[d - 1].label).join(' + ')}`
                      : micStatus === 'LISTENING'
                        ? 'Listening…'
                        : 'Silent'}
                  </span>
                </div>

                <div className="relative h-2.5 rounded-full bg-white/10 overflow-hidden my-2">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2be07a] via-[#ffd026] to-[#ff3b6b] transition-[width] duration-75"
                    style={{ width: `${meterPct}%` }}
                  />
                  <div
                    className="absolute -top-0.5 -bottom-0.5 w-[3px] bg-white shadow-[0_0_6px_#fff] pointer-events-none"
                    style={{ left: `${gatePct}%` }}
                  />
                </div>

                {/* Gate Slider */}
                <div className="flex items-center gap-2 mt-2.5 text-xs text-[#98a3c7]">
                  <span>Gate:</span>
                  <input
                    type="range"
                    min={-70}
                    max={-24}
                    value={tuning.gateDb}
                    onChange={(e) => handleChangeGate(Number(e.target.value))}
                    className="flex-1 accent-[#00d4ff] cursor-pointer"
                    aria-label="Microphone gate threshold"
                  />
                  <span className="font-mono-tabular w-12 text-right">{tuning.gateDb} dB</span>
                </div>

                {/* Scale Preset & Octave Selector (Tootunes Tuning Model) */}
                <div className="flex items-center justify-between mt-3.5 mb-1.5 gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#98a3c7]">
                    Scale &amp; Octave
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span
                      className={
                        customCount > 0 ? 'font-bold text-[#00e5ff]' : 'text-[#98a3c7]'
                      }
                    >
                      {customCount > 0 ? `${customCount}/8 Custom` : 'Defaults'}
                    </span>
                    {customCount > 0 && (
                      <button
                        type="button"
                        onClick={handleResetScale}
                        className="text-[#ff9bb4] hover:text-white font-bold inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="flex-1 grid grid-cols-2 gap-1">
                    {(['ionian', 'original'] as TuningScaleId[]).map((sid) => (
                      <button
                        key={sid}
                        type="button"
                        onClick={() => handleSelectScale(sid)}
                        className={`min-h-[40px] px-2 rounded-xl border text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                          tuning.scaleId === sid
                            ? 'bg-gradient-to-br from-[#9c5bff]/32 to-[#00d4ff]/28 border-[#79c9ff] text-white'
                            : 'border-white/10 bg-white/[0.04] text-[#dbe4ff] hover:bg-white/[0.08]'
                        }`}
                      >
                        {SCALE_META[sid].shortName}
                      </button>
                    ))}
                  </div>

                  {/* Octave Stepper */}
                  <div className="flex items-center gap-1 p-0.5 rounded-xl bg-white/[0.04] border border-white/10 shrink-0">
                    <button
                      type="button"
                      disabled={activeOctave <= MIN_OCTAVE}
                      onClick={() => handleStepOctave(-1)}
                      aria-label="Lower scale octave"
                      className="min-w-[34px] min-h-[36px] rounded-lg hover:bg-white/[0.1] disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-tabular text-[11px] font-extrabold text-white px-1 min-w-[54px] text-center whitespace-nowrap">
                      {formatOctaveRange(tuning.scaleId, activeOctave)}
                    </span>
                    <button
                      type="button"
                      disabled={activeOctave >= MAX_OCTAVE}
                      onClick={() => handleStepOctave(1)}
                      aria-label="Raise scale octave"
                      className="min-w-[34px] min-h-[36px] rounded-lg hover:bg-white/[0.1] disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Pitch Tolerance */}
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#98a3c7] mt-3 mb-1.5">
                  Pitch Tolerance
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { tol: 40, label: 'Strict ±40¢' },
                    { tol: 68, label: 'Normal ±68¢' },
                    { tol: 95, label: 'Forgiving ±95¢' },
                  ].map((item) => (
                    <button
                      key={item.tol}
                      type="button"
                      onClick={() => handleChangeTolerance(item.tol)}
                      className={`min-h-[40px] px-1 rounded-xl border text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                        tuning.tolCents === item.tol
                          ? 'bg-gradient-to-br from-[#9c5bff]/32 to-[#00d4ff]/28 border-[#79c9ff] text-white'
                          : 'border-white/10 bg-white/[0.04] text-[#dbe4ff] hover:bg-white/[0.08]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </section>
            </div>

            {/* RIGHT COLUMN: 70-Song Library, Preview, Mystery Mode, Difficulty, Tempo Slider & Launch */}
            <div className="lg:col-span-7 space-y-4">
              <section className="rounded-2xl bg-gradient-to-b from-[#181e38]/92 to-[#0e1224]/96 border border-white/10 p-4 shadow-xl">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-[#dbe4ff]">
                    🎵 Pick a Song (4–8 Whistles)
                  </h2>
                  <span className="text-xs text-[#98a3c7] font-mono-tabular">
                    {filteredSongs.length} songs
                  </span>
                </div>

                {/* Category Filter Tabs */}
                <div className="flex gap-1.5 overflow-x-auto pb-2 mb-2.5 ttr-scroll">
                  {CATEGORY_ORDER.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        category === cat
                          ? 'bg-[#00d4ff]/20 border-[#00d4ff] text-white'
                          : 'border-white/10 bg-white/[0.04] text-[#98a3c7] hover:text-white'
                      }`}
                    >
                      {CAT_LABELS[cat]}{' '}
                      <span className="opacity-70 font-mono-tabular">({categoryCounts[cat]})</span>
                    </button>
                  ))}
                </div>

                {/* Setup Song Preview + Mystery Mode Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                  <button
                    type="button"
                    disabled={mysteryMode}
                    onClick={handleToggleSetupPreview}
                    className={`relative overflow-hidden min-h-[46px] px-3.5 rounded-xl border text-xs font-extrabold whitespace-nowrap flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      isPreviewing
                        ? 'border-[#00d4ff] bg-[#00d4ff]/22 text-white'
                        : 'border-white/15 bg-white/[0.06] hover:bg-white/[0.11] text-white'
                    }`}
                  >
                    {isPreviewing && (
                      <span
                        className="absolute left-0 bottom-0 h-[3px] bg-[#00f0ff] transition-[width] duration-75"
                        style={{ width: `${Math.round(previewProgress * 100)}%` }}
                      />
                    )}
                    {isPreviewing ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Stop Preview</span>
                      </>
                    ) : mysteryMode ? (
                      <span>🔒 Preview Hidden (Mystery)</span>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span className="truncate">Preview: {activeSong.title}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={pickRandomMysterySong}
                    className="min-h-[46px] px-3.5 rounded-xl border border-[#ffd026]/50 bg-gradient-to-r from-[#9c5bff]/28 to-[#ff3b8d]/26 hover:brightness-110 text-xs font-extrabold text-white whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    🎲 Random Mystery Song
                  </button>
                </div>

                {mysteryMode && (
                  <div className="rounded-xl px-3 py-2.5 mb-3 bg-[#ffd026]/12 border border-dashed border-[#ffd026]/55 text-[#ffe89e] text-xs text-center font-bold">
                    🕵️ Mystery Song Loaded — Title stays hidden until you reveal it at the end!
                  </div>
                )}

                {/* 70-Song Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[330px] lg:max-h-[370px] overflow-y-auto pr-1 ttr-scroll">
                  {filteredSongs.map((s) => {
                    const uniq = getUniqueNoteCount(s);
                    const isActive = !mysteryMode && selectedSongId === s.id;
                    const noteColorClass =
                      uniq === 8
                        ? 'text-[#8affc1]'
                        : uniq >= 6
                          ? 'text-[#ffe485]'
                          : 'text-[#79d8ff]';
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          stopPreview();
                          setSelectedSongId(s.id);
                          setMysteryMode(false);
                          setMysteryRevealed(true);
                        }}
                        className={`text-left p-3 rounded-xl border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
                          isActive
                            ? 'border-[#00d4ff] bg-[#00d4ff]/16 shadow-[0_0_14px_rgba(0,212,255,0.22)]'
                            : 'border-white/10 bg-white/[0.035] hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="text-[13px] font-bold text-white leading-snug">
                          {CAT_ICONS[s.category]} {s.title}
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#98a3c7]">
                          <span>{s.bpm} BPM</span>
                          <span className={`font-extrabold ${noteColorClass}`}>
                            {uniq} notes
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Difficulty Selector */}
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#98a3c7] mt-4 mb-2">
                  Difficulty (Same Song, Dynamic Chart)
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'easy',
                        label: '🌱 Easy',
                        activeCls: 'bg-[#2be07a]/22 border-[#2be07a] text-[#b9ffda]',
                      },
                      {
                        id: 'medium',
                        label: '⚡ Medium',
                        activeCls: 'bg-[#ffd026]/22 border-[#ffd026] text-[#fff1b8]',
                      },
                      {
                        id: 'hard',
                        label: '🔥 Hard (Chords!)',
                        activeCls: 'bg-[#ff3b6b]/26 border-[#ff4f86] text-[#ffd0df]',
                      },
                    ] as const
                  ).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDifficulty(d.id)}
                      className={`min-h-[44px] px-2 rounded-xl border text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer ${
                        difficulty === d.id
                          ? d.activeCls
                          : 'border-white/10 bg-white/[0.04] text-[#dbe4ff] hover:bg-white/[0.08]'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>

                {/* Continuous 60%–140% Tempo Slider + Quick Presets + Metronome */}
                <div className="flex items-center justify-between gap-2 mt-4 mb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#98a3c7]">
                    Speed &amp; Woodblock Metronome
                  </span>
                  <span className="font-mono-tabular text-xs font-extrabold text-[#ffd026]">
                    {tempoPct}%{' '}
                    <span className="text-[#98a3c7] font-semibold">
                      {mysteryMode ? '· Mystery BPM' : `· ${effectiveBpm} BPM`}
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-2.5 mb-2.5">
                  <span className="font-mono-tabular text-[11px] text-[#98a3c7] w-9">60%</span>
                  <input
                    type="range"
                    min={60}
                    max={140}
                    step={5}
                    value={tempoPct}
                    onChange={(e) => {
                      stopPreview();
                      setTempoMult(Number(e.target.value) / 100);
                    }}
                    aria-label="Song playback speed percentage"
                    className="flex-1 accent-[#ffd026] cursor-pointer"
                  />
                  <span className="font-mono-tabular text-[11px] text-[#98a3c7] w-10 text-right">
                    140%
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { val: 0.75, label: '0.75× Slow' },
                    { val: 1.0, label: '1.0× Normal' },
                    { val: 1.25, label: '1.25× Fast' },
                  ].map((t) => {
                    const isPresetActive = Math.abs(tempoMult - t.val) < 0.005;
                    return (
                      <button
                        key={t.val}
                        type="button"
                        onClick={() => {
                          stopPreview();
                          setTempoMult(t.val);
                        }}
                        className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                          isPresetActive
                            ? 'bg-gradient-to-br from-[#9c5bff]/32 to-[#00d4ff]/28 border-[#79c9ff] text-white'
                            : 'border-white/10 bg-white/[0.04] text-[#dbe4ff] hover:bg-white/[0.08]'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setMetronomeOn((m) => !m)}
                    className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      metronomeOn
                        ? 'bg-gradient-to-br from-[#9c5bff]/32 to-[#00d4ff]/28 border-[#79c9ff] text-white'
                        : 'border-white/10 bg-white/[0.04] text-[#98a3c7]'
                    }`}
                  >
                    🪵 Click: {metronomeOn ? 'ON' : 'OFF'}
                  </button>
                </div>
              </section>

              {!activeSongHasHumanNotes && (
                <div className="rounded-xl px-3.5 py-2.5 bg-[#ffd026]/12 border border-[#ffd026]/45 text-[#ffe89e] text-xs font-semibold">
                  Heads up: all notes in <strong>{activeSong.title}</strong> currently sit on 🤖
                  CPU seats. Toggle one of its notes to Human 👤 on the left if you want to play it!
                </div>
              )}

              {/* Primary Launch CTA */}
              <button
                type="button"
                onClick={() => {
                  stopPreview();
                  whistleAudio.ensureAudioCtx();
                  setScreen('playing');
                }}
                className="w-full min-h-[56px] rounded-2xl bg-gradient-to-r from-[#ff3b8d] via-[#ff7a2f] to-[#00d4ff] font-display text-lg font-black tracking-wide text-white shadow-[0_8px_28px_rgba(255,59,141,0.36)] hover:brightness-105 active:scale-[0.985] transition-all cursor-pointer"
              >
                🚀 START SHOWDOWN!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 60FPS RADIAL GAMEPLAY SCREEN ==================== */}
      {screen === 'playing' && (
        <GameplayCanvas
          song={activeSong}
          cpuMask={cpuMask}
          difficulty={difficulty}
          tempoMult={tempoMult}
          metronomeOn={metronomeOn}
          mysteryMode={mysteryMode}
          mysteryRevealed={mysteryRevealed}
          freqs={freqs}
          liveFrameRef={liveFrameRef}
          onFinish={handleFinishGame}
          onQuitToSetup={() => setScreen('setup')}
        />
      )}

      {/* ==================== END / REVEAL SCREEN ==================== */}
      {screen === 'end' && lastResult && (
        <EndScreen
          result={lastResult}
          session={session}
          freqs={freqs}
          mysteryMode={mysteryMode}
          mysteryRevealed={mysteryRevealed}
          onRevealMystery={() => setMysteryRevealed(true)}
          onLevelUp={(nextDiff) => {
            setDifficulty(nextDiff);
            setScreen('playing');
          }}
          onReplaySame={() => setScreen('playing')}
          onNextMystery={() => {
            pickRandomMysterySong();
            setScreen('playing');
          }}
          onBackToSetup={() => setScreen('setup')}
        />
      )}

      {/* ==================== MODALS ==================== */}
      <CalibrationModal
        open={calOpen}
        scaleId={tuning.scaleId}
        octave={activeOctave}
        defaults={activeDefaults}
        freqs={freqs}
        customMask={customMask}
        gateDb={tuning.gateDb}
        micStatus={micStatus}
        micError={micError}
        liveFrameRef={liveFrameRef}
        onClose={() => setCalOpen(false)}
        onEnsureMic={handleEnsureMic}
        onReleaseMicIfTunerOwned={handleReleaseMic}
        onSelectScale={handleSelectScale}
        onStepOctave={handleStepOctave}
        onChangeGate={handleChangeGate}
        onSaveCustomFreq={handleSaveCustomFreq}
        onResetSlot={handleResetSlot}
        onResetScale={handleResetScale}
        onAutoFillFromFirst={handleAutoFillFromFirst}
      />

      <SessionModal
        open={sessionOpen}
        session={session}
        onClose={() => setSessionOpen(false)}
        onResetSession={handleResetSession}
      />

      {/* ==================== TOAST ==================== */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 bottom-5 -translate-x-1/2 z-[120] bg-[#141b33] border border-[#2be07a]/55 text-[#eafff3] px-4 py-2.5 rounded-2xl text-xs font-extrabold shadow-2xl max-w-[90vw] text-center pointer-events-none"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
