import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Grid2x2,
  Files,
  Copy,
  Sparkles,
  FolderKanban,
  History,
  Radar,
  HardDrive,
  ShieldCheck,
  XCircle,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import type {
  ActiveScanStatus,
  DriveInfo,
  ScanOverview,
  ScanRecord,
  UserFolder,
} from './types';
import { api, formatBytes, formatDateTime, formatNumber } from './api';
import { ScanModal } from './components/ScanModal';
import { OverviewView } from './views/OverviewView';
import { ExplorerView } from './views/ExplorerView';
import { CategoriesView } from './views/CategoriesView';
import { DuplicatesView } from './views/DuplicatesView';
import { SpaceSaverView } from './views/SpaceSaverView';
import { OrganizerView } from './views/OrganizerView';
import { HistoryView } from './views/HistoryView';

type TabId =
  | 'overview'
  | 'explorer'
  | 'categories'
  | 'duplicates'
  | 'spacesaver'
  | 'organizer'
  | 'history';

interface Toast {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

export default function App() {
  const [tab, setTab] = useState<TabId>('overview');
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [userFolders, setUserFolders] = useState<UserFolder[]>([]);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [selectedScanId, setSelectedScanId] = useState<number | null>(null);
  const [overview, setOverview] = useState<ScanOverview | null>(null);
  const [activeStatus, setActiveStatus] = useState<ActiveScanStatus | null>(null);

  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [catFilter, setCatFilter] = useState<string>('all');
  const [bucketFilter, setBucketFilter] = useState<string>('old_installers');
  const [organizeFolder, setOrganizeFolder] = useState<string | undefined>(undefined);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);

  const notify = useCallback(
    (message: string, tone: 'success' | 'error' | 'info' = 'info') => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const loadSystemAndScans = useCallback(async () => {
    try {
      const [sys, sc] = await Promise.all([api.getDrives(), api.listScans()]);
      setDrives(sys.drives);
      setUserFolders(sys.user_folders);
      setScans(sc.scans);
      setActiveStatus(sc.active_status);

      setSelectedScanId((prev) => {
        if (prev && sc.scans.some((s) => s.id === prev && s.status === 'completed')) {
          return prev;
        }
        const latestDone = sc.scans.find((s) => s.status === 'completed');
        return latestDone ? latestDone.id : null;
      });
    } catch (e: any) {
      notify(e.message || 'Could not reach AG Clean backend', 'error');
    } finally {
      setInitialLoading(false);
    }
  }, [notify]);

  const loadOverview = useCallback(
    async (scanId: number) => {
      try {
        const ov = await api.getOverview(scanId);
        setOverview(ov);
      } catch (e: any) {
        notify(e.message || 'Could not load scan overview', 'error');
      }
    },
    [notify]
  );

  useEffect(() => {
    loadSystemAndScans();
  }, [loadSystemAndScans]);

  useEffect(() => {
    if (selectedScanId !== null) {
      loadOverview(selectedScanId);
    } else {
      setOverview(null);
    }
  }, [selectedScanId, loadOverview]);

  // Poll active scan progress every 750ms while running
  useEffect(() => {
    if (!activeStatus?.active) return;
    const timer = setInterval(async () => {
      try {
        const st = await api.getScanStatus();
        setActiveStatus(st);
        if (!st.active) {
          const sc = await api.listScans();
          setScans(sc.scans);
          if (st.status === 'completed' && st.scan_id) {
            setSelectedScanId(st.scan_id);
            await loadOverview(st.scan_id);
            notify(
              `Scan finished: ${formatNumber(st.files_scanned)} files (${formatBytes(
                st.bytes_scanned
              )}) analyzed!`,
              'success'
            );
          } else if (st.status === 'failed') {
            notify(st.message || 'Scan failed', 'error');
          } else if (st.status === 'cancelled') {
            notify('Scan cancelled.', 'info');
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 750);
    return () => clearInterval(timer);
  }, [activeStatus?.active, loadOverview, notify]);

  const handleStartScan = async (payload: {
    roots: string[];
    name: string;
    detect_duplicates: boolean;
    dup_min_bytes: number;
  }) => {
    const st = await api.startScan(payload);
    setActiveStatus(st);
    notify(`Started "${payload.name}"...`, 'info');
  };

  const handleCancelScan = async () => {
    try {
      await api.cancelScan();
    } catch (e: any) {
      notify(e.message || 'Cancel failed', 'error');
    }
  };

  const handleDataChanged = useCallback(() => {
    if (selectedScanId !== null) {
      loadOverview(selectedScanId);
    }
    api.getDrives().then((sys) => setDrives(sys.drives)).catch(() => {});
  }, [selectedScanId, loadOverview]);

  const handleNavigate = (
    target: string,
    opts?: { category?: string; bucket?: string; folder?: string }
  ) => {
    if (opts?.category) setCatFilter(opts.category);
    if (opts?.bucket) setBucketFilter(opts.bucket);
    if (opts?.folder) setOrganizeFolder(opts.folder);
    setTab(target as TabId);
  };

  const completedScans = scans.filter((s) => s.status === 'completed');

  const navItems: { id: TabId; label: string; icon: any; badge?: string }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'explorer', label: 'Space Treemap', icon: Grid2x2 },
    { id: 'categories', label: 'Categories', icon: Files },
    {
      id: 'duplicates',
      label: 'Duplicates',
      icon: Copy,
      badge:
        overview && overview.insights.duplicates.group_count > 0
          ? formatBytes(overview.insights.duplicates.reclaimable_bytes, 0)
          : undefined,
    },
    {
      id: 'spacesaver',
      label: 'Space Saver',
      icon: Sparkles,
      badge:
        overview && overview.insights.quick_reclaimable_bytes > 0
          ? formatBytes(overview.insights.quick_reclaimable_bytes, 0)
          : undefined,
    },
    { id: 'organizer', label: 'Smart Organizer', icon: FolderKanban },
    { id: 'history', label: 'History & Undo', icon: History },
  ];

  return (
    <div className="min-h-screen flex bg-[#090d16] text-slate-100">
      {/* Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-800/80 bg-[#0c1220] flex flex-col sticky top-0 h-screen">
        <div className="px-5 py-5 border-b border-slate-800/80 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 via-purple-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-indigo-500/25">
            <Radar className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-white">AG Clean</div>
            <div className="text-[11px] text-slate-400">PC Space &amp; Chaos Manager</div>
          </div>
        </div>

        {/* New Scan CTA */}
        <div className="p-4">
          <button
            disabled={activeStatus?.active}
            onClick={() => setScanModalOpen(true)}
            className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 transition-all"
          >
            {activeStatus?.active ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Scanning PC...
              </>
            ) : (
              <>
                <Radar className="w-4 h-4" />
                New PC Scan
              </>
            )}
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between transition-all ${
                  active
                    ? 'bg-indigo-600/20 text-white border border-indigo-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-indigo-400' : 'text-slate-500'}`} />
                  {item.label}
                </span>
                {item.badge && (
                  <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Active Scan Selector */}
        {completedScans.length > 0 && (
          <div className="p-4 border-t border-slate-800/80 space-y-2">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
              Saved Scan Snapshot
            </label>
            <div className="flex items-center gap-1.5">
              <select
                value={selectedScanId ?? ''}
                onChange={(e) => setSelectedScanId(Number(e.target.value))}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 truncate"
              >
                {completedScans.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({formatBytes(s.total_bytes)})
                  </option>
                ))}
              </select>
              {selectedScanId && (
                <button
                  title="Delete this saved scan snapshot (does not delete any PC files)"
                  onClick={async () => {
                    try {
                      await api.deleteScan(selectedScanId);
                      notify('Removed scan snapshot.', 'info');
                      await loadSystemAndScans();
                    } catch (e: any) {
                      notify(e.message || 'Could not remove scan', 'error');
                    }
                  }}
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-500/20 border border-slate-800 text-slate-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Safety Footer */}
        <div className="px-4 py-3 border-t border-slate-800/80 bg-emerald-500/5 flex items-center gap-2 text-[11px] text-emerald-300/90">
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>Safe Mode · Recycle Bin &amp; Undo</span>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 flex flex-col">
        {/* Live Scan Progress Banner */}
        {activeStatus?.active && (
          <div className="bg-indigo-950/80 border-b border-indigo-500/40 px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <Loader2 className="w-5 h-5 text-indigo-400 animate-spin shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-white">{activeStatus.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-[11px] font-medium">
                    {activeStatus.phase.replace('_', ' ')}
                  </span>
                  <span className="text-xs text-indigo-200">{activeStatus.message}</span>
                </div>
                <div className="text-[11px] text-slate-300 mt-0.5 flex flex-wrap items-center gap-3">
                  <span>{formatNumber(activeStatus.files_scanned)} files</span>
                  <span>{formatBytes(activeStatus.bytes_scanned)}</span>
                  <span>{formatNumber(activeStatus.files_per_sec)} files/s</span>
                  <span>{activeStatus.elapsed_seconds}s</span>
                  {activeStatus.phase === 'hashing_duplicates' && activeStatus.dup_total > 0 && (
                    <span className="text-amber-300">
                      Hashing {formatNumber(activeStatus.dup_progress)} /{' '}
                      {formatNumber(activeStatus.dup_total)}
                    </span>
                  )}
                </div>
                <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                  {activeStatus.current_path}
                </div>
              </div>
            </div>
            <button
              onClick={handleCancelScan}
              className="px-3.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-xs font-semibold text-rose-300 flex items-center gap-1.5 shrink-0"
            >
              <XCircle className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>
        )}

        {/* Top Context Header */}
        <header className="px-7 py-4 border-b border-slate-800/70 flex flex-wrap items-center justify-between gap-3 bg-[#090d16]/80 backdrop-blur sticky top-0 z-20">
          <div>
            <h1 className="text-lg font-bold text-white">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
            {overview && (
              <p className="text-xs text-slate-400">
                Active snapshot: <strong className="text-slate-200">{overview.scan.name}</strong> ·{' '}
                Scanned {formatDateTime(overview.scan.finished_at || overview.scan.started_at)}
              </p>
            )}
          </div>
          {overview && (
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>
                Roots:{' '}
                <strong className="text-slate-200 font-mono">
                  {overview.scan.roots.join(', ')}
                </strong>
              </span>
            </div>
          )}
        </header>

        {/* Body */}
        <div className="flex-1 p-7 max-w-[1480px] w-full mx-auto">
          {tab === 'organizer' ? (
            <OrganizerView
              userFolders={userFolders}
              chaoticFolders={overview?.insights.chaotic_folders.folders ?? []}
              initialFolder={organizeFolder}
              onOrganized={handleDataChanged}
              onOpenHistory={() => setTab('history')}
              onNotify={notify}
            />
          ) : tab === 'history' ? (
            <HistoryView onDataChanged={handleDataChanged} onNotify={notify} />
          ) : initialLoading ? (
            <div className="py-24 text-center text-sm text-slate-400">
              Connecting to AG Clean engine...
            </div>
          ) : !overview ? (
            /* Welcome Empty State */
            <div className="max-w-3xl mx-auto py-10 space-y-6">
              <div className="glass-card rounded-3xl p-8 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-cyan-400 flex items-center justify-center mx-auto shadow-xl shadow-indigo-500/30">
                  <Radar className="w-8 h-8 text-white" />
                </div>
                <h2 className="text-2xl font-bold text-white">
                  Take Back Control of Your PC Storage
                </h2>
                <p className="text-sm text-slate-300 max-w-xl mx-auto leading-relaxed">
                  Scan your entire PC or start with your user folders to visualize what&apos;s
                  taking up space, eliminate exact duplicate files, and neatly organize your chaos
                  with safe Dry-Run previews &amp; 1-Click Undo.
                </p>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    disabled={activeStatus?.active}
                    onClick={() =>
                      handleStartScan({
                        roots: drives.map((d) => d.path),
                        name: 'Full PC Scan (All Drives)',
                        detect_duplicates: true,
                        dup_min_bytes: 100 * 1024,
                      })
                    }
                    className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-semibold text-white flex items-center gap-2 shadow-lg shadow-indigo-600/30"
                  >
                    <HardDrive className="w-4 h-4" />
                    Scan Entire PC ({drives.length} Drive{drives.length === 1 ? '' : 's'})
                  </button>
                  <button
                    disabled={activeStatus?.active || userFolders.length === 0}
                    onClick={() =>
                      handleStartScan({
                        roots: userFolders.map((u) => u.path),
                        name: 'Quick User Folders Scan',
                        detect_duplicates: true,
                        dup_min_bytes: 100 * 1024,
                      })
                    }
                    className="px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm font-semibold text-slate-100 flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    Quick Scan User Folders
                  </button>
                  <button
                    disabled={activeStatus?.active}
                    onClick={() => setScanModalOpen(true)}
                    className="px-5 py-3 rounded-xl border border-slate-700 hover:border-slate-500 text-sm font-medium text-slate-300"
                  >
                    Custom Options...
                  </button>
                </div>
              </div>

              {/* Detected Drives Preview */}
              {drives.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {drives.map((d) => (
                    <div key={d.path} className="glass-card rounded-2xl p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-white">
                          {d.label} ({d.letter}:)
                        </span>
                        <span className="text-xs text-slate-400">
                          {d.filesystem} · {d.used_percent}% used
                        </span>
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
                      <div className="flex justify-between text-xs text-slate-400 mt-2">
                        <span>{formatBytes(d.used_bytes)} used</span>
                        <span className="text-emerald-400">{formatBytes(d.free_bytes)} free</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <OverviewView
                  overview={overview}
                  drives={drives}
                  onNavigate={handleNavigate}
                  onNotify={notify}
                />
              )}
              {tab === 'explorer' && (
                <ExplorerView
                  scanId={overview.scan.id}
                  onOrganizeFolder={(folder) => handleNavigate('organizer', { folder })}
                  onDataChanged={handleDataChanged}
                  onNotify={notify}
                />
              )}
              {tab === 'categories' && (
                <CategoriesView
                  scanId={overview.scan.id}
                  categories={overview.categories}
                  initialCategory={catFilter}
                  onDataChanged={handleDataChanged}
                  onNotify={notify}
                />
              )}
              {tab === 'duplicates' && (
                <DuplicatesView
                  scanId={overview.scan.id}
                  onDataChanged={handleDataChanged}
                  onNotify={notify}
                />
              )}
              {tab === 'spacesaver' && (
                <SpaceSaverView
                  scanId={overview.scan.id}
                  overview={overview}
                  initialBucket={bucketFilter}
                  onDataChanged={handleDataChanged}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </div>
      </main>

      {/* Modals */}
      <ScanModal
        open={scanModalOpen}
        drives={drives}
        userFolders={userFolders}
        onClose={() => setScanModalOpen(false)}
        onStart={handleStartScan}
      />

      {/* Toasts */}
      <div className="fixed bottom-5 right-5 z-50 space-y-2 max-w-md">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-3 rounded-xl shadow-2xl border text-xs font-medium flex items-center gap-2.5 backdrop-blur ${
              t.tone === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
                : t.tone === 'error'
                ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
                : 'bg-slate-900/95 border-indigo-500/40 text-slate-100'
            }`}
          >
            {t.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : t.tone === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
