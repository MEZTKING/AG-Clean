import React, { useMemo, useState } from 'react';
import { Folder, FileText, Lock } from 'lucide-react';
import { CATEGORY_COLORS, CATEGORY_LABELS, formatBytes, formatNumber } from '../api';

export interface TreemapItem {
  id: string;
  name: string;
  path: string;
  size: number;
  kind: 'folder' | 'file';
  category: string;
  fileCount?: number;
  safetyZone: 'safe' | 'caution' | 'protected';
}

interface LayoutRect {
  item: TreemapItem;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Bruls-Huizing-van Wijk Squarified Treemap layout algorithm in normalized [0..100] coordinates.
 */
function squarifyLayout(
  items: TreemapItem[],
  x: number,
  y: number,
  w: number,
  h: number
): LayoutRect[] {
  const valid = items.filter((i) => i.size > 0).sort((a, b) => b.size - a.size);
  if (!valid.length || w <= 0 || h <= 0) return [];

  const total = valid.reduce((acc, i) => acc + i.size, 0);
  if (total <= 0) return [];

  const area = w * h;
  const scaled = valid.map((item) => ({ item, area: (item.size / total) * area }));
  const result: LayoutRect[] = [];

  function worstAspect(row: { area: number }[], side: number): number {
    if (!row.length || side <= 0) return Infinity;
    const sum = row.reduce((a, r) => a + r.area, 0);
    let maxA = 0;
    let minA = Infinity;
    for (const r of row) {
      if (r.area > maxA) maxA = r.area;
      if (r.area < minA) minA = r.area;
    }
    const s2 = sum * sum;
    const w2 = side * side;
    return Math.max((w2 * maxA) / s2, s2 / (w2 * minA));
  }

  let rx = x;
  let ry = y;
  let rw = w;
  let rh = h;
  let remaining = scaled.slice();

  while (remaining.length > 0) {
    const horizontal = rw >= rh;
    const side = horizontal ? rh : rw;
    const row: typeof scaled = [remaining[0]];
    remaining = remaining.slice(1);

    while (remaining.length > 0) {
      const next = remaining[0];
      const currentWorst = worstAspect(row, side);
      const nextWorst = worstAspect([...row, next], side);
      if (nextWorst <= currentWorst) {
        row.push(next);
        remaining = remaining.slice(1);
      } else {
        break;
      }
    }

    const rowSum = row.reduce((a, r) => a + r.area, 0);
    if (horizontal) {
      const stripW = side > 0 ? rowSum / side : 0;
      let cy = ry;
      for (const r of row) {
        const itemH = stripW > 0 ? r.area / stripW : 0;
        result.push({ item: r.item, x: rx, y: cy, w: stripW, h: itemH });
        cy += itemH;
      }
      rx += stripW;
      rw = Math.max(0, rw - stripW);
    } else {
      const stripH = side > 0 ? rowSum / side : 0;
      let cx = rx;
      for (const r of row) {
        const itemW = stripH > 0 ? r.area / stripH : 0;
        result.push({ item: r.item, x: cx, y: ry, w: itemW, h: stripH });
        cx += itemW;
      }
      ry += stripH;
      rh = Math.max(0, rh - stripH);
    }
  }

  return result;
}

interface Props {
  items: TreemapItem[];
  totalBytes: number;
  onDrillDown: (folderPath: string) => void;
  onReveal: (path: string) => void;
}

export const SquarifiedTreemap: React.FC<Props> = ({
  items,
  totalBytes,
  onDrillDown,
  onReveal,
}) => {
  const [hovered, setHovered] = useState<TreemapItem | null>(null);

  const rects = useMemo(() => {
    const top = items.filter((i) => i.size > 0).slice(0, 48);
    return squarifyLayout(top, 0, 0, 100, 100);
  }, [items]);

  if (!rects.length) {
    return (
      <div className="h-[380px] rounded-xl border border-slate-800 bg-slate-900/50 flex items-center justify-center text-slate-400 text-sm">
        No files or subfolders with size &gt; 0 in this location.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative w-full h-[390px] rounded-xl overflow-hidden bg-slate-950 border border-slate-800/80 select-none">
        {rects.map(({ item, x, y, w, h }) => {
          const baseColor = CATEGORY_COLORS[item.category] || '#64748b';
          const pct = totalBytes > 0 ? ((item.size / totalBytes) * 100).toFixed(1) : '0';
          const showTitle = w > 7.5 && h > 9;
          const showSize = w > 9 && h > 15;
          const isHovered = hovered?.id === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => setHovered(item)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => {
                if (item.kind === 'folder') {
                  onDrillDown(item.path);
                } else {
                  onReveal(item.path);
                }
              }}
              style={{
                left: `${x}%`,
                top: `${y}%`,
                width: `${w}%`,
                height: `${h}%`,
                background:
                  item.kind === 'folder'
                    ? `linear-gradient(145deg, ${baseColor}cc 0%, ${baseColor}77 100%)`
                    : `linear-gradient(145deg, ${baseColor}99 0%, ${baseColor}44 100%)`,
              }}
              className={`absolute p-2 text-left transition-all duration-150 border border-slate-950/90 overflow-hidden group ${
                isHovered ? 'z-10 brightness-125 ring-2 ring-white/80' : 'hover:brightness-110'
              } ${item.kind === 'folder' ? 'cursor-pointer' : 'cursor-alias'}`}
            >
              {showTitle && (
                <div className="flex items-start justify-between gap-1">
                  <div className="flex items-center gap-1 min-w-0">
                    {item.kind === 'folder' ? (
                      <Folder className="w-3.5 h-3.5 shrink-0 text-white/90" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 shrink-0 text-white/75" />
                    )}
                    <span className="text-xs font-semibold text-white drop-shadow truncate">
                      {item.name}
                    </span>
                  </div>
                  {item.safetyZone === 'protected' && (
                    <Lock className="w-3 h-3 shrink-0 text-white/80" />
                  )}
                </div>
              )}
              {showSize && (
                <div className="mt-0.5 text-[11px] font-medium text-white/90 drop-shadow truncate">
                  {formatBytes(item.size)} · {pct}%
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Live Hover Status Footer */}
      <div className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
        {hovered ? (
          <>
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: CATEGORY_COLORS[hovered.category] || '#94a3b8' }}
              />
              <span className="font-semibold text-white truncate">{hovered.name}</span>
              <span className="text-slate-400 font-mono text-[11px] truncate max-w-[420px]">
                {hovered.path}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0 text-slate-300">
              <span>{CATEGORY_LABELS[hovered.category] || hovered.category}</span>
              <span className="font-semibold text-white">{formatBytes(hovered.size)}</span>
              {hovered.kind === 'folder' && hovered.fileCount !== undefined && (
                <span className="text-slate-400">{formatNumber(hovered.fileCount)} files</span>
              )}
              <span className="text-indigo-400">
                {hovered.kind === 'folder' ? 'Click to zoom in' : 'Click to reveal in Explorer'}
              </span>
            </div>
          </>
        ) : (
          <span className="text-slate-400">
            Hover any tile to inspect size &amp; category · Click any folder tile to drill down into it.
          </span>
        )}
      </div>
    </div>
  );
};
