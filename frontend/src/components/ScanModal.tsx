import React, { useState } from 'react';
import {
  HardDrive,
  FolderHeart,
  FolderPlus,
  Play,
  ShieldCheck,
  X,
  Check,
  Copy,
} from 'lucide-react';
import type { DriveInfo, UserFolder } from '../types';
import { formatBytes } from '../api';
import { FolderPickerModal } from './FolderPickerModal';

interface Props {
  open: boolean;
  drives: DriveInfo[];
  userFolders: UserFolder[];
  onClose: () => void;
  onStart: (payload: {
    roots: string[];
    name: string;
    detect_duplicates: boolean;
    dup_min_bytes: number;
  }) => Promise<void>;
}

export const ScanModal: React.FC<Props> = ({
  open,
  drives,
  userFolders,
  onClose,
  onStart,
}) => {
  const [mode, setMode] = useState<'full_pc' | 'user_folders' | 'custom'>('full_pc');
  const [selectedDrives, setSelectedDrives] = useState<string[]>(() =>
    drives.map((d) => d.path)
  );
  const [selectedUserFolders, setSelectedUserFolders] = useState<string[]>(() =>
    userFolders.map((u) => u.path)
  );
  const [customPaths, setCustomPaths] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detectDuplicates, setDetectDuplicates] = useState(true);
  const [dupMinMB, setDupMinMB] = useState(0.1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync defaults if drives loaded after mount
  React.useEffect(() => {
    if (drives.length && selectedDrives.length === 0) {
      setSelectedDrives(drives.map((d) => d.path));
    }
  }, [drives]);

  React.useEffect(() => {
    if (userFolders.length && selectedUserFolders.length === 0) {
      setSelectedUserFolders(userFolders.map((u) => u.path));
    }
  }, [userFolders]);

  if (!open) return null;

  const toggleItem = (list: string[], setList: (v: string[]) => void, val: string) => {
    setList(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const handleLaunch = async () => {
    setError(null);
    let roots: string[] = [];
    let name = 'Full PC Scan';

    if (mode === 'full_pc') {
      roots = selectedDrives;
      name =
        selectedDrives.length === drives.length
          ? 'Full PC Scan (All Drives)'
          : `Drive Scan (${selectedDrives.map((r) => r.slice(0, 2)).join(', ')})`;
    } else if (mode === 'user_folders') {
      roots = selectedUserFolders;
      name = 'User Folders Scan';
    } else {
      roots = customPaths;
      name =
        customPaths.length === 1
          ? `Folder: ${customPaths[0].split('\\').filter(Boolean).pop() || customPaths[0]}`
          : `Custom Scan (${customPaths.length} folders)`;
    }

    if (roots.length === 0) {
      setError('Please select at least one drive or folder to scan.');
      return;
    }

    setSubmitting(true);
    try {
      await onStart({
        roots,
        name,
        detect_duplicates: detectDuplicates,
        dup_min_bytes: Math.max(1024, Math.round(dupMinMB * 1024 * 1024)),
      });
      onClose();
    } catch (e: any) {
      setError(e.message || 'Could not start scan');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="w-full max-w-2xl rounded-2xl bg-[#111827] border border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-white">Start Storage Scan</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Analyze disk space, categorize files, and pinpoint exact duplicates safely.
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 overflow-y-auto space-y-5">
            {/* Scan Mode Tabs */}
            <div className="grid grid-cols-3 gap-2.5">
              {[
                {
                  id: 'full_pc' as const,
                  title: 'Full PC (Smart)',
                  sub: 'All drives, system dirs locked',
                  icon: HardDrive,
                },
                {
                  id: 'user_folders' as const,
                  title: 'User Folders',
                  sub: 'Downloads, Desktop, Docs...',
                  icon: FolderHeart,
                },
                {
                  id: 'custom' as const,
                  title: 'Custom Folders',
                  sub: 'Pick specific directories',
                  icon: FolderPlus,
                },
              ].map((m) => {
                const Icon = m.icon;
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => setMode(m.id)}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-indigo-600/15 border-indigo-500 text-white shadow-inner'
                        : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <Icon
                      className={`w-5 h-5 mb-2 ${active ? 'text-indigo-400' : 'text-slate-400'}`}
                    />
                    <div className="text-sm font-semibold">{m.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{m.sub}</div>
                  </button>
                );
              })}
            </div>

            {/* Selection Panel */}
            {mode === 'full_pc' && (
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Drives to Scan
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {drives.map((d) => {
                    const checked = selectedDrives.includes(d.path);
                    return (
                      <button
                        key={d.path}
                        onClick={() => toggleItem(selectedDrives, setSelectedDrives, d.path)}
                        className={`p-3 rounded-xl border text-left transition-all flex items-center gap-3 ${
                          checked
                            ? 'bg-slate-800/80 border-indigo-500/70'
                            : 'bg-slate-900/50 border-slate-800 opacity-65'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 ${
                            checked
                              ? 'bg-indigo-600 border-indigo-500 text-white'
                              : 'border-slate-600'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-white truncate">
                              {d.label} ({d.letter}:)
                            </span>
                            <span className="text-xs text-slate-400">{d.used_percent}% used</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden mt-1.5">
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
                          <div className="text-[11px] text-slate-400 mt-1">
                            {formatBytes(d.used_bytes)} used · {formatBytes(d.free_bytes)} free
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {mode === 'user_folders' && (
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Quick User Folders (Fast &amp; Focused)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {userFolders.map((uf) => {
                    const checked = selectedUserFolders.includes(uf.path);
                    return (
                      <button
                        key={uf.path}
                        onClick={() =>
                          toggleItem(selectedUserFolders, setSelectedUserFolders, uf.path)
                        }
                        className={`px-3 py-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                          checked
                            ? 'bg-indigo-600/15 border-indigo-500/70 text-white'
                            : 'bg-slate-900/50 border-slate-800 text-slate-400'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? 'bg-indigo-600 border-indigo-500 text-white'
                              : 'border-slate-600'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </div>
                        <span className="text-sm font-medium truncate">{uf.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {mode === 'custom' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Selected Folders
                  </span>
                  <button
                    onClick={() => setPickerOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-xs font-medium text-indigo-300 flex items-center gap-1.5"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    Browse Folder...
                  </button>
                </div>
                {customPaths.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-slate-700 text-center text-xs text-slate-400">
                    Click &ldquo;Browse Folder...&rdquo; to add one or more directories to scan.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {customPaths.map((p) => (
                      <div
                        key={p}
                        className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-mono text-slate-200 truncate">{p}</span>
                        <button
                          onClick={() => setCustomPaths(customPaths.filter((x) => x !== p))}
                          className="text-slate-400 hover:text-rose-400"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Duplicate Detection Options */}
            <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Copy className="w-4 h-4 text-indigo-400" />
                  <div>
                    <div className="text-sm font-medium text-white">
                      Exact Duplicate Detection (SHA-256)
                    </div>
                    <div className="text-xs text-slate-400">
                      Fast 3-stage matching (Size &rarr; Partial Hash &rarr; Full SHA-256)
                    </div>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectDuplicates}
                    onChange={(e) => setDetectDuplicates(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-10 h-5 bg-slate-700 rounded-full peer peer-checked:bg-indigo-600 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                </label>
              </div>
              {detectDuplicates && (
                <div className="flex items-center gap-3 pt-1 border-t border-slate-800/80 text-xs text-slate-300">
                  <span>Minimum duplicate file size:</span>
                  <select
                    value={dupMinMB}
                    onChange={(e) => setDupMinMB(Number(e.target.value))}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white"
                  >
                    <option value={0.01}>10 KB (thorough)</option>
                    <option value={0.1}>100 KB (recommended)</option>
                    <option value={1}>1 MB (faster)</option>
                    <option value={10}>10 MB (large files only)</option>
                  </select>
                </div>
              )}
            </div>

            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-2.5 text-xs text-emerald-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                <strong>Smart Safety Enabled:</strong> Windows, Program Files, and critical system
                folders are scanned for visibility but strictly locked from moving or deleting.
              </span>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
                {error}
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-slate-900/70 border-t border-slate-800 flex items-center justify-end gap-2.5">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              disabled={submitting}
              onClick={handleLaunch}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-2 shadow-lg shadow-indigo-600/25"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {submitting ? 'Starting Scan...' : 'Start Scan Now'}
            </button>
          </div>
        </div>
      </div>

      <FolderPickerModal
        open={pickerOpen}
        title="Add Folder to Scan"
        onClose={() => setPickerOpen(false)}
        onSelect={(path) => {
          if (!customPaths.includes(path)) {
            setCustomPaths([...customPaths, path]);
          }
          setPickerOpen(false);
        }}
      />
    </>
  );
};
