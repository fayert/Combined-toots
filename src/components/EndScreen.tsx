import React, { useEffect, useMemo, useRef, useState } from 'react';
import { whistleAudio } from '../audio/whistleAudio';
import { CAT_ICONS, CAT_LABELS, SCALE, buildSessionRankingData } from '../data/songs';
import type { Difficulty, SessionStats, SongResult } from '../types';
import { RankingsView } from './RankingsView';

interface EndScreenProps {
  result: SongResult;
  session: SessionStats;
  freqs: number[];
  mysteryMode: boolean;
  mysteryRevealed: boolean;
  onRevealMystery: () => void;
  onLevelUp: (nextDiff: Difficulty) => void;
  onReplaySame: () => void;
  onNextMystery: () => void;
  onBackToSetup: () => void;
}

export const EndScreen: React.FC<EndScreenProps> = ({
  result,
  session,
  freqs,
  mysteryMode,
  mysteryRevealed,
  onRevealMystery,
  onLevelUp,
  onReplaySame,
  onNextMystery,
  onBackToSetup,
}) => {
  const [tab, setTab] = useState<'song' | 'session'>('song');
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const previewTimersRef = useRef<number[]>([]);

  const stopPreview = () => {
    previewTimersRef.current.forEach((id) => window.clearTimeout(id));
    previewTimersRef.current = [];
    setIsPlayingPreview(false);
  };

  useEffect(() => {
    return () => {
      previewTimersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const handleTogglePreview = () => {
    if (isPlayingPreview) {
      stopPreview();
      return;
    }
    const beatSec = 60 / (result.song.bpm * result.tempoMult);
    whistleAudio.ensureAudioCtx();
    setIsPlayingPreview(true);

    let maxMs = 0;
    for (const [deg, beat, dur] of result.song.notes) {
      const ms = Math.round(beat * beatSec * 1000);
      const dSec = Math.max(0.14, dur * beatSec * 0.9);
      maxMs = Math.max(maxMs, ms + dSec * 1000);
      const id = window.setTimeout(() => {
        whistleAudio.muteMicFor(dSec * 1000 + 100);
        whistleAudio.playWhistleTone(freqs[deg - 1], dSec, 0.2);
      }, ms);
      previewTimersRef.current.push(id);
    }

    const doneId = window.setTimeout(() => {
      stopPreview();
    }, maxMs + 150);
    previewTimersRef.current.push(doneId);
  };

  const sessionItems = useMemo(() => buildSessionRankingData(session), [session]);
  const hiddenTitle = mysteryMode && !mysteryRevealed;

  return (
    <div className="w-full max-w-4xl mx-auto px-4 pt-4 pb-10">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 mb-4">
        <div className="text-xs font-extrabold uppercase tracking-wider text-[#ffd026]">
          🏁 Song Complete · {result.difficulty.toUpperCase()} · {Math.round(result.tempoMult * 100)}% Tempo
        </div>
        <button
          type="button"
          onClick={() => {
            stopPreview();
            onBackToSetup();
          }}
          className="min-h-[40px] px-3.5 rounded-xl border border-[#9c5bff]/45 bg-[#9c5bff]/16 hover:bg-[#9c5bff]/26 text-xs font-bold text-[#e2d1ff] whitespace-nowrap cursor-pointer"
        >
          ← Setup
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Title Reveal, Team Grade & Progression */}
        <div className="lg:col-span-5 space-y-3">
          {/* Song Title & Audio Preview Card */}
          <div className="rounded-2xl bg-gradient-to-b from-[#181e38]/92 to-[#0e1224]/96 border border-white/10 p-4 text-center shadow-xl">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#98a3c7]">
              {CAT_LABELS[result.song.category]}
            </div>
            <h2 className="font-display text-2xl font-black text-white mt-1.5 mb-3 text-balance">
              {hiddenTitle
                ? '🕵️ Mystery Song (Guess It!)'
                : `${CAT_ICONS[result.song.category]} ${result.song.title}`}
            </h2>

            <div className="flex flex-wrap gap-2 justify-center">
              {hiddenTitle && (
                <button
                  type="button"
                  onClick={onRevealMystery}
                  className="flex-1 min-h-[44px] px-3 rounded-xl border border-[#79c9ff] bg-gradient-to-r from-[#9c5bff]/32 to-[#00d4ff]/28 hover:brightness-110 text-xs font-extrabold text-white whitespace-nowrap cursor-pointer"
                >
                  🔓 Reveal Song Title
                </button>
              )}
              <button
                type="button"
                onClick={handleTogglePreview}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-white/14 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold text-white whitespace-nowrap cursor-pointer"
              >
                {isPlayingPreview ? '⏹ Stop Playback' : '🔊 Hear How It Sounds'}
              </button>
            </div>
          </div>

          {/* Team Grade Hero */}
          <div className="rounded-2xl p-4 bg-gradient-to-br from-[#9c5bff]/22 to-[#00d4ff]/16 border border-[#79c9ff]/35 flex items-center justify-between gap-4">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#98a3c7]">
                {result.perWhistle.length === 1 ? 'Player Grade' : 'Group Grade'}
              </div>
              <div className="font-display text-6xl font-black leading-none bg-gradient-to-b from-[#fff5a8] via-[#ffd026] to-[#ff7a2f] bg-clip-text text-transparent drop-shadow-[0_4px_12px_rgba(255,208,38,0.45)]">
                {result.grade}
              </div>
            </div>
            <div className="text-right">
              <div className="font-display text-3xl font-black tabular-nums text-white">
                {result.score.toLocaleString()}
              </div>
              <div className="text-sm font-extrabold text-[#8affc1] tabular-nums">
                {result.acc}% Accuracy
              </div>
              <div className="text-xs font-bold text-[#ffd026] tabular-nums mt-0.5">
                Max Group Combo: {result.maxCombo}×
              </div>
            </div>
          </div>

          {/* P / Gr / Gd / M Grid */}
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-xl bg-white/[0.04] border border-white/10 py-2.5 px-1 text-center">
              <div className="font-mono-tabular text-base font-black text-[#00e5ff]">
                {result.tPerf}
              </div>
              <div className="text-[10px] uppercase tracking-wide text-[#98a3c7]">Perfect</div>
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/10 py-2.5 px-1 text-center">
              <div className="font-mono-tabular text-base font-black text-[#2be07a]">
                {result.tGreat}
              </div>
              <div className="text-[10px] uppercase tracking-wide text-[#98a3c7]">Great</div>
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/10 py-2.5 px-1 text-center">
              <div className="font-mono-tabular text-base font-black text-[#ffd026]">
                {result.tGood}
              </div>
              <div className="text-[10px] uppercase tracking-wide text-[#98a3c7]">Good</div>
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/10 py-2.5 px-1 text-center">
              <div className="font-mono-tabular text-base font-black text-[#ff547a]">
                {result.tMiss}
              </div>
              <div className="text-[10px] uppercase tracking-wide text-[#98a3c7]">Miss</div>
            </div>
          </div>

          {/* Level-Up Progression CTA */}
          {result.difficulty === 'easy' && (
            <button
              type="button"
              onClick={() => {
                stopPreview();
                onLevelUp('medium');
              }}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#ffd026] to-[#ff7a2f] text-[#160c00] font-display text-base font-black active:scale-[0.98] transition-transform cursor-pointer"
            >
              ⬆️ Try Again on Medium!
            </button>
          )}
          {result.difficulty === 'medium' && (
            <button
              type="button"
              onClick={() => {
                stopPreview();
                onLevelUp('hard');
              }}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#ffd026] to-[#ff7a2f] text-[#160c00] font-display text-base font-black active:scale-[0.98] transition-transform cursor-pointer"
            >
              🔥 Try Again on Hard (Chords!)
            </button>
          )}
          {result.difficulty === 'hard' && (
            <div className="rounded-xl p-3 text-center bg-[#ffd026]/16 border border-[#ffd026]/50 text-[#ffe88f] font-display font-black text-sm">
              🏆 Hard Mode Cleared! Absolute Whistle Legends!
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                stopPreview();
                onReplaySame();
              }}
              className="flex-1 min-h-[46px] rounded-xl border border-white/12 bg-white/[0.06] hover:bg-white/[0.12] text-sm font-bold text-white cursor-pointer"
            >
              ↺ Replay
            </button>
            <button
              type="button"
              onClick={() => {
                stopPreview();
                onNextMystery();
              }}
              className="flex-[1.4] min-h-[46px] rounded-xl bg-gradient-to-r from-[#ff3b8d] via-[#ff7a2f] to-[#00d4ff] font-display text-sm font-black text-white shadow-lg active:scale-[0.98] transition-transform cursor-pointer"
            >
              🎲 Next Mystery
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              stopPreview();
              onBackToSetup();
            }}
            className="w-full min-h-[44px] rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-sm font-bold text-slate-200 cursor-pointer"
          >
            ← Back to Setup
          </button>
        </div>

        {/* Right Column: Whistle Podium & Rankings (This Song / Session) */}
        <div className="lg:col-span-7 rounded-2xl bg-gradient-to-b from-[#181e38]/92 to-[#0e1224]/96 border border-white/10 p-4 shadow-xl">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-[#dbe4ff]">
              🏆 Whistle Rankings
            </h3>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#080a14]/70 border border-white/10">
              <button
                type="button"
                onClick={() => setTab('song')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  tab === 'song'
                    ? 'bg-[#00d4ff]/22 text-white border border-[#00d4ff]/50'
                    : 'text-[#98a3c7] hover:text-white'
                }`}
              >
                🎯 This Song
              </button>
              <button
                type="button"
                onClick={() => setTab('session')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  tab === 'session'
                    ? 'bg-[#00d4ff]/22 text-white border border-[#00d4ff]/50'
                    : 'text-[#98a3c7] hover:text-white'
                }`}
              >
                👑 Session ({session.songsPlayed})
              </button>
            </div>
          </div>

          <RankingsView items={tab === 'song' ? result.perWhistle : sessionItems} />

          {tab === 'song' && result.cpuDegs.length > 0 && (
            <p className="mt-3 pt-2.5 border-t border-white/10 text-[11px] text-[#98a3c7] text-center">
              🤖 Auto-whistled by CPU (perfect timing, not graded):{' '}
              <span className="font-mono-tabular font-bold text-slate-300">
                {result.cpuDegs.map((d) => SCALE[d - 1].label).join(', ')}
              </span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
