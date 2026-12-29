import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { buildSessionRankingData } from '../data/songs';
import type { SessionStats } from '../types';
import { RankingsView } from './RankingsView';

interface SessionModalProps {
  open: boolean;
  session: SessionStats;
  onClose: () => void;
  onResetSession: () => void;
}

export const SessionModal: React.FC<SessionModalProps> = ({
  open,
  session,
  onClose,
  onResetSession,
}) => {
  const items = useMemo(() => buildSessionRankingData(session), [session]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#04060e]/82 backdrop-blur-md flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Session Leaderboard"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[86dvh] bg-[#101426] border border-white/14 rounded-2xl flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="shrink-0 flex items-center justify-between px-4 py-3.5 border-b border-white/10 bg-[#141931]">
          <h2 className="font-display text-lg font-extrabold text-white">
            👑 Session Leaderboard
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close session leaderboard"
            className="min-w-[40px] min-h-[40px] rounded-xl border border-white/12 bg-white/6 hover:bg-white/12 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto ttr-scroll px-4 py-4">
          <p className="text-xs text-[#98a3c7] mb-2">
            {session.songsPlayed > 0
              ? `Cumulative stats across ${session.songsPlayed} song${session.songsPlayed === 1 ? '' : 's'} played:`
              : 'No songs played yet this session — play a round to claim the crown!'}
          </p>

          <RankingsView items={items} />

          <button
            type="button"
            onClick={onResetSession}
            className="w-full min-h-[44px] mt-4 rounded-xl border border-[#ff3b6b]/40 bg-[#ff3b6b]/12 hover:bg-[#ff3b6b]/22 text-xs font-bold text-[#ff8aa8] cursor-pointer"
          >
            🗑 Reset Session Scores
          </button>
        </div>
      </div>
    </div>
  );
};
