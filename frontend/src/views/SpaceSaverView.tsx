import React, { useEffect, useState } from 'react';
import {
  Archive,
  Trash2,
  Clock,
  Code2,
  FolderMinus,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { ScanOverview } from '../types';
import { api, formatBytes, formatDate, formatNumber } from '../api';
import { SafetyBadge } from '../components/SafetyBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface Props {
  scanId: number;
  overview: ScanOverview;
  initialBucket?: string;
  onDataChanged: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const BUCKETS = [
  {
    id: 'old_installers',
    label: 'Old Installers & ISOs',
    icon: Archive,
    desc: 'Setup executables (.exe, .msi) and disk images (.iso) older than 30 days.',
    color: 'text-orange-400',
  },
  {
    id: 'temp_bloat',
    label: 'Temp, Cache & Logs',
    icon: Trash2,
    desc: 'Temporary files, logs, crash dumps, and incomplete downloads in non-protected paths.',
    color: 'text-rose-400',
  },
  {
    id: 'stale_large',
    label: 'Large Untouched Files',
    icon: Clock,
    desc: 'Safe user files >= 100 MB not modified in 6+ months.',
    color: 'text-purple-400',
  },
  {
    id: 'dev_caches',
    label: 'Developer Caches (Advisory)',
    icon: Code2,
    desc: 'Rebuildable node_modules, __pycache__, .next, .gradle caches — review before removing.',
    color: 'text-emerald-400',
  },
  {
    id: 'empty_folders',
    label: 'Empty Folders',
    icon: FolderMinus,
    desc: 'Empty directories in user space with 0 files and 0 subfolders.',
    color: 'text-sky-400',
  },
];

export const SpaceSaverView: React.FC<Props> = ({
  scanId,
  overview,
  initialBucket = 'old_installers',
  onDataChanged,
  onNotify,
}) => {
  const [bucket, setBucket] = useState(initialBucket || 'old_installers');
  const [items, setItems] = useState<any[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Map<string, number>>(new Map());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (initialBucket) setBucket(initialBucket);
  }, [initialBucket]);

  const loadBucket = async (b: string) => {
    setLoading(true);
    setSelected(new Map());
    try {
      const res = await api.getSpaceSaverBucket(scanId, b, 200, 0);
      setItems(res.items);
      setTotalCount(res.total_count);
      setTotalBytes(res.total_bytes);
    } catch (e: any) {
      onNotify(e.message || 'Could not load space saver category', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBucket(bucket);
  }, [scanId, bucket]);

  const activeMeta = BUCKETS.find((b) => b.id === bucket) || BUCKETS[0];

  const togglePath = (path: string, size: number) => {
    const next = new Map(selected);
    if (next.has(path)) next.delete(path);
    else next.set(path, size);
    setSelected(next);
  };

  const selectableItems = items.filter((i) => i.safety_zone !== 'protected');
  const allSelected =
    selectableItems.length > 0 && selectableItems.every((i) => selected.has(i.path));

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Map());
    } else {
      const next = new Map<string, number>();
      selectableItems.forEach((i) => next.set(i.path, i.size_bytes || 0));
      setSelected(next);
    }
  };

  const selectedBytes = Array.from(selected.values()).reduce((a, b) => a + b, 0);

  const handleConfirmClean = async () => {
    setDeleting(true);
    try {
      const paths = Array.from(selected.keys());
      const res = await api.recycleBin(
        paths,
        `Space Saver cleanup (${activeMeta.label}): ${paths.length} items`
      );
      if (res.succeeded > 0) {
        onNotify(
          `Moved ${res.succeeded} item(s) (${formatBytes(res.freed_bytes)}) to Recycle Bin.`,
          'success'
        );
        setSelected(new Map());
        onDataChanged();
        await loadBucket(bucket);
      } else {
        onNotify(res.errors[0]?.error || 'No items removed', 'error');
      }
    } catch (e: any) {
      onNotify(e.message || 'Cleanup failed', 'error');
    } finally {
      setDeleting(false);
      setConfirmOpen(false);
    }
  };

  const bucketBadge = (id: string) => {
    const ins = overview.insights;
    if (id === 'old_installers') return formatBytes(ins.old_installers.total_bytes);
    if (id === 'temp_bloat') return formatBytes(ins.temp_bloat.total_bytes);
    if (id === 'stale_large') return formatBytes(ins.stale_large.total_bytes);
    if (id === 'dev_caches') return formatBytes(ins.dev_caches.total_bytes);
    return `${formatNumber(ins.empty_folders.folder_count)} dirs`;
  };

  return (
    <div className="space-y-5">
      {/* Bucket Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {BUCKETS.map((b) => {
          const Icon = b.icon;
          const active = bucket === b.id;
          return (
            <button
              key={b.id}
              onClick={() => setBucket(b.id)}
              className={`p-3.5 rounded-2xl border text-left transition-all ${
                active
                  ? 'bg-indigo-600/15 border-indigo-500 text-white'
                  : 'glass-card hover:border-slate-600 text-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`w-4 h-4 ${b.color}`} />
                <span className="text-xs font-bold text-white">{bucketBadge(b.id)}</span>
              </div>
              <div className="text-xs font-semibold mt-2 truncate">{b.label}</div>
            </button>
          );
        })}
      </div>

      {/* Active Bucket Header */}
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-white">{activeMeta.label}</h3>
          <p className="text-xs text-slate-400 mt-0.5">{activeMeta.desc}</p>
          <div className="text-xs text-slate-300 mt-2">
            Found <strong className="text-white">{formatNumber(totalCount)}</strong> item(s)
            {totalBytes > 0 && (
              <>
                {' '}
                taking <strong className="text-emerald-400">{formatBytes(totalBytes)}</strong>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {bucket === 'dev_caches' && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300">
              <AlertCircle className="w-3.5 h-3.5" />
              Rebuildable with npm/pip/cargo
            </span>
          )}
          {selected.size > 0 && (
            <button
              onClick={() => setConfirmOpen(true)}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5 shadow-lg shadow-rose-600/20"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Recycle {selected.size} {selectedBytes > 0 ? `(${formatBytes(selectedBytes)})` : ''}
            </button>
          )}
        </div>
      </div>

      {/* Items Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-sm text-slate-400">Analyzing items...</div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
            <div className="text-base font-semibold text-white">All Clear!</div>
            <p className="text-xs text-slate-400">Nothing to clean in {activeMeta.label}.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/70 text-slate-400 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="px-4 py-3 w-10">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      className="rounded border-slate-600 bg-slate-900 accent-indigo-500"
                    />
                  </th>
                  <th className="px-4 py-3">Item &amp; Location</th>
                  <th className="px-4 py-3">Safety</th>
                  {items[0]?.mtime !== undefined && <th className="px-4 py-3">Last Modified</th>}
                  <th className="px-4 py-3 text-right">Size</th>
                  <th className="px-4 py-3 text-right">Explorer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {items.map((it) => {
                  const checked = selected.has(it.path);
                  const locked = it.safety_zone === 'protected';
                  return (
                    <tr
                      key={it.path}
                      className={`hover:bg-slate-800/40 ${checked ? 'bg-rose-500/10' : ''}`}
                    >
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={checked}
                          onChange={() => togglePath(it.path, it.size_bytes || 0)}
                          className="rounded border-slate-600 bg-slate-900 accent-rose-500 disabled:opacity-30"
                        />
                      </td>
                      <td className="px-4 py-2.5 max-w-[400px]">
                        <div className="font-medium text-white truncate">{it.name}</div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {it.parent_path || it.path}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <SafetyBadge zone={it.safety_zone} />
                      </td>
                      {items[0]?.mtime !== undefined && (
                        <td className="px-4 py-2.5 text-slate-400">{formatDate(it.mtime)}</td>
                      )}
                      <td className="px-4 py-2.5 text-right font-semibold text-white">
                        {formatBytes(it.size_bytes)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => api.revealPath(it.path)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        variant="danger"
        title={`Move ${selected.size} item(s) to Recycle Bin?`}
        description={`This will move the selected ${activeMeta.label.toLowerCase()} ${
          selectedBytes > 0 ? `(${formatBytes(selectedBytes)}) ` : ''
        }to your Windows Recycle Bin.`}
        confirmLabel="Move to Recycle Bin"
        loading={deleting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmClean}
      />
    </div>
  );
};
