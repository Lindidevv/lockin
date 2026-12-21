import { motion, useReducedMotion } from 'motion/react';
import { TrendingUp } from 'lucide-react';
import type { RetentionHistoryPoint } from '../../shared/types';

interface FolderRetentionChartProps {
  history: RetentionHistoryPoint[];
  thresholdPct: number;
}

export function FolderRetentionChart({ history, thresholdPct }: FolderRetentionChartProps) {
  const reduce = useReducedMotion();
  if (history.length === 0) return null;

  const width = 420;
  const height = 112;
  const padX = 18;
  const padY = 14;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const points = history.map((pt, idx) => {
    const x =
      history.length === 1 ? width / 2 : padX + (idx / (history.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, pt.retentionPct));
    const y = padY + plotH - (clamped / 100) * plotH;
    return { ...pt, x, y };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(
    padY + plotH
  ).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padY + plotH).toFixed(1)} Z`;

  const threshY = padY + plotH - (Math.max(0, Math.min(100, thresholdPct)) / 100) * plotH;
  const latest = points[points.length - 1];
  const totalReviews = history.reduce((sum, p) => sum + p.reviews, 0);
  const strokeColor =
    latest.retentionPct >= 85
      ? 'var(--emerald)'
      : latest.retentionPct >= thresholdPct
        ? 'var(--cobalt)'
        : 'var(--vermilion)';

  return (
    <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--paper-elevated)] p-4 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
          <TrendingUp size={14} style={{ color: strokeColor }} />
          <span>14-day retention trend</span>
        </div>
        <div className="text-xs text-[var(--ink-muted)] tabular-nums">
          {totalReviews} review{totalReviews === 1 ? '' : 's'} · Auto-quiz below {thresholdPct}%
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-24 overflow-visible"
        role="img"
        aria-label={`Folder retention history ending at ${latest.retentionPct}%`}
      >
        {/* Auto-quiz danger threshold */}
        <line
          x1={padX}
          y1={threshY}
          x2={width - padX}
          y2={threshY}
          stroke="var(--vermilion)"
          strokeOpacity="0.45"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />

        {/* Subtle area fill */}
        <path d={areaPath} fill={strokeColor} fillOpacity="0.1" />

        {/* Animated trajectory line */}
        <motion.path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.6, ease: [0.23, 1, 0.32, 1] }}
        />

        {/* Data points */}
        {points.map((p, idx) => (
          <g key={`${p.date}-${idx}`}>
            <circle
              cx={p.x}
              cy={p.y}
              r={idx === points.length - 1 ? 5 : 3.2}
              fill={idx === points.length - 1 ? 'var(--lime)' : 'var(--paper-pure)'}
              stroke="var(--ink)"
              strokeWidth="1.8"
            >
              <title>
                {p.date}: {p.retentionPct}% ({p.reviews} reviews)
              </title>
            </circle>
          </g>
        ))}
      </svg>

      <div className="flex items-center justify-between text-[11px] text-[var(--ink-subtle)] tabular-nums mt-1">
        <span>{points[0].date.slice(5)}</span>
        <span>Today: {latest.retentionPct}%</span>
      </div>
    </div>
  );
}
