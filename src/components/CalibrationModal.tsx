import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, Volume2, X } from 'lucide-react';
import { whistleAudio } from '../audio/whistleAudio';
import { SCALE, hzToNoteName } from '../data/songs';
import {
  MAX_OCTAVE,
  MIN_OCTAVE,
  SCALE_META,
  formatOctaveRange,
  getCentsDelta,
  getSlotDisplayNote,
} from '../data/tuning';
import type { MicAnalysisFrame, MicStatus, TuningScaleId } from '../types';

interface CalibrationModalProps {
  open: boolean;
  scaleId: TuningScaleId;
  octave: number;
  defaults: number[];
  freqs: number[];
  customMask: boolean[];
  gateDb: number;
  micStatus: MicStatus;
  micError: string | null;
  liveFrameRef: React.RefObject<MicAnalysisFrame>;
  onClose: () => void;
  onEnsureMic: () => Promise<boolean>;
  onReleaseMicIfTunerOwned: () => void;
  onSelectScale: (scaleId: TuningScaleId) => void;
  onStepOctave: (delta: number) => void;
  onChangeGate: (db: number) => void;
  onSaveCustomFreq: (slotIdx: number, hz: number) => void;
  onResetSlot: (slotIdx: number) => void;
  onResetScale: () => void;
  onAutoFillFromFirst: () => void;
}

type TunerPhase = 'idle' | 'reference' | 'listening';

const RING_CIRCUMFERENCE = 389.56; // 2 * PI * 62
const LOCK_DURATION_MS = 260;
const LOCK_MIN_FRAMES = 12;

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  open,
  scaleId,
  octave,
  defaults,
  freqs,
  customMask,
  gateDb,
  micStatus,
  micError,
  liveFrameRef,
  onClose,
  onEnsureMic,
  onReleaseMicIfTunerOwned,
  onSelectScale,
  onStepOctave,
  onChangeGate,
  onSaveCustomFreq,
  onResetSlot,
  onResetScale,
  onAutoFillFromFirst,
}) => {
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [phase, setPhase] = useState<TunerPhase>('idle');
  const [justSavedSlot, setJustSavedSlot] = useState<number | null>(null);
  const [liveHz, setLiveHz] = useState(0);
  const [liveDb, setLiveDb] = useState(-90);
  const [lockProgress, setLockProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState(
    'Tap any whistle below: hear the short sample, then blow to lock & auto-stop.'
  );

  // Refs for stable 60fps capture loop
  const sessionTokenRef = useRef(0);
  const phaseRef = useRef<TunerPhase>('idle');
  phaseRef.current = phase;
  const activeSlotRef = useRef<number | null>(null);
  activeSlotRef.current = activeSlot;
  const freqsRef = useRef(freqs);
  freqsRef.current = freqs;
  const customMaskRef = useRef(customMask);
  customMaskRef.current = customMask;
  const micStatusRef = useRef(micStatus);
  micStatusRef.current = micStatus;
  const tunerOwnedMicRef = useRef(false);

  // Steady-pitch accumulator modeled on Tootunes Tuning.accept(f)
  const steadyStartRef = useRef(0);
  const steadyCountRef = useRef(0);
  const steadySumRef = useRef(0);
  const refTimerRef = useRef<number | null>(null);

  const clearSteady = () => {
    steadyStartRef.current = 0;
    steadyCountRef.current = 0;
    steadySumRef.current = 0;
    setLockProgress(0);
  };

  const cancelCapture = useCallback(
    (nextMessage?: string) => {
      sessionTokenRef.current += 1;
      if (refTimerRef.current !== null) {
        window.clearTimeout(refTimerRef.current);
        refTimerRef.current = null;
      }
      whistleAudio.stopReferenceSample();
      if (tunerOwnedMicRef.current) {
        tunerOwnedMicRef.current = false;
        onReleaseMicIfTunerOwned();
      }
      phaseRef.current = 'idle';
      activeSlotRef.current = null;
      setPhase('idle');
      setActiveSlot(null);
      setLiveHz(0);
      clearSteady();
      if (nextMessage !== undefined) {
        setStatusMsg(nextMessage);
      }
    },
    [onReleaseMicIfTunerOwned]
  );

  // Clean up whenever modal closes or unmounts
  useEffect(() => {
    if (!open) {
      cancelCapture();
      setJustSavedSlot(null);
    } else {
      setStatusMsg('Tap any whistle below: hear the short sample, then blow to lock & auto-stop.');
    }
  }, [open, cancelCapture]);

  // Cancel active capture if scale or octave changes
  useEffect(() => {
    if (!open) return;
    cancelCapture(
      `Loaded ${SCALE_META[scaleId].name} (${formatOctaveRange(scaleId, octave)}). Tap a whistle to tune.`
    );
    setJustSavedSlot(null);
  }, [scaleId, octave, open, cancelCapture]);

  // Tap any whistle tile: plays 500ms reference sample -> 150ms echo guard -> listens -> instant auto-stop on lock!
  const handleTapWhistleSlot = useCallback(
    (idx: number) => {
      setSelectedSlot(idx);
      setJustSavedSlot(null);

      // Tapping the currently active whistle cancels immediately (exact Tootunes behavior)
      if (activeSlotRef.current === idx && phaseRef.current !== 'idle') {
        cancelCapture('Tuning cancelled. Tap any whistle to sample and tune.');
        return;
      }

      cancelCapture();
      const token = ++sessionTokenRef.current;
      const targetRefHz = defaults[idx];
      const slotNote = getSlotDisplayNote(scaleId, octave, idx);

      activeSlotRef.current = idx;
      phaseRef.current = 'reference';
      setActiveSlot(idx);
      setPhase('reference');
      setStatusMsg(
        `🔊 Reference tone (${slotNote} · ${Math.round(targetRefHz)} Hz) — wait to blow…`
      );

      whistleAudio.playReferenceSample(targetRefHz, 0.5);

      refTimerRef.current = window.setTimeout(async () => {
        refTimerRef.current = null;
        if (sessionTokenRef.current !== token) return;

        const wasAlreadyListening = micStatusRef.current === 'LISTENING';
        if (!wasAlreadyListening) {
          const ok = await onEnsureMic();
          if (sessionTokenRef.current !== token) {
            if (ok) onReleaseMicIfTunerOwned();
            return;
          }
          if (!ok) {
            cancelCapture('Microphone unavailable — allow mic access or use -5 / +5 Hz.');
            return;
          }
          tunerOwnedMicRef.current = true;
        }

        if (sessionTokenRef.current !== token) return;
        clearSteady();
        phaseRef.current = 'listening';
        setPhase('listening');
        setStatusMsg(`🎙️ Blow Whistle ${idx + 1} now — stops automatically on lock!`);
      }, 650);
    },
    [
      defaults,
      scaleId,
      octave,
      cancelCapture,
      onEnsureMic,
      onReleaseMicIfTunerOwned,
    ]
  );

  // 60fps steady-pitch detector modeled on Tootunes Tuning.accept(f) with immediate auto-stop
  useEffect(() => {
    if (!open) return;
    let rafId = 0;

    const tick = (now: number) => {
      const frame = liveFrameRef.current;
      setLiveDb(frame.db);

      if (phaseRef.current !== 'listening' || activeSlotRef.current === null) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const f = frame.peakHz;
      if (f >= 235 && f <= 5500) {
        setLiveHz(f);
        // Tootunes stability check: within ±2.5% of running average
        if (
          steadyCountRef.current > 0 &&
          Math.abs((f * steadyCountRef.current) / steadySumRef.current - 1) > 0.025
        ) {
          steadyStartRef.current = now;
          steadyCountRef.current = 1;
          steadySumRef.current = f;
        } else {
          if (steadyCountRef.current === 0) {
            steadyStartRef.current = now;
          }
          steadyCountRef.current += 1;
          steadySumRef.current += f;
        }

        const timeFrac = Math.min(1, (now - steadyStartRef.current) / LOCK_DURATION_MS);
        const countFrac = Math.min(1, steadyCountRef.current / LOCK_MIN_FRAMES);
        const progress = Math.min(timeFrac, countFrac);
        setLockProgress(progress);
        setStatusMsg(`Locking pitch… ${Math.round(progress * 100)}%`);

        if (progress >= 1) {
          const lockedHz = Math.round((steadySumRef.current / steadyCountRef.current) * 10) / 10;
          const idx = activeSlotRef.current;

          // Collision check within ±25 cents against other slots
          let dupIdx = -1;
          const curFreqs = freqsRef.current;
          for (let k = 0; k < 8; k++) {
            if (k !== idx && Math.abs(1200 * Math.log2(lockedHz / curFreqs[k])) < 25) {
              dupIdx = k;
              break;
            }
          }

          // IMMEDIATELY stop recording/listening — no waiting!
          onSaveCustomFreq(idx, lockedHz);
          cancelCapture(
            dupIdx !== -1
              ? `⚠️ Saved ${Math.round(lockedHz)} Hz (close to Whistle ${dupIdx + 1}) — recording stopped`
              : `✅ Saved Whistle ${idx + 1} at ${Math.round(lockedHz)} Hz (Custom) — recording stopped`
          );
          setJustSavedSlot(idx);
          whistleAudio.playCalibrationChime();
        }
      } else {
        setLiveHz(0);
        clearSteady();
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, liveFrameRef, onSaveCustomFreq, cancelCapture]);

  if (!open) return null;

  const customCount = customMask.filter(Boolean).length;
  const activeNote = SCALE[selectedSlot];
  const selectedIsCustom = customMask[selectedSlot];
  const selectedDeltaCents = getCentsDelta(freqs[selectedSlot], defaults[selectedSlot]);
  const meterPct = Math.max(0, Math.min(100, ((liveDb + 90) / 70) * 100));
  const gatePct = Math.max(0, Math.min(100, ((gateDb + 90) / 70) * 100));
  const dashOffset = (RING_CIRCUMFERENCE * (1 - lockProgress)).toFixed(2);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#04060e]/82 backdrop-blur-md flex items-center justify-center p-3"
      onClick={() => {
        cancelCapture();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tootunes Whistle Tuner"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[500px] max-h-[88dvh] bg-[#101426] border border-white/14 rounded-2xl flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Sticky Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-3.5 border-b border-white/10 bg-[#141931]">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white leading-tight">
              🎯 Whistle Tuner
            </h2>
            <p className="text-[11px] text-[#98a3c7] mt-0.5">
              {SCALE_META[scaleId].name} · {formatOctaveRange(scaleId, octave)} ·{' '}
              <span className={customCount > 0 ? 'text-[#00e5ff] font-bold' : ''}>
                {customCount > 0 ? `${customCount}/8 custom` : 'Factory defaults'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelCapture();
              onClose();
            }}
            aria-label="Close whistle tuner"
            className="min-w-[40px] min-h-[40px] rounded-xl border border-white/12 bg-white/6 hover:bg-white/12 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto ttr-scroll px-4 py-3.5 space-y-3">
          {/* Scale Presets + Octave Stepper */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[200px] grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#080a14]/75 border border-white/10">
              {(['ionian', 'original'] as TuningScaleId[]).map((sid) => (
                <button
                  key={sid}
                  type="button"
                  onClick={() => onSelectScale(sid)}
                  className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    scaleId === sid
                      ? 'bg-gradient-to-br from-[#9c5bff]/35 to-[#00d4ff]/30 text-white border border-[#79c9ff]/60'
                      : 'text-[#98a3c7] hover:text-white'
                  }`}
                >
                  {SCALE_META[sid].name}
                </button>
              ))}
            </div>

            {/* Octave Stepper */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#080a14]/75 border border-white/10 shrink-0">
              <button
                type="button"
                disabled={octave <= MIN_OCTAVE}
                onClick={() => onStepOctave(-1)}
                aria-label="Lower octave"
                className="min-w-[36px] min-h-[38px] rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="px-2 font-mono-tabular text-xs font-extrabold text-white whitespace-nowrap min-w-[64px] text-center">
                {formatOctaveRange(scaleId, octave)}
              </span>
              <button
                type="button"
                disabled={octave >= MAX_OCTAVE}
                onClick={() => onStepOctave(1)}
                aria-label="Raise octave"
                className="min-w-[36px] min-h-[38px] rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 4x2 Tap-to-Tune Grid */}
          <div className="grid grid-cols-4 gap-2">
            {SCALE.map((n, i) => {
              const isSelected = selectedSlot === i;
              const isActive = activeSlot === i && phase !== 'idle';
              const isCustom = customMask[i];
              const isSavedFlash = justSavedSlot === i && phase === 'idle';
              const noteTag = getSlotDisplayNote(scaleId, octave, i);

              return (
                <button
                  key={n.deg}
                  type="button"
                  onClick={() => handleTapWhistleSlot(i)}
                  className={`relative min-h-[66px] px-1.5 py-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col justify-between ${
                    isActive
                      ? phase === 'reference'
                        ? 'border-[#ffd026] bg-[#ffd026]/18 shadow-[0_0_14px_rgba(255,208,38,0.3)]'
                        : 'border-[#00f0ff] bg-[#00d4ff]/20 shadow-[0_0_16px_rgba(0,240,255,0.38)]'
                      : isSavedFlash
                        ? 'border-[#2be07a] bg-[#2be07a]/16'
                        : isSelected
                          ? 'border-[#79c9ff]/75 bg-white/[0.08]'
                          : 'border-white/10 bg-white/[0.035] hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full text-[9.5px] leading-none">
                    <span className="font-mono-tabular text-[#98a3c7]">{noteTag}</span>
                    {isCustom ? (
                      <span className="font-extrabold text-[#00e5ff]">Custom</span>
                    ) : (
                      <span className="text-slate-500">Def</span>
                    )}
                  </div>
                  <div
                    className="font-display text-sm font-black leading-tight my-0.5"
                    style={{ color: n.color }}
                  >
                    {n.label}
                  </div>
                  <div className="font-mono-tabular text-[11px] font-bold text-slate-200 leading-none">
                    {Math.round(freqs[i])} Hz
                  </div>
                </button>
              );
            })}
          </div>

          {micError && (
            <div className="rounded-xl bg-[#ff3b6b]/14 border border-[#ff3b6b]/40 text-[#ffc5d4] px-3 py-2.5 text-xs leading-relaxed">
              {micError}
            </div>
          )}

          {/* Central Tap-Sample-Listen-Stop Stage */}
          <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5 text-center">
            <div className="flex items-center justify-between gap-2 text-xs mb-1">
              <span className="font-display font-black" style={{ color: activeNote.color }}>
                Whistle {activeNote.deg} • {getSlotDisplayNote(scaleId, octave, selectedSlot)}
              </span>
              <span className="font-mono-tabular text-[#98a3c7]">
                {selectedIsCustom
                  ? `Custom ${Math.round(freqs[selectedSlot])} Hz (${selectedDeltaCents >= 0 ? '+' : ''}${selectedDeltaCents}¢)`
                  : `Default ${Math.round(defaults[selectedSlot])} Hz`}
              </span>
            </div>

            <div className="relative w-[138px] h-[138px] mx-auto my-2">
              <svg viewBox="0 0 144 144" width="138" height="138">
                <circle
                  cx="72"
                  cy="72"
                  r="62"
                  fill="none"
                  stroke="rgba(255,255,255,0.09)"
                  strokeWidth="9"
                />
                <circle
                  cx="72"
                  cy="72"
                  r="62"
                  fill="none"
                  stroke={
                    phase === 'reference'
                      ? '#ffd026'
                      : phase === 'listening'
                        ? activeNote.color
                        : '#2be07a'
                  }
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={phase === 'listening' ? dashOffset : RING_CIRCUMFERENCE}
                  transform="rotate(-90 72 72)"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <div className="font-mono-tabular text-xl font-black text-white">
                  {phase === 'listening'
                    ? liveHz > 0
                      ? `${Math.round(liveHz)} Hz`
                      : '--- Hz'
                    : `${Math.round(freqs[selectedSlot])} Hz`}
                </div>
                <div
                  className={`text-[11px] font-extrabold mt-0.5 ${
                    phase === 'reference'
                      ? 'text-[#ffd026]'
                      : phase === 'listening'
                        ? 'text-[#00f0ff]'
                        : 'text-[#98a3c7]'
                  }`}
                >
                  {phase === 'reference'
                    ? 'Playing sample…'
                    : phase === 'listening'
                      ? liveHz > 0
                        ? hzToNoteName(liveHz)
                        : 'Blow now!'
                      : hzToNoteName(freqs[selectedSlot])}
                </div>
              </div>
            </div>

            <div
              className={`text-xs font-bold min-h-[18px] ${
                phase === 'listening'
                  ? 'text-[#00f0ff]'
                  : phase === 'reference'
                    ? 'text-[#ffd026]'
                    : 'text-[#dbe4ff]'
              }`}
            >
              {statusMsg}
            </div>

            {/* Primary Action Button for Selected Slot */}
            <div className="flex gap-2 mt-3">
              <button
                type="button"
                onClick={() => handleTapWhistleSlot(selectedSlot)}
                className={`flex-1 min-h-[44px] px-3 rounded-xl font-display font-extrabold text-xs whitespace-nowrap transition-all cursor-pointer ${
                  activeSlot === selectedSlot && phase !== 'idle'
                    ? 'border border-[#ff4f86] bg-[#ff3b6b]/20 text-[#ffd0df]'
                    : 'bg-gradient-to-r from-[#ff3b8d] via-[#ff7a2f] to-[#00d4ff] text-white shadow-md active:scale-[0.98]'
                }`}
              >
                {activeSlot === selectedSlot && phase !== 'idle'
                  ? '⏹ Cancel Listening'
                  : `🎙️ Sample & Tune Whistle ${selectedSlot + 1}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelCapture();
                  whistleAudio.playReferenceSample(freqs[selectedSlot], 0.45);
                }}
                aria-label="Play current whistle pitch"
                className="min-h-[44px] px-3 rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-bold text-white whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                Hear
              </button>
            </div>

            {/* Live Level Meter + Gate Slider */}
            <div className="relative h-2 rounded-full bg-white/10 overflow-hidden mt-3">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2be07a] via-[#ffd026] to-[#ff3b6b] transition-[width] duration-75"
                style={{ width: `${meterPct}%` }}
              />
              <div
                className="absolute -top-0.5 -bottom-0.5 w-[3px] bg-white shadow-[0_0_6px_#fff] pointer-events-none"
                style={{ left: `${gatePct}%` }}
              />
            </div>

            <div className="flex items-center gap-2 mt-2 text-xs text-[#98a3c7]">
              <span>Mic Gate:</span>
              <input
                type="range"
                min={-70}
                max={-24}
                value={gateDb}
                onChange={(e) => onChangeGate(Number(e.target.value))}
                className="flex-1 accent-[#00d4ff] cursor-pointer"
                aria-label="Microphone noise gate threshold"
              />
              <span className="font-mono-tabular w-12 text-right">{gateDb} dB</span>
            </div>
          </div>

          {/* Fine Nudge & Reset Controls */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                cancelCapture();
                onSaveCustomFreq(selectedSlot, Math.max(180, Math.round((freqs[selectedSlot] - 5) * 10) / 10));
              }}
              className="min-h-[42px] rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-mono-tabular font-bold text-white whitespace-nowrap cursor-pointer"
            >
              −5 Hz
            </button>
            <button
              type="button"
              onClick={() => {
                cancelCapture();
                onSaveCustomFreq(selectedSlot, Math.min(5400, Math.round((freqs[selectedSlot] + 5) * 10) / 10));
              }}
              className="min-h-[42px] rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-mono-tabular font-bold text-white whitespace-nowrap cursor-pointer"
            >
              +5 Hz
            </button>
            <button
              type="button"
              disabled={!selectedIsCustom}
              onClick={() => {
                cancelCapture(`Restored Whistle ${selectedSlot + 1} to scale default.`);
                onResetSlot(selectedSlot);
              }}
              className="min-h-[42px] px-2 rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 disabled:cursor-not-allowed text-xs font-bold text-slate-200 whitespace-nowrap flex items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset #{selectedSlot + 1}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                cancelCapture('Auto-filled whistles 2–8 in C Major from Whistle 1.');
                onAutoFillFromFirst();
              }}
              className="min-h-[42px] px-2 rounded-xl border border-[#79c9ff]/35 bg-[#9c5bff]/18 hover:bg-[#9c5bff]/28 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
            >
              ✨ Fill 2–8 from #1
            </button>
            <button
              type="button"
              disabled={customCount === 0}
              onClick={() => {
                cancelCapture('Scale defaults restored.');
                onResetScale();
              }}
              className="min-h-[42px] px-2 rounded-xl border border-[#ff3b6b]/35 bg-[#ff3b6b]/12 hover:bg-[#ff3b6b]/22 disabled:opacity-35 disabled:cursor-not-allowed text-xs font-bold text-[#ff9bb4] whitespace-nowrap cursor-pointer"
            >
              ↺ Reset Scale ({customCount})
            </button>
          </div>

          <p className="text-[11px] text-[#98a3c7] text-center">
            Custom frequencies save separately for each scale preset and octave.
          </p>
        </div>
      </div>
    </div>
  );
};
