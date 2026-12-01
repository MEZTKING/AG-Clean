import React, { useState } from 'react';
import type { CategorySummary } from '../types';
import { formatBytes, formatNumber } from '../api';

interface Props {
  categories: CategorySummary[];
  totalBytes: number;
  onSelectCategory?: (categoryId: string) => void;
}

export const DonutChart: React.FC<Props> = ({
  categories,
  totalBytes,
  onSelectCategory,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const size = 220;
  const strokeWidth = 28;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const nonZero = categories.filter((c) => c.total_bytes > 0);
  const hovered = nonZero.find((c) => c.id === hoveredId) ?? null;

  let cumulative = 0;
  const segments = nonZero.map((cat) => {
    const fraction = totalBytes > 0 ? cat.total_bytes / totalBytes : 0;
    const dash = Math.max(fraction * circumference, 2);
    const offset = -cumulative * circumference;
    cumulative += fraction;
    return { cat, dash, offset };
  });

  return (
    <div className="relative flex items-center justify-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(51, 65, 85, 0.4)"
          strokeWidth={strokeWidth}
        />
        {segments.map(({ cat, dash, offset }) => {
          const isHovered = hoveredId === cat.id;
          return (
            <circle
              key={cat.id}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={cat.color}
              strokeWidth={isHovered ? strokeWidth + 5 : strokeWidth}
              strokeDasharray={`${Math.max(0, dash - 1.5)} ${circumference}`}
              strokeDashoffset={offset}
              className="transition-all duration-200 cursor-pointer"
              opacity={hoveredId && !isHovered ? 0.45 : 1}
              onMouseEnter={() => setHoveredId(cat.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => onSelectCategory?.(cat.id)}
            />
          );
        })}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-6">
        {hovered ? (
          <>
            <span
              className="text-xs font-semibold uppercase tracking-wider truncate max-w-[130px]"
              style={{ color: hovered.color }}
            >
              {hovered.label}
            </span>
            <span className="text-xl font-bold text-white mt-0.5">
              {formatBytes(hovered.total_bytes)}
            </span>
            <span className="text-[11px] text-slate-400">
              {hovered.percent}% · {formatNumber(hovered.file_count)} files
            </span>
          </>
        ) : (
          <>
            <span className="text-[11px] uppercase tracking-wider text-slate-400">
              Total Scanned
            </span>
            <span className="text-2xl font-bold text-white mt-0.5">
              {formatBytes(totalBytes)}
            </span>
            <span className="text-[11px] text-slate-400">
              {nonZero.length} categories
            </span>
          </>
        )}
      </div>
    </div>
  );
};
