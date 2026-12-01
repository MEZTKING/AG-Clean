import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Folder,
  FileText,
  Home,
  FolderOpen,
  FolderKanban,
  Trash2,
  ArrowUp,
} from 'lucide-react';
import type { TreeResponse } from '../types';
import {
  api,
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  formatBytes,
  formatDate,
  formatNumber,
} from '../api';
import { SquarifiedTreemap, type TreemapItem } from '../components/SquarifiedTreemap';
import { SafetyBadge } from '../components/SafetyBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface Props {
  scanId: number;
  onOrganizeFolder: (folderPath: string) => void;
  onDataChanged: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const ExplorerView: React.FC<Props> = ({
  scanId,
  onOrganizeFolder,
  onDataChanged,
  onNotify,
}) => {
  const [currentPath, setCurrentPath] = useState<string>('');
  const [tree, setTree] = useState<TreeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<{ path: string; name: string; size: number } | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  const loadTree = async (path: string) => {
    setLoading(true);
    try {
      const res = await api.getTree(scanId, path || undefined);
      setTree(res);
      setCurrentPath(path);
    } catch (e: any) {
      onNotify(e.message || 'Could not load folder tree', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTree('');
  }, [scanId]);

  const treemapItems = useMemo<TreemapItem[]>(() => {
    if (!tree) return [];
    const folders: TreemapItem[] = tree.child_folders.map((f) => ({
      id: `dir:${f.path}`,
      name: f.name,
      path: f.path,
      size: f.total_bytes,
      kind: 'folder',
      category: f.dominant_category,
      fileCount: f.file_count,
      safetyZone: f.safety_zone,
    }));
    const files: TreemapItem[] = tree.direct_files.slice(0, 30).map((f) => ({
      id: `file:${f.id}`,
      name: f.name,
      path: f.path,
      size: f.size_bytes,
      kind: 'file',
      category: f.category,
      safetyZone: f.safety_zone,
    }));
    return [...folders, ...files].sort((a, b) => b.size - a.size);
  }, [tree]);

  const handleReveal = async (p: string) => {
    try {
      await api.revealPath(p);
    } catch (e: any) {
      onNotify(e.message || 'Could not open Explorer', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.recycleBin(
        [deleteTarget.path],
        `Deleted ${deleteTarget.name} from Space Explorer`
      );
      if (res.succeeded > 0) {
        onNotify(`Moved "${deleteTarget.name}" to Windows Recycle Bin.`, 'success');
        onDataChanged();
        await loadTree(currentPath);
      } else {
        onNotify(res.errors[0]?.error || 'Could not delete item', 'error');
      }
    } catch (e: any) {
      onNotify(e.message || 'Recycle Bin action failed', 'error');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Breadcrumb & Actions Header */}
      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <button
            onClick={() => loadTree('')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
              currentPath === ''
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-800/80 text-slate-300 hover:text-white'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            All Locations
          </button>

          {tree?.breadcrumbs.map((bc, idx) => {
            const isLast = idx === tree.breadcrumbs.length - 1;
            return (
              <React.Fragment key={bc.path}>
                <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <button
                  onClick={() => loadTree(bc.path)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium truncate max-w-[200px] transition-colors ${
                    isLast
                      ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40'
                      : 'bg-slate-800/70 text-slate-300 hover:text-white'
                  }`}
                >
                  {bc.name}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {tree && currentPath && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => loadTree(tree.current.parent_path || '')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              Up
            </button>
            <button
              onClick={() => handleReveal(currentPath)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Explorer
            </button>
            {tree.current.safety_zone !== 'protected' && (
              <button
                onClick={() => onOrganizeFolder(currentPath)}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <FolderKanban className="w-3.5 h-3.5" />
                Organize Folder
              </button>
            )}
          </div>
        )}
      </div>

      {/* Visual Squarified Treemap */}
      <div className="glass-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-base font-semibold text-white">
              Interactive Storage Treemap — {tree?.current.name || 'Loading...'}
            </h3>
            <p className="text-xs text-slate-400">
              {tree
                ? `${formatBytes(tree.current.total_bytes)} total · ${formatNumber(
                    tree.current.file_count
                  )} files · Tile area is proportional to disk space`
                : 'Loading folder breakdown...'}
            </p>
          </div>
          {tree && <SafetyBadge zone={tree.current.safety_zone} />}
        </div>

        {loading ? (
          <div className="h-[390px] rounded-xl bg-slate-900/50 animate-pulse flex items-center justify-center text-slate-400 text-sm">
            Loading treemap...
          </div>
        ) : (
          <SquarifiedTreemap
            items={treemapItems}
            totalBytes={tree?.current.total_bytes || 0}
            onDrillDown={(p) => loadTree(p)}
            onReveal={handleReveal}
          />
        )}
      </div>

      {/* Subfolders & Direct Files Table */}
      {tree && (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <span className="text-sm font-semibold text-white">
              Contents ({tree.child_folders.length} folders, {tree.direct_files.length} direct files
              shown)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/70 text-slate-400 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="px-5 py-3">Name</th>
                  <th className="px-4 py-3">Share</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Safety</th>
                  <th className="px-4 py-3 text-right">Size</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {tree.child_folders.map((folder) => {
                  const pct =
                    tree.current.total_bytes > 0
                      ? (folder.total_bytes / tree.current.total_bytes) * 100
                      : 0;
                  return (
                    <tr
                      key={folder.path}
                      className="hover:bg-slate-800/50 transition-colors cursor-pointer"
                      onClick={() => loadTree(folder.path)}
                    >
                      <td className="px-5 py-3 max-w-[340px]">
                        <div className="flex items-center gap-2.5">
                          <Folder
                            className="w-4 h-4 shrink-0"
                            style={{
                              color: CATEGORY_COLORS[folder.dominant_category] || '#f59e0b',
                            }}
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-white truncate">{folder.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {formatNumber(folder.file_count)} files · {folder.folder_count}{' '}
                              subfolders
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 w-36">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-slate-900 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.max(1, pct)}%`,
                                backgroundColor:
                                  CATEGORY_COLORS[folder.dominant_category] || '#6366f1',
                              }}
                            />
                          </div>
                          <span className="text-[11px] text-slate-400 w-9 text-right">
                            {pct.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {CATEGORY_LABELS[folder.dominant_category] || folder.dominant_category}
                      </td>
                      <td className="px-4 py-3">
                        <SafetyBadge zone={folder.safety_zone} />
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-white">
                        {formatBytes(folder.total_bytes)}
                      </td>
                      <td
                        className="px-5 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleReveal(folder.path)}
                            title="Open in Windows Explorer"
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                          {folder.safety_zone !== 'protected' && (
                            <button
                              onClick={() => onOrganizeFolder(folder.path)}
                              title="Organize this folder"
                              className="p-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300"
                            >
                              <FolderKanban className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {tree.direct_files.map((file) => {
                  const pct =
                    tree.current.total_bytes > 0
                      ? (file.size_bytes / tree.current.total_bytes) * 100
                      : 0;
                  return (
                    <tr key={file.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="px-5 py-2.5 max-w-[340px]">
                        <div className="flex items-center gap-2.5">
                          <FileText
                            className="w-4 h-4 shrink-0"
                            style={{ color: CATEGORY_COLORS[file.category] || '#94a3b8' }}
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-200 truncate">{file.name}</div>
                            <div className="text-[11px] text-slate-500">
                              Modified {formatDate(file.mtime)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 w-36">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-slate-900 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.max(1, pct)}%`,
                                backgroundColor: CATEGORY_COLORS[file.category] || '#94a3b8',
                              }}
                            />
                          </div>
                          <span className="text-[11px] text-slate-400 w-9 text-right">
                            {pct.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{file.subtype}</td>
                      <td className="px-4 py-2.5">
                        <SafetyBadge zone={file.safety_zone} />
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-white">
                        {formatBytes(file.size_bytes)}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleReveal(file.path)}
                            title="Show in Explorer"
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                          {file.safety_zone !== 'protected' && (
                            <button
                              onClick={() =>
                                setDeleteTarget({
                                  path: file.path,
                                  name: file.name,
                                  size: file.size_bytes,
                                })
                              }
                              title="Send to Windows Recycle Bin"
                              className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        variant="danger"
        title={`Send "${deleteTarget?.name}" to Recycle Bin?`}
        description={`This will move the file (${formatBytes(
          deleteTarget?.size
        )}) to your Windows Recycle Bin so you can restore it anytime if needed.`}
        confirmLabel="Move to Recycle Bin"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
