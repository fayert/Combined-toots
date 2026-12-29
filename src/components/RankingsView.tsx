import React, { useMemo } from 'react';
import { SCALE, getFunnyTitle } from '../data/songs';
import type { WhistleResult } from '../types';

interface RankingsViewProps {
  items: WhistleResult[];
}

const MEDALS = ['🥇', '🥈', '🥉'];

export const RankingsView: React.FC<RankingsViewProps> = ({ items }) => {
  const sorted = useMemo(
    () =>
      [...items].sort(
        (a, b) => b.points - a.points || b.acc - a.acc || a.deg - b.deg
      ),
    [items]
  );

  if (sorted.length === 0) {
    return (
      <div className="py-8 text-center text-xs text-[#98a3c7]">
        No graded player notes recorded yet.
      </div>
    );
  }

  const podiumItems = sorted.slice(0, 3);
  const podiumOrderForCount = (idx: number, count: number): string => {
    if (count === 1) return 'order-1 max-w-[220px]';
    if (count === 2) return idx === 0 ? 'order-1 max-w-[200px]' : 'order-2 max-w-[200px]';
    return idx === 0 ? 'order-2' : idx === 1 ? 'order-1' : 'order-3';
  };

  const podiumStyleByRank = [
    'min-h-[148px] bg-gradient-to-b from-[#ffd026]/24 to-[#ff7a2f]/10 border-[#ffd026]/55',
    'min-h-[126px] bg-gradient-to-b from-[#c0d4ff]/18 to-white/[0.04] border-[#c0d4ff]/40',
    'min-h-[112px] bg-gradient-to-b from-[#ff925c]/18 to-white/[0.04] border-[#ff925c]/40',
  ];

  return (
    <div>
      {/* Top Podium (gracefully handles 1, 2, or 3+ human whistles) */}
      <div className="flex items-end justify-center gap-2 my-3.5">
        {podiumItems.map((w, idx) => {
          const meta = SCALE[w.deg - 1];
          return (
            <div
              key={`pod-${w.deg}`}
              className={`flex-1 rounded-t-2xl rounded-b-lg border px-2 py-2.5 text-center flex flex-col justify-between ${podiumOrderForCount(idx, podiumItems.length)} ${podiumStyleByRank[idx]}`}
            >
              <div>
                <div className="text-2xl leading-none">{MEDALS[idx]}</div>
                <div
                  className="font-display text-base font-black mt-1"
                  style={{ color: meta.color }}
                >
                  {meta.label}
                </div>
                <div className="text-[11px] font-bold text-[#ffe485] leading-tight mt-0.5">
                  {getFunnyTitle(w, idx)}
                </div>
              </div>
              <div className="mt-2">
                <div className="font-mono-tabular text-xs font-extrabold text-white">
                  {w.points.toLocaleString()} pts
                </div>
                <div className="text-[10.5px] text-[#98a3c7] font-mono-tabular">
                  {w.grade} · {w.acc}%
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Full Ranked List (Human Whistles Only) */}
      <div className="space-y-1.5">
        {sorted.map((w, idx) => {
          const meta = SCALE[w.deg - 1];
          const fireTag =
            w.maxStreak >= 8
              ? `⚡${w.maxStreak}×`
              : w.maxStreak >= 5
                ? `🔥${w.maxStreak}×`
                : `${w.maxStreak}×`;

          return (
            <div
              key={`rank-${w.deg}`}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/[0.035] border border-white/10 text-xs"
            >
              <div className="w-6 font-mono-tabular font-black text-[#98a3c7] text-center shrink-0">
                #{idx + 1}
              </div>
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center font-display font-black text-[11px] text-[#080a14] shrink-0"
                style={{ backgroundColor: meta.color }}
              >
                {meta.label}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-white truncate">{getFunnyTitle(w, idx)}</div>
                <div className="text-[11px] text-[#98a3c7] font-mono-tabular truncate">
                  P:{w.perf} Gr:{w.great} Gd:{w.good} M:{w.miss} · Best: {fireTag}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono-tabular font-black text-white">
                  {w.points.toLocaleString()}
                </div>
                <div className="flex items-center justify-end gap-1.5 mt-0.5">
                  <span className="px-1.5 py-0.5 rounded bg-white/10 font-display font-black text-[11px] text-white">
                    {w.grade}
                  </span>
                  <span className="font-mono-tabular text-[11px] text-[#98a3c7]">{w.acc}%</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
