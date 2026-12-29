import type { MicAnalysisFrame } from '../types';

interface ActiveCpuTone {
  hz: number;
  untilPerf: number;
}

/**
 * Web Audio synthesis + real-time parabolic multi-peak FFT whistle pitch detector.
 * Keeps metronome clicks (< 210 Hz) and celebration booms (< 180 Hz) strictly
 * outside the 220–4400 Hz whistle detection band, and filters out narrow speaker
 * bleed from active CPU whistler tones without blocking simultaneous human whistles.
 */
class WhistleAudioEngine {
  private audioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private fftBuf: Float32Array<ArrayBuffer> | null = null;
  private timeBuf: Float32Array<ArrayBuffer> | null = null;
  private micMuteUntil = 0;
  private activeCpuTones: ActiveCpuTone[] = [];
  private refOsc: OscillatorNode | null = null;
  private refGain: GainNode | null = null;

  public ensureAudioCtx(): AudioContext {
    if (!this.audioCtx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AC();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  public isMicActive(): boolean {
    return Boolean(this.micStream && this.analyser);
  }

  public muteMicFor(ms: number): void {
    this.micMuteUntil = Math.max(this.micMuteUntil, performance.now() + ms);
  }

  public playWhistleTone(freq: number, duration = 0.36, gainLevel = 0.22): void {
    const ctx = this.ensureAudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();
    const g2 = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);
    g2.gain.value = 0.08;

    osc2.connect(g2);
    g2.connect(g);
    osc.connect(g);
    g.connect(ctx.destination);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gainLevel, now + 0.025);
    g.gain.exponentialRampToValueAtTime(gainLevel * 0.85, now + Math.max(0.05, duration - 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + duration + 0.02);
    osc2.stop(now + duration + 0.02);
  }

  /**
   * Plays a crisp 500ms pure-sine reference sample (matching Tootunes's Tuning.tone)
   * with smooth fade-in/out and mutes mic echo during playback + 150ms tail guard.
   */
  public playReferenceSample(freq: number, duration = 0.5): void {
    this.stopReferenceSample();
    const ctx = this.ensureAudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const fade = Math.min(0.02, duration * 0.15);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.24, now + fade);
    g.gain.setValueAtTime(0.24, Math.max(now + fade, now + duration - fade));
    g.gain.linearRampToValueAtTime(0.0001, now + duration);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);

    this.refOsc = osc;
    this.refGain = g;
    this.muteMicFor(Math.round(duration * 1000) + 150);
    osc.onended = () => {
      if (this.refOsc === osc) {
        this.refOsc = null;
        this.refGain = null;
      }
    };
  }

  public stopReferenceSample(): void {
    if (this.refOsc) {
      try {
        if (this.refGain && this.audioCtx) {
          this.refGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
          this.refGain.gain.setValueAtTime(0.0001, this.audioCtx.currentTime);
        }
        this.refOsc.stop();
      } catch {
        // Ignore already-stopped oscillator
      }
      this.refOsc = null;
      this.refGain = null;
    }
  }

  /**
   * Plays an automatic computer whistler note and registers its frequency window
   * so speaker-to-mic bleed at that exact pitch does not false-trigger human lanes.
   */
  public playCpuWhistleTone(freq: number, duration = 0.32): void {
    const clampedDur = Math.max(0.14, Math.min(0.85, duration));
    this.playWhistleTone(freq, clampedDur, 0.16);
    const untilPerf = performance.now() + clampedDur * 1000 + 90;
    this.activeCpuTones.push({ hz: freq, untilPerf });
    // Prune expired entries
    const nowPerf = performance.now();
    this.activeCpuTones = this.activeCpuTones.filter((t) => t.untilPerf > nowPerf);
  }

  /** Low-frequency (< 210 Hz) short woodblock click so it never false-triggers whistle FFT */
  public playWoodblock(accent = false): void {
    const ctx = this.ensureAudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = 'triangle';
    const f = accent ? 205 : 165;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.55, now + 0.045);

    g.gain.setValueAtTime(accent ? 0.28 : 0.17, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** Sub-180 Hz bass celebration boom for Group Fever & Legendary Symphony */
  public playSubBoom(): void {
    const ctx = this.ensureAudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.35);

    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playCalibrationChime(): void {
    this.ensureAudioCtx();
    this.muteMicFor(450);
    [523.25, 659.25, 783.99].forEach((f, idx) => {
      window.setTimeout(() => this.playWhistleTone(f, 0.14, 0.14), idx * 55);
    });
  }

  public async enableMic(): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const error = window.isSecureContext
        ? 'Your browser does not expose microphone APIs here. Multi-touch tap-to-play on the outer rings still works!'
        : 'Microphone requires HTTPS. Open this app over HTTPS (or localhost) for live whistle grading. Multi-touch tap-to-play works right now!';
      return { ok: false, error };
    }

    try {
      const ctx = this.ensureAudioCtx();
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch {
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      const src = ctx.createMediaStreamSource(this.micStream);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 8192;
      this.analyser.smoothingTimeConstant = 0.22;
      src.connect(this.analyser);

      this.fftBuf = new Float32Array(this.analyser.frequencyBinCount);
      this.timeBuf = new Float32Array(this.analyser.fftSize);
      return { ok: true };
    } catch (err) {
      const name = err instanceof Error && err.name ? err.name : 'Error';
      let error = `Microphone blocked (${name}). `;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        error +=
          'Allow microphone access in your browser settings and ensure the page is served over HTTPS. Tap-to-Play on the outer rings works anytime!';
      } else {
        error += 'Make sure a microphone is connected and try again.';
      }
      this.stopMic();
      return { ok: false, error };
    }
  }

  public stopMic(): void {
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.analyser = null;
    this.fftBuf = null;
    this.timeBuf = null;
  }

  private isCpuBleedFrequency(hz: number, nowPerf: number): boolean {
    for (const tone of this.activeCpuTones) {
      if (tone.untilPerf <= nowPerf) continue;
      const fundamentalCents = Math.abs(1200 * Math.log2(hz / tone.hz));
      const harmonic2Cents = Math.abs(1200 * Math.log2(hz / (tone.hz * 2)));
      if (fundamentalCents <= 38 || harmonic2Cents <= 38) {
        return true;
      }
    }
    return false;
  }

  /**
   * Analyzes the current microphone audio frame using 8192-point FFT,
   * local spectral prominence filtering (220–4400 Hz), parabolic peak interpolation,
   * fundamental-over-harmonic selection, and multi-peak matching for Hard-mode chords.
   */
  public analyzeFrame(
    freqs: number[],
    gateDb: number,
    tolCents: number
  ): MicAnalysisFrame {
    const detectedDegs = new Set<number>();
    const nowPerf = performance.now();

    if (
      !this.micStream ||
      !this.analyser ||
      !this.audioCtx ||
      !this.fftBuf ||
      !this.timeBuf ||
      nowPerf < this.micMuteUntil
    ) {
      return { db: -90, peakHz: 0, detectedDegs };
    }

    if (this.activeCpuTones.length > 0) {
      this.activeCpuTones = this.activeCpuTones.filter((t) => t.untilPerf > nowPerf);
    }

    this.analyser.getFloatTimeDomainData(this.timeBuf);
    let sumSq = 0;
    for (let i = 0; i < this.timeBuf.length; i++) {
      sumSq += this.timeBuf[i] * this.timeBuf[i];
    }
    const rms = Math.sqrt(sumSq / this.timeBuf.length);
    const db = Math.max(-90, Math.min(0, rms > 1e-7 ? 20 * Math.log10(rms) : -90));

    if (db < gateDb) {
      return { db, peakHz: 0, detectedDegs };
    }

    this.analyser.getFloatFrequencyData(this.fftBuf);
    const binHz = this.audioCtx.sampleRate / this.analyser.fftSize;
    const minBin = Math.max(2, Math.floor(220 / binHz));
    const maxBin = Math.min(this.fftBuf.length - 3, Math.ceil(5500 / binHz));

    const peaks: { hz: number; db: number; prom: number }[] = [];
    for (let i = minBin; i <= maxBin; i++) {
      const v = this.fftBuf[i];
      if (v > this.fftBuf[i - 1] && v >= this.fftBuf[i + 1] && v > -78) {
        let floorSum = 0;
        let floorCnt = 0;
        for (let k = -12; k <= 12; k++) {
          if (Math.abs(k) >= 5 && i + k >= 0 && i + k < this.fftBuf.length) {
            floorSum += this.fftBuf[i + k];
            floorCnt++;
          }
        }
        const prominence = v - floorSum / Math.max(1, floorCnt);
        if (prominence >= 11) {
          const a = this.fftBuf[i - 1];
          const b = v;
          const c = this.fftBuf[i + 1];
          const denom = a - 2 * b + c;
          const delta = Math.abs(denom) > 1e-6 ? (0.5 * (a - c)) / denom : 0;
          const exactHz = (i + Math.max(-0.5, Math.min(0.5, delta))) * binHz;
          if (!this.isCpuBleedFrequency(exactHz, nowPerf)) {
            peaks.push({ hz: exactHz, db: v, prom: prominence });
          }
        }
      }
    }

    if (peaks.length === 0) {
      return { db, peakHz: 0, detectedDegs };
    }

    peaks.sort((x, y) => y.db - x.db);

    let primary = peaks[0];
    for (let j = 1; j < Math.min(peaks.length, 6); j++) {
      const ratio = primary.hz / peaks[j].hz;
      if (Math.abs(ratio - 2) < 0.06 && peaks[j].db > primary.db - 14) {
        primary = peaks[j];
        break;
      }
    }

    const topPeaks = peaks.slice(0, 5);
    const maxDb = peaks[0].db;
    for (const pk of topPeaks) {
      if (pk.db < maxDb - 18) continue;
      let bestDeg = -1;
      let bestCents = Infinity;
      for (let d = 0; d < 8; d++) {
        const cents = Math.abs(1200 * Math.log2(pk.hz / freqs[d]));
        if (cents < bestCents) {
          bestCents = cents;
          bestDeg = d + 1;
        }
      }
      if (bestDeg !== -1 && bestCents <= tolCents) {
        detectedDegs.add(bestDeg);
      }
    }

    return { db, peakHz: primary.hz, detectedDegs };
  }
}

export const whistleAudio = new WhistleAudioEngine();
