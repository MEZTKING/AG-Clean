import React, { useEffect, useState } from 'react';
import {
  History,
  RotateCcw,
  Trash2,
  FolderKanban,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import type { ActionBatch, ActionBatchItem } from '../types';
import { api, formatBytes, formatDateTime } from '../api';

interface Props {
  onDataChanged: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const HistoryView: React.FC<Props> = ({ onDataChanged, onNotify }) => {
  const [batches, setBatches] = useState<ActionBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [batchItems, setBatchItems] = useState<Record<number, ActionBatchItem[]>>({});
  const [undoingId, setUndoingId] = useState<number | null>(null);

  const loadBatches = async () => {
    setLoading(true);
    try {
      const res = await api.listBatches();
      setBatches(res.batches);
    } catch (e: any) {
      onNotify(e.message || 'Could not load action history', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBatches();
  }, []);

  const toggleExpand = async (id: number) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (!batchItems[id]) {
      try {
        const res = await api.getBatchItems(id);
        setBatchItems((prev) => ({ ...prev, [id]: res.items }));
      } catch (e: any) {
        onNotify(e.message || 'Could not load batch details', 'error');
      }
    }
  };

  const handleUndo = async (id: number) => {
    setUndoingId(id);
    try {
      const res = await api.undoBatch(id);
      onNotify(
        `Restored ${res.restored} file(s) back to their exact original locations!`,
        res.failed > 0 ? 'info' : 'success'
      );
      onDataChanged();
      await loadBatches();
      // Refresh expanded items if open
      const updated = await api.getBatchItems(id);
      setBatchItems((prev) => ({ ...prev, [id]: updated.items }));
    } catch (e: any) {
      onNotify(e.message || 'Undo failed', 'error');
    } finally {
      setUndoingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="glass-card rounded-2xl p-5 flex items-center gap-4">
        <div className="p-3 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
          <History className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-white">Action History &amp; 1-Click Undo</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Every file organization and Recycle Bin cleanup is logged here. Reverse any organization
            batch in one click; deleted files can also be restored from the Windows Recycle Bin.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
          Loading history...
        </div>
      ) : batches.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-slate-500 mx-auto" />
          <div className="text-base font-semibold text-white">No Actions Recorded Yet</div>
          <p className="text-xs text-slate-400">
            When you organize folders or clean duplicates, your full reversible audit trail appears
            here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {batches.map((b) => {
            const expanded = expandedId === b.id;
            const items = batchItems[b.id] || [];
            const canUndo = b.action_type === 'organize' && b.status !== 'undone';

            return (
              <div key={b.id} className="glass-card rounded-2xl overflow-hidden">
                <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                  <button
                    onClick={() => toggleExpand(b.id)}
                    className="flex items-center gap-3 text-left min-w-0 flex-1"
                  >
                    {expanded ? (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <div
                      className={`p-2 rounded-xl shrink-0 ${
                        b.action_type === 'organize'
                          ? 'bg-indigo-500/15 text-indigo-400'
                          : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {b.action_type === 'organize' ? (
                        <FolderKanban className="w-4 h-4" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-white truncate">
                          {b.description}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                            b.status === 'undone'
                              ? 'bg-slate-700 text-slate-300'
                              : b.status === 'completed'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {b.status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Batch #{b.id} · {formatDateTime(b.created_at)} · {b.item_count} item(s) ·{' '}
                        {formatBytes(b.total_bytes)}
                        {b.undone_at && ` · Undone ${formatDateTime(b.undone_at)}`}
                      </div>
                    </div>
                  </button>

                  {canUndo && (
                    <button
                      disabled={undoingId === b.id}
                      onClick={() => handleUndo(b.id)}
                      className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {undoingId === b.id ? 'Undoing...' : 'Undo Batch'}
                    </button>
                  )}
                </div>

                {expanded && (
                  <div className="border-t border-slate-800 bg-slate-950/50 max-h-[280px] overflow-y-auto divide-y divide-slate-800/50">
                    {items.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        Loading batch items...
                      </div>
                    ) : (
                      items.map((it) => (
                        <div
                          key={it.id}
                          className="px-5 py-2.5 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="text-slate-300 truncate">{it.source_path}</span>
                            {it.dest_path && (
                              <>
                                <ArrowRight className="w-3 h-3 text-indigo-400 shrink-0" />
                                <span className="text-indigo-300 truncate">{it.dest_path}</span>
                              </>
                            )}
                          </div>
                          <span className="text-slate-400 shrink-0">
                            {formatBytes(it.size_bytes)} · {it.status}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
