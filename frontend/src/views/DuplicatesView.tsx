import React, { useEffect, useState } from 'react';
import {
  Copy,
  Sparkles,
  Trash2,
  FolderOpen,
  Search,
  CheckCircle2,
  Star,
} from 'lucide-react';
import type { DuplicateGroup } from '../types';
import {
  api,
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  formatBytes,
  formatDate,
  formatNumber,
} from '../api';
import { SafetyBadge } from '../components/SafetyBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface Props {
  scanId: number;
  onDataChanged: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const DuplicatesView: React.FC<Props> = ({
  scanId,
  onDataChanged,
  onNotify,
}) => {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [groupCount, setGroupCount] = useState(0);
  const [reclaimable, setReclaimable] = useState(0);
  const [redundantFiles, setRedundantFiles] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [loading, setLoading] = useState(true);

  const [selectedPaths, setSelectedPaths] = useState<Map<string, number>>(new Map());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadDuplicates = async () => {
    setLoading(true);
    try {
      const res = await api.queryDuplicates(scanId, {
        category: category === 'all' ? undefined : category,
        search: search || undefined,
        limit: 100,
      });
      setGroups(res.groups);
      setGroupCount(res.group_count);
      setReclaimable(res.reclaimable_bytes);
      setRedundantFiles(res.redundant_files);
    } catch (e: any) {
      onNotify(e.message || 'Failed to load duplicates', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(loadDuplicates, 180);
    return () => clearTimeout(t);
  }, [scanId, category, search]);

  const toggleItem = (path: string, size: number) => {
    const next = new Map(selectedPaths);
    if (next.has(path)) next.delete(path);
    else next.set(path, size);
    setSelectedPaths(next);
  };

  const handleSmartSelect = () => {
    const next = new Map<string, number>();
    for (const grp of groups) {
      for (const it of grp.items) {
        if (!it.is_recommended_keep && it.safety_zone !== 'protected') {
          next.set(it.path, grp.file_size);
        }
      }
    }
    setSelectedPaths(next);
    onNotify(
      `Smart-selected ${next.size} duplicate copy(ies) while keeping 1 original per group.`,
      'info'
    );
  };

  const selectedBytes = Array.from(selectedPaths.values()).reduce((a, b) => a + b, 0);

  const handleCleanSelected = async () => {
    setDeleting(true);
    try {
      const paths = Array.from(selectedPaths.keys());
      const res = await api.recycleBin(
        paths,
        `Removed ${paths.length} exact duplicate files`
      );
      if (res.succeeded > 0) {
        onNotify(
          `Freed ${formatBytes(res.freed_bytes)} by moving ${res.succeeded} duplicate(s) to Recycle Bin.`,
          'success'
        );
        setSelectedPaths(new Map());
        onDataChanged();
        await loadDuplicates();
      } else {
        onNotify(res.errors[0]?.error || 'No duplicates removed', 'error');
      }
    } catch (e: any) {
      onNotify(e.message || 'Failed to remove duplicates', 'error');
    } finally {
      setDeleting(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
            <Copy className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Exact Duplicate Finder (SHA-256)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {groupCount > 0 ? (
                <>
                  Found <strong className="text-white">{formatNumber(groupCount)}</strong> duplicate
                  groups ({formatNumber(redundantFiles)} redundant files) wasting{' '}
                  <strong className="text-amber-400">{formatBytes(reclaimable)}</strong>.
                </>
              ) : (
                'No duplicate files detected in this scan.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {groups.length > 0 && (
            <button
              onClick={handleSmartSelect}
              className="px-4 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-xs font-semibold text-indigo-300 flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Smart Select Copies (Keep Originals)
            </button>
          )}
          {selectedPaths.size > 0 && (
            <>
              <button
                onClick={() => setSelectedPaths(new Map())}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
              >
                Clear ({selectedPaths.size})
              </button>
              <button
                onClick={() => setConfirmOpen(true)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5 shadow-lg shadow-rose-600/20"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Recycle {selectedPaths.size} ({formatBytes(selectedBytes)})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter duplicate groups by filename..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
        >
          <option value="all">All Categories</option>
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      {/* Duplicate Groups */}
      {loading ? (
        <div className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
          Loading verified duplicate groups...
        </div>
      ) : groups.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
          <div className="text-base font-semibold text-white">No Duplicates Found</div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Either your scanned locations have zero exact duplicates above the minimum size
            threshold, or you already cleaned them all!
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((grp) => {
            // Safeguard indicator: warn if user accidentally selected EVERY copy in group
            const selectedInGroup = grp.items.filter((it) => selectedPaths.has(it.path)).length;
            const allSelectedWarning = selectedInGroup === grp.items.length;

            return (
              <div
                key={grp.id}
                className={`glass-card rounded-2xl overflow-hidden border ${
                  allSelectedWarning ? 'border-rose-500/60' : 'border-slate-800/80'
                }`}
              >
                <div className="px-5 py-3 bg-slate-900/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: CATEGORY_COLORS[grp.category] || '#94a3b8' }}
                    />
                    <span className="text-sm font-semibold text-white truncate">
                      {grp.sample_name}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-800 text-[11px] text-slate-300">
                      {grp.items.length} identical copies
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
                      SHA-256: {grp.sha256.slice(0, 12)}...
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs shrink-0">
                    <span className="text-slate-400">{formatBytes(grp.file_size)} each</span>
                    <span className="font-bold text-amber-400">
                      Save {formatBytes(grp.reclaimable_bytes)}
                    </span>
                  </div>
                </div>

                {allSelectedWarning && (
                  <div className="px-5 py-2 bg-rose-500/15 text-xs text-rose-300 border-b border-rose-500/30">
                    Warning: You selected all {grp.items.length} copies in this group. Uncheck at
                    least one copy if you want to keep the file.
                  </div>
                )}

                <div className="divide-y divide-slate-800/50">
                  {grp.items.map((item) => {
                    const checked = selectedPaths.has(item.path);
                    const locked = item.safety_zone === 'protected';
                    return (
                      <div
                        key={item.id}
                        className={`px-5 py-2.5 flex items-center gap-3 text-xs transition-colors ${
                          checked ? 'bg-rose-500/10' : 'hover:bg-slate-800/30'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={checked}
                          onChange={() => toggleItem(item.path, grp.file_size)}
                          className="rounded border-slate-600 bg-slate-900 accent-rose-500 disabled:opacity-30"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-slate-200 truncate">
                              {item.name}
                            </span>
                            {item.is_recommended_keep === 1 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-semibold text-emerald-300">
                                <Star className="w-2.5 h-2.5 fill-current" />
                                Recommended Keep
                              </span>
                            )}
                            <SafetyBadge zone={item.safety_zone} compact />
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                            {item.parent_path}
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-400 shrink-0 hidden md:block">
                          {formatDate(item.mtime)}
                        </div>
                        <button
                          onClick={() => api.revealPath(item.path)}
                          title="Show in Explorer"
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        variant="danger"
        title={`Move ${selectedPaths.size} duplicate file(s) to Recycle Bin?`}
        description={`You will reclaim ${formatBytes(
          selectedBytes
        )}. All removed duplicates go safely to your Windows Recycle Bin.`}
        confirmLabel="Move Duplicates to Recycle Bin"
        loading={deleting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleCleanSelected}
      />
    </div>
  );
};
