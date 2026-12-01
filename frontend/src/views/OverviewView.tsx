import React from 'react';
import {
  HardDrive,
  Sparkles,
  Copy,
  Trash2,
  FolderKanban,
  ArrowRight,
  ExternalLink,
  Flame,
  Archive,
  Clock,
  FolderOpen,
} from 'lucide-react';
import type { DriveInfo, ScanOverview } from '../types';
import {
  api,
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  formatBytes,
  formatDate,
  formatNumber,
} from '../api';
import { DonutChart } from '../components/DonutChart';
import { SafetyBadge } from '../components/SafetyBadge';

interface Props {
  overview: ScanOverview;
  drives: DriveInfo[];
  onNavigate: (tab: string, opts?: { category?: string; bucket?: string; folder?: string }) => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const OverviewView: React.FC<Props> = ({
  overview,
  drives,
  onNavigate,
  onNotify,
}) => {
  const { summary, categories, largest_files, insights } = overview;

  const scoreColor =
    insights.health_score >= 80
      ? 'text-emerald-400'
      : insights.health_score >= 55
      ? 'text-amber-400'
      : 'text-rose-400';

  const scoreLabel =
    insights.health_score >= 80
      ? 'Tidy & Efficient'
      : insights.health_score >= 55
      ? 'Moderate Clutter'
      : 'Needs Cleanup';

  const handleReveal = async (path: string) => {
    try {
      await api.revealPath(path);
    } catch (e: any) {
      onNotify(e.message || 'Could not open Explorer', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
            <span>Total Scanned</span>
            <HardDrive className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">
            {formatBytes(summary.active_bytes)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {formatNumber(summary.active_files)} files · {formatNumber(summary.total_folders)}{' '}
            folders
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 border-emerald-500/30">
          <div className="flex items-center justify-between text-xs text-emerald-300 font-medium">
            <span>Quick Reclaimable Space</span>
            <Sparkles className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-emerald-400 mt-2">
            {formatBytes(insights.quick_reclaimable_bytes)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Duplicates + Old Installers + Temp/Cache
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
            <span>Exact Duplicates</span>
            <Copy className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">
            {formatBytes(insights.duplicates.reclaimable_bytes)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {formatNumber(insights.duplicates.redundant_files)} extra copies in{' '}
            {formatNumber(insights.duplicates.group_count)} groups
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
            <span>PC Tidiness Score</span>
            <Flame className="w-4 h-4 text-purple-400" />
          </div>
          <div className="flex items-baseline gap-2 mt-2">
            <span className={`text-2xl font-bold ${scoreColor}`}>{insights.health_score}</span>
            <span className="text-xs text-slate-400">/ 100 · {scoreLabel}</span>
          </div>
          <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden mt-2.5">
            <div
              className={`h-full rounded-full transition-all ${
                insights.health_score >= 80
                  ? 'bg-emerald-500'
                  : insights.health_score >= 55
                  ? 'bg-amber-500'
                  : 'bg-rose-500'
              }`}
              style={{ width: `${insights.health_score}%` }}
            />
          </div>
        </div>
      </div>

      {/* Physical Drives Strip */}
      {drives.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {drives.map((d) => (
            <div key={d.path} className="glass-card rounded-2xl p-4 flex items-center gap-4">
              <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 shrink-0">
                <HardDrive className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white truncate">
                    {d.label} ({d.letter}:)
                  </span>
                  <span className="text-xs font-medium text-slate-300">{d.used_percent}%</span>
                </div>
                <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden mt-2">
                  <div
                    className={`h-full rounded-full ${
                      d.used_percent > 85
                        ? 'bg-rose-500'
                        : d.used_percent > 70
                        ? 'bg-amber-500'
                        : 'bg-indigo-500'
                    }`}
                    style={{ width: `${d.used_percent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1.5">
                  <span>{formatBytes(d.used_bytes)} used</span>
                  <span className="text-emerald-400 font-medium">
                    {formatBytes(d.free_bytes)} free
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main Middle Section: Category Breakdown + Actionable Space-Saver Wins */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Category Donut + List */}
        <div className="lg:col-span-7 glass-card rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-white">Storage by Category</h3>
              <p className="text-xs text-slate-400">
                Click any category to browse and manage its files
              </p>
            </div>
            <button
              onClick={() => onNavigate('explorer')}
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
            >
              Visual Treemap <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-col md:flex-row items-center gap-6 flex-1">
            <div className="shrink-0">
              <DonutChart
                categories={categories}
                totalBytes={summary.active_bytes}
                onSelectCategory={(cid) => onNavigate('categories', { category: cid })}
              />
            </div>

            <div className="flex-1 w-full space-y-2 max-h-[260px] overflow-y-auto pr-1">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => onNavigate('categories', { category: cat.id })}
                  className="w-full p-2 rounded-xl hover:bg-slate-800/70 transition-colors text-left group"
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="font-medium text-slate-200 group-hover:text-white truncate">
                        {cat.label}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {formatNumber(cat.file_count)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-semibold text-white">
                        {formatBytes(cat.total_bytes)}
                      </span>
                      <span className="text-[11px] text-slate-400 w-10 text-right">
                        {cat.percent}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(1, cat.percent)}%`,
                        backgroundColor: cat.color,
                      }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Actionable Space-Saver Cards */}
        <div className="lg:col-span-5 glass-card rounded-2xl p-5 flex flex-col">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-white">How to Save Space &amp; Tidy Up</h3>
            <p className="text-xs text-slate-400">
              Prioritized recommendations from your latest scan
            </p>
          </div>

          <div className="space-y-2.5 flex-1">
            <button
              onClick={() => onNavigate('duplicates')}
              className="w-full p-3.5 rounded-xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 hover:border-amber-500/40 transition-all text-left flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-amber-500/15 text-amber-400 shrink-0">
                  <Copy className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Remove Duplicate Files</div>
                  <div className="text-xs text-slate-400 truncate">
                    {formatNumber(insights.duplicates.redundant_files)} copies across{' '}
                    {formatNumber(insights.duplicates.group_count)} groups
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-bold text-amber-400">
                  {formatBytes(insights.duplicates.reclaimable_bytes)}
                </div>
                <div className="text-[11px] text-slate-400">Review &rarr;</div>
              </div>
            </button>

            <button
              onClick={() => onNavigate('spacesaver', { bucket: 'old_installers' })}
              className="w-full p-3.5 rounded-xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 hover:border-orange-500/40 transition-all text-left flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-orange-500/15 text-orange-400 shrink-0">
                  <Archive className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Old Installers &amp; ISOs</div>
                  <div className="text-xs text-slate-400 truncate">
                    {formatNumber(insights.old_installers.file_count)} setup files older than 30 days
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-bold text-orange-400">
                  {formatBytes(insights.old_installers.total_bytes)}
                </div>
                <div className="text-[11px] text-slate-400">Clean &rarr;</div>
              </div>
            </button>

            <button
              onClick={() => onNavigate('spacesaver', { bucket: 'temp_bloat' })}
              className="w-full p-3.5 rounded-xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 hover:border-rose-500/40 transition-all text-left flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-rose-500/15 text-rose-400 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Temp, Cache &amp; Logs</div>
                  <div className="text-xs text-slate-400 truncate">
                    {formatNumber(insights.temp_bloat.file_count)} temporary &amp; log files
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-bold text-rose-400">
                  {formatBytes(insights.temp_bloat.total_bytes)}
                </div>
                <div className="text-[11px] text-slate-400">Inspect &rarr;</div>
              </div>
            </button>

            <button
              onClick={() => onNavigate('spacesaver', { bucket: 'stale_large' })}
              className="w-full p-3.5 rounded-xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 hover:border-purple-500/40 transition-all text-left flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-purple-500/15 text-purple-400 shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Large Untouched Files</div>
                  <div className="text-xs text-slate-400 truncate">
                    {formatNumber(insights.stale_large.file_count)} files &gt; 100 MB untouched 6+ mo
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-bold text-purple-400">
                  {formatBytes(insights.stale_large.total_bytes)}
                </div>
                <div className="text-[11px] text-slate-400">Review &rarr;</div>
              </div>
            </button>

            <button
              onClick={() =>
                onNavigate('organizer', {
                  folder: insights.chaotic_folders.folders[0]?.path,
                })
              }
              className="w-full p-3.5 rounded-xl bg-indigo-600/15 hover:bg-indigo-600/25 border border-indigo-500/40 transition-all text-left flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-300 shrink-0">
                  <FolderKanban className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Organize Chaotic Folders</div>
                  <div className="text-xs text-indigo-200/80 truncate">
                    {insights.chaotic_folders.folder_count > 0
                      ? `${insights.chaotic_folders.folder_count} cluttered folder(s) detected`
                      : 'Sort Downloads & Desktop cleanly with dry-run & undo'}
                  </div>
                </div>
              </div>
              <div className="text-xs font-semibold text-indigo-300 shrink-0">Organize &rarr;</div>
            </button>
          </div>
        </div>
      </div>

      {/* Largest Files Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-white">Biggest Space Hogs</h3>
            <p className="text-xs text-slate-400">Top 15 largest individual files on your PC</p>
          </div>
          <button
            onClick={() => onNavigate('categories')}
            className="text-xs font-medium text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
          >
            Browse All Files <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900/70 text-slate-400 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="px-5 py-3">File</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Safety</th>
                <th className="px-4 py-3">Modified</th>
                <th className="px-4 py-3 text-right">Size</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {largest_files.map((f) => (
                <tr key={f.id} className="hover:bg-slate-800/40 transition-colors">
                  <td className="px-5 py-3 max-w-[360px]">
                    <div className="font-medium text-white truncate">{f.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono truncate">
                      {f.parent_path}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 text-slate-300">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: CATEGORY_COLORS[f.category] || '#94a3b8' }}
                      />
                      {CATEGORY_LABELS[f.category] || f.category}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <SafetyBadge zone={f.safety_zone} />
                  </td>
                  <td className="px-4 py-3 text-slate-400">{formatDate(f.mtime)}</td>
                  <td className="px-4 py-3 text-right font-semibold text-white">
                    {formatBytes(f.size_bytes)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      onClick={() => handleReveal(f.path)}
                      title="Show in Windows File Explorer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                    >
                      <FolderOpen className="w-3 h-3" />
                      Show
                    </button>
                  </td>
                </tr>
              ))}
              {largest_files.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    No files found in this scan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
