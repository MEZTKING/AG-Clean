import React, { useEffect, useState } from 'react';
import {
  FolderKanban,
  FolderPlus,
  Sparkles,
  ArrowRight,
  Folder,
  Check,
  X,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import type { ChaoticFolder, OrganizePreview, UserFolder } from '../types';
import { api, formatBytes, formatNumber } from '../api';
import { FolderPickerModal } from '../components/FolderPickerModal';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface Props {
  userFolders: UserFolder[];
  chaoticFolders: ChaoticFolder[];
  initialFolder?: string;
  onOrganized: () => void;
  onOpenHistory: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const OrganizerView: React.FC<Props> = ({
  userFolders,
  chaoticFolders,
  initialFolder,
  onOrganized,
  onOpenHistory,
  onNotify,
}) => {
  const [sourceDirs, setSourceDirs] = useState<string[]>(() => {
    if (initialFolder) return [initialFolder];
    const dl = userFolders.find((u) => u.name.toLowerCase() === 'downloads');
    return dl ? [dl.path] : [];
  });
  const [destMode, setDestMode] = useState<'in_place' | 'custom'>('in_place');
  const [customDest, setCustomDest] = useState('');
  const [strategy, setStrategy] = useState<'category' | 'category_year' | 'category_subtype'>(
    'category'
  );
  const [includeSubfolders, setIncludeSubfolders] = useState(false);
  const [minAgeDays, setMinAgeDays] = useState(0);

  const [pickerTarget, setPickerTarget] = useState<'source' | 'dest' | null>(null);
  const [preview, setPreview] = useState<OrganizePreview | null>(null);
  const [selectedMoveIdx, setSelectedMoveIdx] = useState<Set<number>>(new Set());
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [lastBatchId, setLastBatchId] = useState<number | null>(null);

  useEffect(() => {
    if (initialFolder && !sourceDirs.includes(initialFolder)) {
      setSourceDirs([initialFolder]);
      setPreview(null);
    }
  }, [initialFolder]);

  const toggleSource = (p: string) => {
    setPreview(null);
    setSourceDirs((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const handleGeneratePreview = async () => {
    if (sourceDirs.length === 0) {
      onNotify('Select at least one folder to organize.', 'error');
      return;
    }
    if (destMode === 'custom' && !customDest.trim()) {
      onNotify('Choose a destination folder or switch to In-Place mode.', 'error');
      return;
    }

    setLoadingPreview(true);
    setLastBatchId(null);
    try {
      const res = await api.previewOrganize({
        source_dirs: sourceDirs,
        destination_dir: destMode === 'custom' ? customDest.trim() : null,
        strategy,
        include_subfolders: includeSubfolders,
        min_age_days: minAgeDays,
        exclude_categories: [],
      });
      setPreview(res);
      setSelectedMoveIdx(new Set(res.moves.map((_, idx) => idx)));
      if (res.total_files === 0) {
        onNotify('No loose files need organizing with these settings!', 'info');
      }
    } catch (e: any) {
      onNotify(e.message || 'Could not generate preview', 'error');
    } finally {
      setLoadingPreview(false);
    }
  };

  const selectedMoves = preview
    ? preview.moves.filter((_, idx) => selectedMoveIdx.has(idx))
    : [];
  const selectedBytes = selectedMoves.reduce((a, m) => a + m.size_bytes, 0);

  const handleApply = async () => {
    if (!selectedMoves.length) return;
    setApplying(true);
    try {
      const label =
        sourceDirs.length === 1
          ? `Organized ${sourceDirs[0].split('\\').filter(Boolean).pop()} (${strategy})`
          : `Organized ${sourceDirs.length} folders (${strategy})`;

      const res = await api.applyOrganize({
        moves: selectedMoves.map((m) => ({
          source_path: m.source_path,
          dest_path: m.dest_path,
        })),
        description: label,
      });

      if (res.succeeded > 0) {
        setLastBatchId(res.batch_id);
        setPreview(null);
        onOrganized();
        onNotify(
          `Organized ${res.succeeded} file(s) (${formatBytes(
            res.total_bytes
          )})! You can undo anytime in History.`,
          'success'
        );
      } else {
        onNotify(res.errors[0]?.error || 'No files moved', 'error');
      }
    } catch (e: any) {
      onNotify(e.message || 'Failed to apply organization', 'error');
    } finally {
      setApplying(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Intro Banner */}
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
            <FolderKanban className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Smart Chaos Organizer</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Preview exactly where every file will move before touching disk — with 1-click Undo
              and automatic protection for code projects &amp; Windows system folders.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300">
          <ShieldCheck className="w-4 h-4" />
          Safe Dry-Run + 1-Click Undo
        </div>
      </div>

      {/* Undo Quick Banner right after applying */}
      {lastBatchId !== null && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-emerald-200">
            <Check className="w-5 h-5 text-emerald-400" />
            <span>
              Organization complete! Recorded as <strong>Batch #{lastBatchId}</strong>.
            </span>
          </div>
          <button
            onClick={onOpenHistory}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-semibold text-emerald-200 flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            View in History / Undo
          </button>
        </div>
      )}

      {/* Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Step 1: Pick Source Folders */}
        <div className="lg:col-span-6 glass-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white">1. Choose Messy Folder(s)</h3>
              <p className="text-xs text-slate-400">Pick Downloads, Desktop, or any custom folder</p>
            </div>
            <button
              onClick={() => setPickerTarget('source')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
            >
              <FolderPlus className="w-3.5 h-3.5 text-indigo-400" />
              Browse...
            </button>
          </div>

          {/* Quick-Pick User Folders */}
          <div className="flex flex-wrap gap-2">
            {userFolders.map((uf) => {
              const active = sourceDirs.includes(uf.path);
              return (
                <button
                  key={uf.path}
                  onClick={() => toggleSource(uf.path)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-all ${
                    active
                      ? 'bg-indigo-600 border-indigo-500 text-white'
                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {active && <Check className="w-3 h-3" />}
                  {uf.name}
                </button>
              );
            })}
          </div>

          {/* Detected Chaotic Folders from Scan */}
          {chaoticFolders.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                Cluttered Folders Detected in Your Scan
              </div>
              <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
                {chaoticFolders.slice(0, 6).map((cf) => {
                  const active = sourceDirs.includes(cf.path);
                  return (
                    <button
                      key={cf.path}
                      onClick={() => toggleSource(cf.path)}
                      className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition-all ${
                        active
                          ? 'bg-indigo-600/15 border-indigo-500/60 text-white'
                          : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{cf.name}</div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {cf.path}
                        </div>
                      </div>
                      <span className="text-[11px] text-amber-300 shrink-0">
                        {cf.direct_file_count} loose files · {cf.category_count} types
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Selected Sources List */}
          <div className="space-y-1.5 pt-2 border-t border-slate-800">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Selected Sources ({sourceDirs.length})
            </div>
            {sourceDirs.length === 0 ? (
              <div className="text-xs text-slate-500 py-2">No folders selected yet.</div>
            ) : (
              sourceDirs.map((p) => (
                <div
                  key={p}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-mono text-slate-200 truncate">{p}</span>
                  <button
                    onClick={() => toggleSource(p)}
                    className="text-slate-400 hover:text-rose-400"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Step 2: Organization Rules */}
        <div className="lg:col-span-6 glass-card rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-white">2. Choose Organization Style</h3>
            <p className="text-xs text-slate-400">How files should be grouped into clean folders</p>
          </div>

          <div className="space-y-2">
            {[
              {
                id: 'category' as const,
                title: 'By Category (Recommended)',
                example: 'Images/, Videos/, Documents/, Archives/, Installers/',
              },
              {
                id: 'category_year' as const,
                title: 'By Category + Year',
                example: 'Images/2025/, Documents/2026/, Videos/2024/',
              },
              {
                id: 'category_subtype' as const,
                title: 'By Category + File Type',
                example: 'Documents/PDF/, Documents/Spreadsheets/, Images/PNG Image/',
              },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setStrategy(s.id);
                  setPreview(null);
                }}
                className={`w-full p-3 rounded-xl border text-left transition-all ${
                  strategy === s.id
                    ? 'bg-indigo-600/15 border-indigo-500 text-white'
                    : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{s.title}</div>
                <div className="text-[11px] font-mono text-slate-400 mt-0.5">{s.example}</div>
              </button>
            ))}
          </div>

          {/* Destination & Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Destination</label>
              <select
                value={destMode}
                onChange={(e) => {
                  setDestMode(e.target.value as 'in_place' | 'custom');
                  setPreview(null);
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
              >
                <option value="in_place">In-Place (subfolders inside source)</option>
                <option value="custom">Move into a custom destination folder</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Only move files older than</label>
              <select
                value={minAgeDays}
                onChange={(e) => {
                  setMinAgeDays(Number(e.target.value));
                  setPreview(null);
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
              >
                <option value={0}>All files (including today)</option>
                <option value={7}>7+ days old</option>
                <option value={30}>30+ days old</option>
              </select>
            </div>
          </div>

          {destMode === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customDest}
                onChange={(e) => setCustomDest(e.target.value)}
                placeholder="e.g. D:\Organized Files"
                className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-white"
              />
              <button
                onClick={() => setPickerTarget('dest')}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
              >
                Browse
              </button>
            </div>
          )}

          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSubfolders}
              onChange={(e) => {
                setIncludeSubfolders(e.target.checked);
                setPreview(null);
              }}
              className="rounded border-slate-600 bg-slate-900 accent-indigo-500"
            />
            <span>
              Also pull files from nested subfolders (code repos &amp; system dirs are always
              skipped)
            </span>
          </label>

          <button
            disabled={loadingPreview || sourceDirs.length === 0}
            onClick={handleGeneratePreview}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25"
          >
            <Sparkles className="w-4 h-4" />
            {loadingPreview ? 'Building Dry-Run Preview...' : 'Preview Organization Plan (Dry-Run)'}
          </button>
        </div>
      </div>

      {/* Step 3: Dry-Run Preview Results */}
      {preview && (
        <div className="glass-card rounded-2xl overflow-hidden border border-indigo-500/40">
          <div className="px-5 py-4 bg-indigo-600/10 border-b border-indigo-500/20 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">
                3. Dry-Run Preview — {formatNumber(selectedMoves.length)} of{' '}
                {formatNumber(preview.total_files)} Files Selected
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Total {formatBytes(selectedBytes)} will be neatly organized into{' '}
                {preview.destination_folders.length} category folder(s). No files have been moved
                yet.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPreview(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
              >
                Discard
              </button>
              <button
                disabled={selectedMoves.length === 0}
                onClick={() => setConfirmOpen(true)}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 shadow-lg shadow-emerald-600/20"
              >
                <Check className="w-4 h-4" />
                Apply Organization ({selectedMoves.length})
              </button>
            </div>
          </div>

          {/* Visual Destination Folder Summary Pills */}
          {preview.destination_folders.length > 0 && (
            <div className="p-4 border-b border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 bg-slate-900/40">
              {preview.destination_folders.map((df) => (
                <div
                  key={df.folder}
                  className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-2.5"
                >
                  <Folder className="w-4 h-4 shrink-0" style={{ color: df.color }} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {df.display_name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {df.file_count} files · {formatBytes(df.total_bytes)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {preview.skipped_count > 0 && (
            <div className="px-5 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              Skipped {preview.skipped_count} protected, project, or filtered item(s) for safety.
            </div>
          )}

          {/* Planned Moves Table */}
          {preview.moves.length > 0 && (
            <div className="max-h-[380px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900/90 text-slate-400 uppercase tracking-wider text-[11px] sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5 w-10">
                      <input
                        type="checkbox"
                        checked={selectedMoveIdx.size === preview.moves.length}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedMoveIdx(new Set(preview.moves.map((_, i) => i)));
                          } else {
                            setSelectedMoveIdx(new Set());
                          }
                        }}
                        className="rounded border-slate-600 bg-slate-900 accent-indigo-500"
                      />
                    </th>
                    <th className="px-4 py-2.5">File</th>
                    <th className="px-4 py-2.5">Destination Folder</th>
                    <th className="px-4 py-2.5 text-right">Size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {preview.moves.slice(0, 300).map((m, idx) => {
                    const checked = selectedMoveIdx.has(idx);
                    return (
                      <tr key={m.source_path} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = new Set(selectedMoveIdx);
                              if (next.has(idx)) next.delete(idx);
                              else next.add(idx);
                              setSelectedMoveIdx(next);
                            }}
                            className="rounded border-slate-600 bg-slate-900 accent-indigo-500"
                          />
                        </td>
                        <td className="px-4 py-2 max-w-[280px]">
                          <div className="font-medium text-white truncate">{m.file_name}</div>
                          <div className="text-[10px] font-mono text-slate-500 truncate">
                            {m.source_path}
                          </div>
                        </td>
                        <td className="px-4 py-2">
                          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-800/90 text-slate-200 font-mono text-[11px]">
                            <ArrowRight className="w-3 h-3 text-indigo-400" />
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: m.category_color }}
                            />
                            {m.target_group}
                          </div>
                        </td>
                        <td className="px-4 py-2 text-right font-semibold text-slate-200">
                          {formatBytes(m.size_bytes)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {preview.moves.length > 300 && (
                <div className="px-5 py-2.5 text-center text-xs text-slate-400 bg-slate-900/50">
                  Showing first 300 of {formatNumber(preview.moves.length)} planned moves (all
                  selected files will be moved).
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <FolderPickerModal
        open={pickerTarget !== null}
        title={
          pickerTarget === 'dest' ? 'Choose Destination Folder' : 'Add Messy Folder to Organize'
        }
        onClose={() => setPickerTarget(null)}
        onSelect={(p) => {
          if (pickerTarget === 'source') {
            if (!sourceDirs.includes(p)) setSourceDirs([...sourceDirs, p]);
            setPreview(null);
          } else if (pickerTarget === 'dest') {
            setCustomDest(p);
            setPreview(null);
          }
          setPickerTarget(null);
        }}
      />

      <ConfirmDialog
        open={confirmOpen}
        variant="primary"
        title={`Organize ${selectedMoves.length} file(s) now?`}
        description={`AG Clean will move ${selectedMoves.length} file(s) (${formatBytes(
          selectedBytes
        )}) into organized category folders without overwriting any existing files. You can reverse this entire batch in 1 click from the History & Undo tab.`}
        confirmLabel="Yes, Organize Files"
        loading={applying}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleApply}
      />
    </div>
  );
};
