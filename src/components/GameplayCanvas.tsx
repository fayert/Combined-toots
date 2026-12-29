import React, { useEffect, useRef, useState } from 'react';
import { whistleAudio } from '../audio/whistleAudio';
import { SCALE, buildChart, computeGrade } from '../data/songs';
import type {
  Difficulty,
  MicAnalysisFrame,
  SongDefinition,
  SongResult,
  WhistleResult,
} from '../types';

interface GameplayCanvasProps {
  song: SongDefinition;
  cpuMask: boolean[];
  difficulty: Difficulty;
  tempoMult: number;
  metronomeOn: boolean;
  mysteryMode: boolean;
  mysteryRevealed: boolean;
  freqs: number[];
  liveFrameRef: React.RefObject<MicAnalysisFrame>;
  onFinish: (result: SongResult) => void;
  onQuitToSetup: () => void;
}

interface ActiveNote {
  id: number;
  deg: number;
  beat: number;
  dur: number;
  chordId: number | null;
  targetSec: number;
  durSec: number;
  status: 'pending' | 'hit' | 'missed';
}

interface LaneRuntime {
  deg: number;
  streak: number;
  maxStreak: number;
  perf: number;
  great: number;
  good: number;
  miss: number;
  points: number;
  pulse: number;
  micGlow: number;
  firePhase: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
  additive: boolean;
  type: 'spark' | 'fire' | 'smoke';
}

interface Popup {
  deg: number;
  text: string;
  color: string;
  born: number;
  life: number;
  scale: number;
}

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  alpha: number;
  lw: number;
}

interface LaserFlash {
  deg: number;
  color: string;
  alpha: number;
}

interface FloatingConfetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  sym: string;
  color: string;
  life: number;
  maxLife: number;
}

function laneAngle(deg: number): number {
  return (((deg - 1) * 45 - 90) * Math.PI) / 180;
}

export const GameplayCanvas: React.FC<GameplayCanvasProps> = ({
  song,
  cpuMask,
  difficulty,
  tempoMult,
  metronomeOn,
  mysteryMode,
  mysteryRevealed,
  freqs,
  liveFrameRef,
  onFinish,
  onQuitToSetup,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  const [restartNonce, setRestartNonce] = useState(0);

  const pausedRef = useRef(false);
  const pausePerfRef = useRef(0);
  const freqsRef = useRef(freqs);
  freqsRef.current = freqs;
  const cpuMaskRef = useRef(cpuMask);
  cpuMaskRef.current = cpuMask;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const cpuMaskKey = cpuMask.map((v) => (v ? '1' : '0')).join('');

  // Geometry refs updated on resize
  const geomRef = useRef({ cw: 360, ch: 640, cx: 180, cy: 320, rHub: 44, rRing: 145 });

  // Mutable 60fps engine state (never causes React re-renders per frame)
  const engineRef = useRef<{
    running: boolean;
    finished: boolean;
    notes: ActiveNote[];
    bpm: number;
    beatDur: number;
    travelBeats: number;
    startPerf: number;
    elapsedSec: number;
    endSec: number;
    lastBeatInt: number;
    score: number;
    groupCombo: number;
    maxGroupCombo: number;
    hype: number;
    feverLevel: number;
    lastFireworkSec: number;
    lanes: LaneRuntime[];
    particles: Particle[];
    popups: Popup[];
    shockwaves: Shockwave[];
    lasers: LaserFlash[];
    floatingNotes: FloatingConfetti[];
    tappedDegs: Map<number, number>;
    prevDetected: Set<number>;
  } | null>(null);

  // Lock body scroll during gameplay
  useEffect(() => {
    document.body.classList.add('playing-locked');
    return () => {
      document.body.classList.remove('playing-locked');
    };
  }, []);

  // Keep phone screen awake while lying flat on the table
  useEffect(() => {
    if (paused || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    const wakeLockApi = (
      navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      }
    ).wakeLock;

    wakeLockApi
      ?.request('screen')
      .then((s) => {
        sentinel = s;
      })
      .catch(() => {});

    return () => {
      sentinel?.release().catch(() => {});
    };
  }, [paused]);

  const spawnFireworkBurst = (fx: number, fy: number, count = 28) => {
    const g = engineRef.current;
    if (!g) return;
    const palette = ['#ff3b6b', '#ffd026', '#2be07a', '#00e5ff', '#ff4fd8', '#ffffff'];
    for (let k = 0; k < count; k++) {
      const a = (Math.PI * 2 * k) / count + Math.random() * 0.18;
      const spd = 85 + Math.random() * 190;
      g.particles.push({
        x: fx,
        y: fy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: 2.5 + Math.random() * 3.5,
        color: palette[k % palette.length],
        life: 0.6 + Math.random() * 0.5,
        maxLife: 1.1,
        additive: true,
        type: 'spark',
      });
    }
  };

  const triggerNoteAttempt = (deg: number, isTap: boolean) => {
    const g = engineRef.current;
    if (!g || !g.running) return;
    // CPU lanes are auto-played with perfect timing and never accept human mic/tap grading
    if (cpuMaskRef.current[deg - 1]) return;

    const lane = g.lanes[deg - 1];
    lane.pulse = 1.0;

    const easyBoost = difficulty === 'easy' ? 0.06 : 0;
    const wPerf = 0.14 + easyBoost;
    const wGreat = 0.25 + easyBoost;
    const wGood = 0.37 + easyBoost;

    let bestNote: ActiveNote | null = null;
    let bestAbs = Infinity;
    for (const n of g.notes) {
      if (n.status !== 'pending' || n.deg !== deg) continue;
      const diff = Math.abs(n.targetSec - g.elapsedSec);
      if (diff <= wGood && diff < bestAbs) {
        bestAbs = diff;
        bestNote = n;
      }
    }

    if (!bestNote) {
      if (isTap) {
        whistleAudio.muteMicFor(260);
        whistleAudio.playWhistleTone(freqsRef.current[deg - 1], 0.16, 0.13);
      }
      return;
    }

    bestNote.status = 'hit';
    if (isTap) {
      whistleAudio.muteMicFor(300);
      whistleAudio.playWhistleTone(
        freqsRef.current[deg - 1],
        Math.min(0.45, bestNote.durSec),
        0.16
      );
    }

    let kind: 'perf' | 'great' | 'good' = 'good';
    let basePts = 100;
    let label = 'GOOD';
    let pColor = '#ffd026';

    if (bestAbs <= wPerf) {
      kind = 'perf';
      basePts = 300;
      label = 'PERFECT! ✨';
      pColor = '#00f0ff';
    } else if (bestAbs <= wGreat) {
      kind = 'great';
      basePts = 200;
      label = 'GREAT!';
      pColor = '#2be07a';
    }

    lane[kind]++;
    lane.streak++;
    if (lane.streak > lane.maxStreak) lane.maxStreak = lane.streak;

    g.groupCombo++;
    if (g.groupCombo > g.maxGroupCombo) g.maxGroupCombo = g.groupCombo;
    g.hype = Math.min(100, g.hype + (kind === 'perf' ? 11 : 7));

    const prevFever = g.feverLevel;
    g.feverLevel = g.groupCombo >= 20 ? 2 : g.groupCombo >= 10 || g.hype >= 85 ? 1 : 0;
    const { cx, cy, rRing } = geomRef.current;
    if (g.feverLevel > prevFever) {
      whistleAudio.playSubBoom();
      spawnFireworkBurst(cx, cy, g.feverLevel === 2 ? 42 : 26);
    }

    const streakMult = lane.streak >= 8 ? 3 : lane.streak >= 5 ? 2 : 1;
    const feverMult = g.feverLevel >= 2 ? 1.75 : g.feverLevel === 1 ? 1.5 : 1;
    const earned = Math.round(basePts * streakMult * feverMult);
    lane.points += earned;
    g.score += earned;

    const ang = laneAngle(deg);
    const rx = cx + rRing * Math.cos(ang);
    const ry = cy + rRing * Math.sin(ang);
    const nCol = SCALE[deg - 1].color;

    g.popups.push({
      deg,
      text: label,
      color: pColor,
      born: g.elapsedSec,
      life: 0.72,
      scale: kind === 'perf' ? 1.25 : 1.0,
    });

    g.shockwaves.push({
      x: rx,
      y: ry,
      r: 16,
      maxR: kind === 'perf' ? 74 : 52,
      color: pColor,
      alpha: 1,
      lw: kind === 'perf' ? 4 : 2.5,
    });

    if (kind === 'perf') {
      g.shockwaves.push({
        x: rx,
        y: ry,
        r: 8,
        maxR: 98,
        color: nCol,
        alpha: 0.85,
        lw: 2.5,
      });
      g.lasers.push({ deg, color: nCol, alpha: 1 });
      for (let k = 0; k < 24; k++) {
        const a = (Math.PI * 2 * k) / 24 + Math.random() * 0.25;
        const spd = 70 + Math.random() * 170;
        g.particles.push({
          x: rx,
          y: ry,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          r: 2.5 + Math.random() * 3.5,
          color: k % 3 === 0 ? '#ffffff' : k % 2 === 0 ? pColor : nCol,
          life: 0.45 + Math.random() * 0.35,
          maxLife: 0.8,
          additive: true,
          type: 'spark',
        });
      }
    } else {
      for (let k = 0; k < 12; k++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 45 + Math.random() * 110;
        g.particles.push({
          x: rx,
          y: ry,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          r: 2 + Math.random() * 2.5,
          color: pColor,
          life: 0.35 + Math.random() * 0.25,
          maxLife: 0.6,
          additive: true,
          type: 'spark',
        });
      }
    }
  };

  // Initialize game simulation + 60fps canvas loop
  useEffect(() => {
    whistleAudio.ensureAudioCtx();
    pausedRef.current = false;
    setPaused(false);

    const bpm = song.bpm * tempoMult;
    const beatDur = 60 / bpm;
    const travelBeats = difficulty === 'easy' ? 4.0 : difficulty === 'hard' ? 3.0 : 3.5;
    const chart = buildChart(song, difficulty);
    const leadBeats = 4;

    const notes: ActiveNote[] = chart.map((n, idx) => ({
      id: idx,
      deg: n.deg,
      beat: n.beat + leadBeats,
      dur: n.dur,
      chordId: n.chordId,
      targetSec: (n.beat + leadBeats) * beatDur,
      durSec: n.dur * beatDur,
      status: 'pending',
    }));

    const endSec = Math.max(...notes.map((n) => n.targetSec + n.durSec)) + 1.6;

    engineRef.current = {
      running: true,
      finished: false,
      notes,
      bpm,
      beatDur,
      travelBeats,
      startPerf: performance.now(),
      elapsedSec: 0,
      endSec,
      lastBeatInt: -1,
      score: 0,
      groupCombo: 0,
      maxGroupCombo: 0,
      hype: 0,
      feverLevel: 0,
      lastFireworkSec: 0,
      lanes: Array.from({ length: 8 }, (_, i) => ({
        deg: i + 1,
        streak: 0,
        maxStreak: 0,
        perf: 0,
        great: 0,
        good: 0,
        miss: 0,
        points: 0,
        pulse: 0,
        micGlow: 0,
        firePhase: Math.random() * 10,
      })),
      particles: [],
      popups: [],
      shockwaves: [],
      lasers: [],
      floatingNotes: [],
      tappedDegs: new Map(),
      prevDetected: new Set(),
    };

    const canvas = canvasRef.current;
    const c = canvas?.getContext('2d');

    const resize = () => {
      if (!canvas || !c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = window.innerWidth;
      const ch = window.innerHeight;
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const minDim = Math.min(cw, ch);
      const rRing = Math.floor(minDim * 0.39);
      const rHub = Math.floor(minDim * 0.115);
      geomRef.current = { cw, ch, cx: cw / 2, cy: ch / 2, rHub, rRing };
    };

    resize();
    window.addEventListener('resize', resize);

    let lastFrame = performance.now();
    let rafId = 0;

    const registerMiss = (note: ActiveNote) => {
      const g = engineRef.current;
      if (!g || cpuMaskRef.current[note.deg - 1]) return;
      note.status = 'missed';
      const lane = g.lanes[note.deg - 1];
      const wasOnFire = lane.streak >= 5;
      lane.miss++;
      lane.streak = 0;
      g.groupCombo = 0;
      g.hype = Math.max(0, g.hype - 22);
      g.feverLevel = g.hype >= 85 ? 1 : 0;

      g.popups.push({
        deg: note.deg,
        text: 'MISS',
        color: '#ff4f76',
        born: g.elapsedSec,
        life: 0.65,
        scale: 0.95,
      });

      if (wasOnFire) {
        const { cx, cy, rRing } = geomRef.current;
        const ang = laneAngle(note.deg);
        const rx = cx + rRing * Math.cos(ang);
        const ry = cy + rRing * Math.sin(ang);
        for (let k = 0; k < 16; k++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 20 + Math.random() * 65;
          g.particles.push({
            x: rx,
            y: ry,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            r: 6 + Math.random() * 9,
            color: '#8a94ad',
            life: 0.6 + Math.random() * 0.4,
            maxLife: 1.0,
            additive: false,
            type: 'smoke',
          });
        }
      }
    };

    const drawFrame = () => {
      const g = engineRef.current;
      if (!g || !c) return;
      const { cw, ch, cx, cy, rHub, rRing } = geomRef.current;
      const mask = cpuMaskRef.current;
      c.clearRect(0, 0, cw, ch);

      // Background radial spotlight
      const bgGrad = c.createRadialGradient(cx, cy, rHub * 0.3, cx, cy, Math.max(cw, ch) * 0.65);
      if (g.feverLevel === 2) {
        bgGrad.addColorStop(0, '#2a124a');
        bgGrad.addColorStop(0.55, '#0e1129');
        bgGrad.addColorStop(1, '#05060d');
      } else if (g.feverLevel === 1) {
        bgGrad.addColorStop(0, '#18244a');
        bgGrad.addColorStop(0.55, '#0b0e1e');
        bgGrad.addColorStop(1, '#05060d');
      } else {
        bgGrad.addColorStop(0, '#131932');
        bgGrad.addColorStop(0.6, '#090b17');
        bgGrad.addColorStop(1, '#04050a');
      }
      c.fillStyle = bgGrad;
      c.fillRect(0, 0, cw, ch);

      // Rainbow Disco Spotlights & Dancing Equalizer Bars during Group Fever / Legendary Symphony
      if (g.feverLevel >= 1) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        const beams = g.feverLevel === 2 ? 8 : 5;
        const rot = g.elapsedSec * (g.feverLevel === 2 ? 1.5 : 0.85);
        for (let b = 0; b < beams; b++) {
          const a = rot + (b * Math.PI * 2) / beams;
          c.beginPath();
          c.moveTo(cx, cy);
          c.arc(cx, cy, rRing * 1.45, a - 0.16, a + 0.16);
          c.closePath();
          c.fillStyle = `hsla(${(b * 55 + g.elapsedSec * 90) % 360}, 95%, 58%, ${
            g.feverLevel === 2 ? 0.12 : 0.075
          })`;
          c.fill();
        }
        const bars = 48;
        for (let i = 0; i < bars; i++) {
          const a = (i / bars) * Math.PI * 2 + g.elapsedSec * 0.4;
          const h =
            8 + Math.abs(Math.sin(g.elapsedSec * 9 + i * 0.7)) * (g.feverLevel === 2 ? 26 : 16);
          const r0 = rRing + 24;
          c.strokeStyle = `hsla(${(i * 9 + g.elapsedSec * 120) % 360}, 95%, 65%, 0.65)`;
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
          c.lineTo(cx + Math.cos(a) * (r0 + h), cy + Math.sin(a) * (r0 + h));
          c.stroke();
        }
        c.restore();
      }

      // Outer target guide circle
      c.beginPath();
      c.arc(cx, cy, rRing, 0, Math.PI * 2);
      c.strokeStyle = 'rgba(255,255,255,0.12)';
      c.lineWidth = 2;
      c.stroke();

      // 8 radial lanes radiating from hub outward + streak auras + plasma lightning
      for (let i = 0; i < 8; i++) {
        const n = SCALE[i];
        const lane = g.lanes[i];
        const isCpu = Boolean(mask[i]);
        const ang = laneAngle(n.deg);
        const x0 = cx + rHub * Math.cos(ang);
        const y0 = cy + rHub * Math.sin(ang);
        const x1 = cx + rRing * Math.cos(ang);
        const y1 = cy + rRing * Math.sin(ang);

        // Subtle outer guide ray extending past the ring toward the player's edge
        const edgeDist = Math.hypot(cw, ch) * 0.65;
        c.save();
        if (isCpu) c.setLineDash([4, 6]);
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(cx + edgeDist * Math.cos(ang), cy + edgeDist * Math.sin(ang));
        c.strokeStyle = isCpu ? '#94a3b8' : n.color;
        c.globalAlpha = isCpu ? 0.06 : lane.streak >= 5 ? 0.24 : 0.1;
        c.lineWidth = 1.25;
        c.stroke();
        c.restore();

        // Blazing lane aura for 5+ Fire / 8+ Blue Inferno (human lanes only)
        if (!isCpu && lane.streak >= 5) {
          c.save();
          c.globalCompositeOperation = 'lighter';
          const isInf = lane.streak >= 8;
          c.strokeStyle = isInf ? 'rgba(0,240,255,0.38)' : 'rgba(255,120,20,0.36)';
          c.lineWidth = (isInf ? 24 : 18) + Math.sin(lane.firePhase) * 4;
          c.lineCap = 'round';
          c.beginPath();
          c.moveTo(x0, y0);
          c.lineTo(x1, y1);
          c.stroke();

          if (isInf) {
            c.strokeStyle = '#ffffff';
            c.lineWidth = 2;
            c.beginPath();
            c.moveTo(x0, y0);
            for (let s = 1; s < 6; s++) {
              const t = s / 6;
              const perp = ang + Math.PI / 2;
              const off = (Math.random() - 0.5) * 14;
              c.lineTo(
                x0 + (x1 - x0) * t + Math.cos(perp) * off,
                y0 + (y1 - y0) * t + Math.sin(perp) * off
              );
            }
            c.lineTo(x1, y1);
            c.stroke();
          }
          c.restore();
        }

        // Base radial lane spoke
        c.save();
        if (isCpu) {
          c.setLineDash([5, 5]);
          c.strokeStyle = lane.pulse > 0.1 ? 'rgba(148,163,184,0.65)' : 'rgba(148,163,184,0.22)';
          c.lineWidth = 1.6;
        } else {
          c.strokeStyle = lane.streak >= 2 ? n.color : 'rgba(255,255,255,0.20)';
          c.globalAlpha = lane.streak >= 2 ? 0.55 + lane.pulse * 0.4 : 1;
          c.lineWidth = lane.streak >= 2 ? 3.5 : 1.8;
        }
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
        c.stroke();
        c.restore();
      }

      // PERFECT radial lasers
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (const lz of g.lasers) {
        const ang = laneAngle(lz.deg);
        c.strokeStyle = lz.color;
        c.globalAlpha = lz.alpha * 0.9;
        c.lineWidth = 10 * lz.alpha;
        c.beginPath();
        c.moveTo(cx + rHub * Math.cos(ang), cy + rHub * Math.sin(ang));
        c.lineTo(cx + (rRing + 18) * Math.cos(ang), cy + (rRing + 18) * Math.sin(ang));
        c.stroke();
      }
      c.restore();

      // Hard-mode golden chord arcs connecting simultaneous visible notes
      const visibleByChord = new Map<number, { n: ActiveNote; r: number }[]>();
      const travelSec = g.travelBeats * g.beatDur;
      for (const n of g.notes) {
        if (n.status !== 'pending') continue;
        const dtToHit = n.targetSec - g.elapsedSec;
        if (dtToHit <= travelSec && dtToHit >= -0.38) {
          const prog = 1 - dtToHit / travelSec;
          const r = rHub + prog * (rRing - rHub);
          if (n.chordId !== null) {
            const list = visibleByChord.get(n.chordId) ?? [];
            list.push({ n, r });
            visibleByChord.set(n.chordId, list);
          }
        }
      }
      for (const grp of visibleByChord.values()) {
        if (grp.length >= 2) {
          const a1 = laneAngle(grp[0].n.deg);
          const a2 = laneAngle(grp[1].n.deg);
          const r = grp[0].r;
          if (r > rHub) {
            c.save();
            c.strokeStyle = '#ffd026';
            c.shadowColor = '#ffd026';
            c.shadowBlur = 12;
            c.lineWidth = 3.5;
            c.beginPath();
            c.moveTo(cx + r * Math.cos(a1), cy + r * Math.sin(a1));
            c.lineTo(cx + r * Math.cos(a2), cy + r * Math.sin(a2));
            c.stroke();
            c.restore();
          }
        }
      }

      // Flying notes + hold-note tails
      for (const n of g.notes) {
        if (n.status !== 'pending') continue;
        const dtToHit = n.targetSec - g.elapsedSec;
        const dtTail = n.targetSec + n.durSec - g.elapsedSec;
        if (dtToHit > travelSec || dtTail < -0.35) continue;

        const isCpu = Boolean(mask[n.deg - 1]);
        const col = SCALE[n.deg - 1].color;
        const ang = laneAngle(n.deg);
        const progHead = 1 - dtToHit / travelSec;
        const progTail = 1 - dtTail / travelSec;
        const rHead = rHub + progHead * (rRing - rHub);
        const rTail = Math.max(rHub, rHub + progTail * (rRing - rHub));

        if (n.dur >= 0.75 && rHead > rTail + 6) {
          c.beginPath();
          c.moveTo(cx + rTail * Math.cos(ang), cy + rTail * Math.sin(ang));
          c.lineTo(
            cx + Math.min(rRing + 10, rHead) * Math.cos(ang),
            cy + Math.min(rRing + 10, rHead) * Math.sin(ang)
          );
          c.strokeStyle = col;
          c.globalAlpha = isCpu ? 0.28 : 0.45;
          c.lineWidth = isCpu ? 8 : 10;
          c.lineCap = 'round';
          c.stroke();
          c.globalAlpha = 1;
        }

        if (rHead >= rHub - 4) {
          const nx = cx + rHead * Math.cos(ang);
          const ny = cy + rHead * Math.sin(ang);
          const noteR = (isCpu ? 6.5 : 8) + Math.max(0, progHead) * (isCpu ? 7.5 : 9);
          c.save();
          c.globalAlpha = isCpu ? 0.78 : 1;
          c.shadowColor = isCpu ? '#94a3b8' : n.chordId ? '#ffd026' : col;
          c.shadowBlur = isCpu ? 8 : 14;
          c.fillStyle = col;
          c.beginPath();
          c.arc(nx, ny, noteR, 0, Math.PI * 2);
          c.fill();
          c.strokeStyle = isCpu ? '#cbd5e1' : n.chordId ? '#ffd026' : '#ffffff';
          c.lineWidth = isCpu ? 1.8 : n.chordId ? 3 : 2;
          c.stroke();
          c.restore();
        }
      }

      // 8 outer receptor rings + outward-rotated labels + streak pills + live white mic halos
      for (let i = 0; i < 8; i++) {
        const n = SCALE[i];
        const lane = g.lanes[i];
        const isCpu = Boolean(mask[i]);
        const ang = laneAngle(n.deg);
        const rx = cx + rRing * Math.cos(ang);
        const ry = cy + rRing * Math.sin(ang);
        const baseR = 20 + lane.pulse * (isCpu ? 4 : 6);

        if (isCpu) {
          // Dashed CPU outer collar
          c.save();
          c.setLineDash([4, 4]);
          c.strokeStyle = lane.pulse > 0.15 ? 'rgba(203,213,225,0.85)' : 'rgba(148,163,184,0.42)';
          c.lineWidth = 1.8;
          c.beginPath();
          c.arc(rx, ry, baseR + 5, 0, Math.PI * 2);
          c.stroke();
          c.restore();

          // Muted metallic receptor circle
          c.save();
          c.fillStyle = lane.pulse > 0.15 ? n.color : '#161e34';
          c.globalAlpha = lane.pulse > 0.15 ? 0.8 : 0.92;
          c.strokeStyle = lane.pulse > 0.15 ? '#e2e8f0' : '#64748b';
          c.lineWidth = 2.2;
          c.beginPath();
          c.arc(rx, ry, baseR, 0, Math.PI * 2);
          c.fill();
          c.stroke();
          c.restore();

          // Outward-rotated label + 🤖 CPU tag
          c.save();
          c.translate(rx, ry);
          c.rotate(ang - Math.PI / 2);
          c.fillStyle = lane.pulse > 0.15 ? '#ffffff' : '#cbd5e1';
          c.font = '900 12.5px Outfit, sans-serif';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(n.label, 0, 0);

          c.fillStyle = '#94a3b8';
          c.font = '800 9.5px Outfit, sans-serif';
          c.fillText('🤖 CPU', 0, -baseR - 13);
          c.restore();
          continue;
        }

        // Human lane: rotating dashed halo for 2+ streak
        if (lane.streak >= 2) {
          c.save();
          c.translate(rx, ry);
          c.rotate(g.elapsedSec * (lane.streak >= 8 ? 5 : 2.6));
          c.setLineDash([6, 5]);
          c.strokeStyle =
            lane.streak >= 8 ? '#00f5ff' : lane.streak >= 5 ? '#ff9d00' : n.color;
          c.lineWidth = 2.6;
          c.beginPath();
          c.arc(0, 0, baseR + 7, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }

        // Twin orbiting plasma orbs for 8+ Blue Inferno
        if (lane.streak >= 8) {
          for (let orb = 0; orb < 2; orb++) {
            const oa = g.elapsedSec * 6.5 + orb * Math.PI;
            const ox = rx + Math.cos(oa) * (baseR + 11);
            const oy = ry + Math.sin(oa) * (baseR + 11);
            c.fillStyle = orb === 0 ? '#00f5ff' : '#ff4fd8';
            c.beginPath();
            c.arc(ox, oy, 4, 0, Math.PI * 2);
            c.fill();
          }
        }

        // Live white mic halo
        if (lane.micGlow > 0.05) {
          c.save();
          c.strokeStyle = `rgba(255,255,255,${lane.micGlow * 0.95})`;
          c.lineWidth = 5;
          c.shadowColor = '#ffffff';
          c.shadowBlur = 16;
          c.beginPath();
          c.arc(rx, ry, baseR + 4, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }

        // Human receptor circle
        c.fillStyle = lane.pulse > 0.15 ? n.color : n.dark;
        c.strokeStyle = n.color;
        c.lineWidth = 3;
        c.beginPath();
        c.arc(rx, ry, baseR, 0, Math.PI * 2);
        c.fill();
        c.stroke();

        // Outward-rotated label & streak pill
        c.save();
        c.translate(rx, ry);
        c.rotate(ang - Math.PI / 2);
        c.fillStyle = '#ffffff';
        c.font = '900 13px Outfit, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(n.label, 0, 0);

        if (lane.streak >= 2) {
          const badgeText =
            lane.streak >= 8
              ? `⚡ ${lane.streak}× INFERNO!`
              : lane.streak >= 5
                ? `🔥 ${lane.streak}× FIRE!`
                : `${lane.streak}×`;
          const bCol =
            lane.streak >= 8 ? '#00f5ff' : lane.streak >= 5 ? '#ff9d00' : '#ffe88f';
          c.fillStyle = bCol;
          c.font = '900 11px Outfit, sans-serif';
          c.fillText(badgeText, 0, -baseR - 14);
        }
        c.restore();
      }

      // Shockwaves
      for (const s of g.shockwaves) {
        c.save();
        c.strokeStyle = s.color;
        c.globalAlpha = Math.max(0, s.alpha);
        c.lineWidth = s.lw;
        c.beginPath();
        c.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }

      // Particles (additive fire/sparks + smoke)
      for (const p of g.particles) {
        c.save();
        if (p.additive) c.globalCompositeOperation = 'lighter';
        const a = Math.max(0, p.life / p.maxLife);
        c.globalAlpha = p.type === 'smoke' ? a * 0.5 : a;
        c.fillStyle = p.color;
        c.beginPath();
        c.arc(p.x, p.y, p.type === 'fire' ? p.r * a : p.r, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }

      // Floating musical confetti
      for (const f of g.floatingNotes) {
        c.save();
        c.globalAlpha = Math.max(0, f.life);
        c.fillStyle = f.color;
        c.font = '900 18px sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(f.sym, f.x, f.y);
        c.restore();
      }

      // Outward-rotated judgment popups
      for (const pop of g.popups) {
        const t = (g.elapsedSec - pop.born) / pop.life;
        const ang = laneAngle(pop.deg);
        const dist = rRing - 34 - t * 22;
        c.save();
        c.translate(cx + dist * Math.cos(ang), cy + dist * Math.sin(ang));
        c.rotate(ang - Math.PI / 2);
        c.globalAlpha = Math.max(0, 1 - t * t);
        c.fillStyle = pop.color;
        c.font = `900 ${Math.round(14 * pop.scale)}px Outfit, sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.shadowColor = '#000';
        c.shadowBlur = 6;
        c.fillText(pop.text, 0, 0);
        c.restore();
      }

      // Center Hub + Group Hype ring + Countdown / Live Score
      c.save();
      c.fillStyle = '#0e1326';
      c.beginPath();
      c.arc(cx, cy, rHub, 0, Math.PI * 2);
      c.fill();

      c.strokeStyle = 'rgba(255,255,255,0.12)';
      c.lineWidth = 5;
      c.beginPath();
      c.arc(cx, cy, rHub, 0, Math.PI * 2);
      c.stroke();

      if (g.hype > 0) {
        c.strokeStyle =
          g.feverLevel === 2 ? '#ff4fd8' : g.feverLevel === 1 ? '#00f0ff' : '#ffd026';
        c.lineWidth = 5;
        c.beginPath();
        c.arc(cx, cy, rHub, -Math.PI / 2, -Math.PI / 2 + (g.hype / 100) * Math.PI * 2);
        c.stroke();
      }

      const beatNow = g.elapsedSec / g.beatDur;
      c.textAlign = 'center';
      c.textBaseline = 'middle';

      if (beatNow < 4) {
        const countNum = 4 - Math.floor(beatNow);
        c.fillStyle = '#ffd026';
        c.font = `900 ${Math.round(rHub * 0.85)}px Outfit, sans-serif`;
        c.fillText(String(countNum), cx, cy - 2);
        c.fillStyle = '#98a3c7';
        c.font = '800 9px Outfit, sans-serif';
        c.fillText('GET READY', cx, cy + rHub * 0.56);
      } else {
        c.fillStyle = '#ffffff';
        c.font = `900 ${Math.round(rHub * 0.36)}px Outfit, sans-serif`;
        c.fillText(g.score.toLocaleString(), cx, cy - 7);
        if (g.feverLevel === 2) {
          c.fillStyle = '#ff6be6';
          c.font = '900 9.5px Outfit, sans-serif';
          c.fillText('🚀 SYMPHONY!', cx, cy + 10);
        } else if (g.feverLevel === 1) {
          c.fillStyle = '#00f0ff';
          c.font = '900 9.5px Outfit, sans-serif';
          c.fillText('🌈 TEAM FEVER', cx, cy + 10);
        } else {
          c.fillStyle = '#ffd026';
          c.font = '800 10px Outfit, sans-serif';
          c.fillText(`${g.groupCombo}× COMBO`, cx, cy + 10);
        }
        c.fillStyle = 'rgba(255,255,255,0.42)';
        c.font = '700 8px Outfit, sans-serif';
        c.fillText('TAP TO PAUSE', cx, cy + rHub * 0.62);
      }
      c.restore();
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastFrame) / 1000);
      lastFrame = now;
      const g = engineRef.current;

      if (g && g.running && !pausedRef.current) {
        g.elapsedSec = (now - g.startPerf) / 1000;
        const mask = cpuMaskRef.current;

        // Beat metronome & 4-beat countdown woodblock clicks
        const beatInt = Math.floor(g.elapsedSec / g.beatDur);
        if (beatInt > g.lastBeatInt && beatInt >= 0) {
          g.lastBeatInt = beatInt;
          if (beatInt < 4) {
            whistleAudio.playWoodblock(beatInt === 0);
          } else if (metronomeOn) {
            whistleAudio.playWoodblock(beatInt % 4 === 0);
          }
        }

        const detected = liveFrameRef.current.detectedDegs;
        const { cx, cy, rRing, rHub } = geomRef.current;

        // Automatic CPU whistler: plays open seats with exact perfect timing (ungraded!)
        for (const n of g.notes) {
          if (n.status !== 'pending') continue;
          if (mask[n.deg - 1] && g.elapsedSec >= n.targetSec) {
            n.status = 'hit';
            const lane = g.lanes[n.deg - 1];
            lane.pulse = 1.0;
            const toneDur = Math.min(0.75, Math.max(0.16, n.durSec * 0.92));
            whistleAudio.playCpuWhistleTone(freqsRef.current[n.deg - 1], toneDur);

            const ang = laneAngle(n.deg);
            const rx = cx + rRing * Math.cos(ang);
            const ry = cy + rRing * Math.sin(ang);
            g.shockwaves.push({
              x: rx,
              y: ry,
              r: 14,
              maxR: 46,
              color: '#94a3b8',
              alpha: 0.72,
              lw: 2,
            });
          }
        }

        // Live mic detection + fire/plasma particle emitters per human lane
        for (let d = 1; d <= 8; d++) {
          const lane = g.lanes[d - 1];
          const isCpu = Boolean(mask[d - 1]);

          if (isCpu) {
            lane.micGlow = 0;
            lane.pulse = Math.max(0, lane.pulse - dt * 4.5);
            continue;
          }

          const activeMic = detected.has(d);
          const activeTap = (g.tappedDegs.get(d) ?? 0) > now;
          if (activeMic || activeTap) {
            lane.micGlow = Math.min(1, lane.micGlow + dt * 10);
          } else {
            lane.micGlow = Math.max(0, lane.micGlow - dt * 6);
          }

          if (activeMic) {
            const isFresh = !g.prevDetected.has(d);
            if (isFresh) {
              triggerNoteAttempt(d, false);
            } else {
              for (const n of g.notes) {
                if (
                  n.status === 'pending' &&
                  n.deg === d &&
                  Math.abs(n.targetSec - g.elapsedSec) <= 0.11
                ) {
                  triggerNoteAttempt(d, false);
                  break;
                }
              }
            }
          }

          lane.pulse = Math.max(0, lane.pulse - dt * 4.5);
          lane.firePhase += dt * 7;

          if (lane.streak >= 5) {
            const isInferno = lane.streak >= 8;
            const ang = laneAngle(d);
            const rx = cx + rRing * Math.cos(ang);
            const ry = cy + rRing * Math.sin(ang);
            const spawnCount = isInferno ? 3 : 2;
            for (let s = 0; s < spawnCount; s++) {
              const jitter = (Math.random() - 0.5) * 26;
              const px = rx + Math.cos(ang + Math.PI / 2) * jitter;
              const py = ry + Math.sin(ang + Math.PI / 2) * jitter;
              const outSpd = 45 + Math.random() * 80;
              const fireColors = isInferno
                ? ['#00f5ff', '#7b61ff', '#ff3bd4', '#ffffff']
                : ['#ffae00', '#ff5900', '#ffe64d', '#ff2a00'];
              g.particles.push({
                x: px,
                y: py,
                vx: Math.cos(ang) * outSpd + (Math.random() - 0.5) * 35,
                vy: Math.sin(ang) * outSpd + (Math.random() - 0.5) * 35,
                r: (isInferno ? 5 : 4.5) + Math.random() * 5,
                color: fireColors[Math.floor(Math.random() * fireColors.length)],
                life: 0.32 + Math.random() * 0.25,
                maxLife: 0.57,
                additive: true,
                type: 'fire',
              });
            }
          }
        }
        g.prevDetected = new Set(detected);

        // Missed notes (human lanes only)
        const missCut = difficulty === 'easy' ? 0.43 : 0.37;
        for (const n of g.notes) {
          if (n.status === 'pending' && !mask[n.deg - 1] && g.elapsedSec - n.targetSec > missCut) {
            registerMiss(n);
          }
        }

        // Musical confetti & rim fireworks during Group Fever / Legendary Symphony
        if (g.feverLevel >= 1 && Math.random() < (g.feverLevel === 2 ? 0.35 : 0.18)) {
          const syms = ['♪', '♫', '★', '✨'];
          const a = Math.random() * Math.PI * 2;
          const dist = rHub + Math.random() * (rRing - rHub);
          g.floatingNotes.push({
            x: cx + Math.cos(a) * dist,
            y: cy + Math.sin(a) * dist,
            vx: Math.cos(a) * (35 + Math.random() * 45),
            vy: Math.sin(a) * (35 + Math.random() * 45),
            sym: syms[Math.floor(Math.random() * syms.length)],
            color: `hsl(${Math.floor(Math.random() * 360)}, 95%, 68%)`,
            life: 1.0,
            maxLife: 1.0,
          });
        }
        if (g.feverLevel >= 2 && g.elapsedSec - g.lastFireworkSec >= 1.35) {
          g.lastFireworkSec = g.elapsedSec;
          const a = Math.random() * Math.PI * 2;
          spawnFireworkBurst(
            cx + Math.cos(a) * (rRing * 1.08),
            cy + Math.sin(a) * (rRing * 1.08),
            24
          );
          whistleAudio.playSubBoom();
        }

        // Step effects pools
        for (let i = g.particles.length - 1; i >= 0; i--) {
          const p = g.particles[i];
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.96;
          p.vy *= 0.96;
          p.life -= dt;
          if (p.life <= 0) g.particles.splice(i, 1);
        }
        for (let i = g.shockwaves.length - 1; i >= 0; i--) {
          const s = g.shockwaves[i];
          s.r += (s.maxR - s.r) * Math.min(1, dt * 11);
          s.alpha -= dt * 2.4;
          if (s.alpha <= 0) g.shockwaves.splice(i, 1);
        }
        for (let i = g.lasers.length - 1; i >= 0; i--) {
          g.lasers[i].alpha -= dt * 3.8;
          if (g.lasers[i].alpha <= 0) g.lasers.splice(i, 1);
        }
        for (let i = g.floatingNotes.length - 1; i >= 0; i--) {
          const f = g.floatingNotes[i];
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          f.life -= dt * 0.85;
          if (f.life <= 0) g.floatingNotes.splice(i, 1);
        }
        for (let i = g.popups.length - 1; i >= 0; i--) {
          if (g.elapsedSec - g.popups[i].born > g.popups[i].life) {
            g.popups.splice(i, 1);
          }
        }

        // Song finished — grade HUMAN whistles ONLY, excluding CPU whistles completely
        if (g.elapsedSec >= g.endSec && !g.finished) {
          g.finished = true;
          g.running = false;
          let tPerf = 0;
          let tGreat = 0;
          let tGood = 0;
          let tMiss = 0;

          const humanLanes = g.lanes.filter((l) => !mask[l.deg - 1]);
          const cpuDegs = g.lanes.filter((l) => mask[l.deg - 1]).map((l) => l.deg);

          const perWhistle: WhistleResult[] = humanLanes.map((l) => {
            tPerf += l.perf;
            tGreat += l.great;
            tGood += l.good;
            tMiss += l.miss;
            const tot = l.perf + l.great + l.good + l.miss;
            const acc =
              tot > 0
                ? Math.round(((l.perf + l.great * 0.8 + l.good * 0.5) / tot) * 100)
                : 0;
            return {
              deg: l.deg,
              perf: l.perf,
              great: l.great,
              good: l.good,
              miss: l.miss,
              points: l.points,
              maxStreak: l.maxStreak,
              acc,
              total: tot,
              grade: tot > 0 ? computeGrade(acc) : '-',
            };
          });

          const grandTot = tPerf + tGreat + tGood + tMiss;
          const grandAcc =
            grandTot > 0
              ? Math.round(((tPerf + tGreat * 0.8 + tGood * 0.5) / grandTot) * 100)
              : 0;

          onFinishRef.current({
            song,
            difficulty,
            tempoMult,
            score: g.score,
            acc: grandAcc,
            grade: grandTot > 0 ? computeGrade(grandAcc) : '-',
            maxCombo: g.maxGroupCombo,
            tPerf,
            tGreat,
            tGood,
            tMiss,
            perWhistle,
            cpuDegs,
          });
          return;
        }
      }

      drawFrame();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [song, difficulty, tempoMult, metronomeOn, cpuMaskKey, restartNonce, liveFrameRef]);

  const handlePause = () => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    pausePerfRef.current = performance.now();
    setPaused(true);
  };

  const handleResume = () => {
    const g = engineRef.current;
    if (!g || !pausedRef.current) return;
    g.startPerf += performance.now() - pausePerfRef.current;
    pausedRef.current = false;
    setPaused(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = engineRef.current;
    if (!g || !g.running || pausedRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { cx, cy, rHub } = geomRef.current;
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);

    if (dist <= rHub * 1.15) {
      handlePause();
      return;
    }
    if (dist >= rHub * 1.25) {
      let ang = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      if (ang < 0) ang += 360;
      const deg = (Math.floor((ang + 22.5) / 45) % 8) + 1;
      if (cpuMaskRef.current[deg - 1]) return;
      g.tappedDegs.set(deg, performance.now() + 180);
      triggerNoteAttempt(deg, true);
    }
  };

  // Keyboard number keys 1–8 for effortless desktop testing + Escape/Space to pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Space') {
        e.preventDefault();
        if (pausedRef.current) handleResume();
        else handlePause();
        return;
      }
      if (!pausedRef.current && e.key >= '1' && e.key <= '8') {
        const deg = Number(e.key);
        if (cpuMaskRef.current[deg - 1]) return;
        engineRef.current?.tappedDegs.set(deg, performance.now() + 180);
        triggerNoteAttempt(deg, true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [difficulty]);

  const pauseLabel =
    mysteryMode && !mysteryRevealed
      ? `🕵️ Mystery Song · ${difficulty.toUpperCase()}`
      : `${song.title} · ${difficulty.toUpperCase()}`;

  return (
    <div className="fixed inset-0 z-40 bg-[#060710] touch-none select-none overflow-hidden">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        className="block w-full h-full touch-none"
        aria-label="Toot Toot Revolution radial gameplay arena"
      />

      {paused && (
        <div className="fixed inset-0 z-50 bg-[#060812]/84 backdrop-blur-md flex items-center justify-center p-5">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Game Paused"
            className="w-full max-w-[320px] bg-[#121629] border border-white/12 rounded-2xl p-5 text-center space-y-2.5 shadow-2xl"
          >
            <h2 className="font-display text-2xl font-black text-white">⏸️ Paused</h2>
            <p className="text-xs text-[#98a3c7]">{pauseLabel}</p>
            <button
              type="button"
              onClick={handleResume}
              className="w-full min-h-[48px] rounded-xl font-display font-black text-base text-white bg-gradient-to-r from-[#ff3b8d] via-[#ff7a2f] to-[#00d4ff] shadow-lg active:scale-[0.98] transition-transform cursor-pointer mt-2"
            >
              ▶ Resume
            </button>
            <button
              type="button"
              onClick={() => setRestartNonce((n) => n + 1)}
              className="w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.06] hover:bg-white/[0.12] text-sm font-bold text-white cursor-pointer"
            >
              ↺ Restart Song
            </button>
            <button
              type="button"
              onClick={onQuitToSetup}
              className="w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.06] hover:bg-white/[0.12] text-sm font-bold text-slate-200 cursor-pointer"
            >
              ← Back to Setup
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
