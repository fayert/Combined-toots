import React, { useMemo, useRef, useState } from 'react';
import { whistleAudio } from '../audio/whistleAudio';
import { SCALE } from '../data/songs';

interface SetupSeatWheelProps {
  cpuMask: boolean[];
  freqs: number[];
  micActive: boolean;
  detectedDegs: Set<number>;
}

export const SetupSeatWheel: React.FC<SetupSeatWheelProps> = ({
  cpuMask,
  freqs,
  micActive,
  detectedDegs,
}) => {
  const [tappedDeg, setTappedDeg] = useState<number | null>(null);
  const [hubText, setHubText] = useState<string>('TAP NOTE');
  const tapTimerRef = useRef<number | null>(null);

  const cx = 150;
  const cy = 150;
  const rIn = 46;
  const rOut = 114;

  const hasCpu = useMemo(() => cpuMask.some(Boolean), [cpuMask]);

  const humanSeatLabels = useMemo(() => {
    let p = 0;
    return cpuMask.map((isCpu) => {
      if (isCpu) return '🤖';
      p += 1;
      return `P${p}`;
    });
  }, [cpuMask]);

  const handleWedgeClick = (deg: number) => {
    const hz = freqs[deg - 1];
    whistleAudio.muteMicFor(550);
    whistleAudio.playWhistleTone(hz, 0.42, 0.22);
    setTappedDeg(deg);
    setHubText(`${Math.round(hz)} Hz`);
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      setTappedDeg(null);
    }, 360);
  };

  return (
    <div className="flex justify-center my-1">
      <svg
        viewBox="0 0 300 300"
        className="w-full max-w-[290px] h-auto overflow-visible select-none"
        aria-label="Locked 8-note C Major tabletop seat wheel"
      >
        {/* 8 Locked Clockwise C-Major Wedges (1•C at 12:00 every 45°) */}
        {SCALE.map((n, idx) => {
          const isCpu = Boolean(cpuMask[idx]);
          const a0 = ((idx * 45 - 90 - 21) * Math.PI) / 180;
          const a1 = ((idx * 45 - 90 + 21) * Math.PI) / 180;
          const x1 = cx + rIn * Math.cos(a0);
          const y1 = cy + rIn * Math.sin(a0);
          const x2 = cx + rOut * Math.cos(a0);
          const y2 = cy + rOut * Math.sin(a0);
          const x3 = cx + rOut * Math.cos(a1);
          const y3 = cy + rOut * Math.sin(a1);
          const x4 = cx + rIn * Math.cos(a1);
          const y4 = cy + rIn * Math.sin(a1);
          const mid = (a0 + a1) / 2;
          const tx = cx + 82 * Math.cos(mid);
          const ty = cy + 82 * Math.sin(mid);
          const badgeX = cx + 132 * Math.cos(mid);
          const badgeY = cy + 132 * Math.sin(mid);
          const spokeStart = { x: cx + 38 * Math.cos(mid), y: cy + 38 * Math.sin(mid) };
          const spokeEnd = { x: cx + rOut * Math.cos(mid), y: cy + rOut * Math.sin(mid) };
          const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${x3.toFixed(1)} ${y3.toFixed(1)} L ${x4.toFixed(1)} ${y4.toFixed(1)} A ${rIn} ${rIn} 0 0 0 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`;

          const isLit = tappedDeg === n.deg || (micActive && detectedDegs.has(n.deg));

          return (
            <g
              key={n.deg}
              onClick={() => handleWedgeClick(n.deg)}
              role="button"
              tabIndex={0}
              aria-label={`Play whistle ${n.label} reference tone${isCpu ? ' (CPU seat)' : ''}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleWedgeClick(n.deg);
                }
              }}
              style={{
                color: n.color,
                filter: isLit ? `brightness(1.85) drop-shadow(0 0 12px ${n.color})` : undefined,
              }}
              className="cursor-pointer transition-[filter] duration-100 hover:brightness-125 focus:outline-none"
            >
              <line
                x1={spokeStart.x.toFixed(1)}
                y1={spokeStart.y.toFixed(1)}
                x2={spokeEnd.x.toFixed(1)}
                y2={spokeEnd.y.toFixed(1)}
                stroke={isCpu ? '#94a3b8' : n.color}
                strokeOpacity={isCpu ? 0.2 : 0.3}
                strokeDasharray={isCpu ? '3 3' : undefined}
                strokeWidth={1.5}
              />
              <path
                d={d}
                fill={isCpu ? '#151c32' : n.dark}
                stroke={isCpu ? '#64748b' : n.color}
                strokeDasharray={isCpu ? '5 3' : undefined}
                strokeWidth={isCpu ? 1.8 : 2.5}
              />
              <text
                x={tx.toFixed(1)}
                y={ty.toFixed(1)}
                fill={isCpu ? '#94a3b8' : '#ffffff'}
                fontSize={isCpu ? 13 : 14}
                fontWeight={900}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {n.label}
              </text>

              {hasCpu && (
                <text
                  x={badgeX.toFixed(1)}
                  y={badgeY.toFixed(1)}
                  fill={isCpu ? '#94a3b8' : n.color}
                  fontSize={isCpu ? 13 : 11.5}
                  fontWeight={900}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {humanSeatLabels[idx]}
                </text>
              )}
            </g>
          );
        })}

        {/* Center Hub */}
        <circle
          cx={cx}
          cy={cy}
          r={38}
          fill="#10152a"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={2}
        />
        <text
          x={cx}
          y={cy}
          fill="#98a3c7"
          fontSize={10.5}
          fontWeight={800}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {hubText}
        </text>
      </svg>
    </div>
  );
};
