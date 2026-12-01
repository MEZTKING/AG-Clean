import React, { useEffect, useState } from 'react';
import {
  Search,
  Trash2,
  FolderOpen,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
} from 'lucide-react';
import type { CategorySummary, FileItem } from '../types';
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
  categories: CategorySummary[];
  initialCategory?: string;
  onDataChanged: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const CategoriesView: React.FC<Props> = ({
  scanId,
  categories,
  initialCategory = 'all',
  onDataChanged,
  onNotify,
}) => {
  const [category, setCategory] = useState(initialCategory);
  const [extension, setExtension] = useState('');
  const [safetyZone, setSafetyZone] = useState('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState('size_bytes');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const pageSize = 75;

  const [items, setItems] = useState<FileItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [topExts, setTopExts] = useState<{ extension: string; cnt: number; bytes: number }[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setCategory(initialCategory || 'all');
    setExtension('');
    setPage(0);
  }, [initialCategory]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const fetchFiles = async () => {
    setLoading(true);
    try {
      const res = await api.queryFiles(scanId, {
        category: category === 'all' ? undefined : category,
        extension: extension || undefined,
        safety_zone: safetyZone === 'all' ? undefined : safetyZone,
        search: debouncedSearch || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
        limit: pageSize,
        offset: page * pageSize,
      });
      setItems(res.items);
      setTotalCount(res.total_count);
      setTotalBytes(res.total_bytes);
      setTopExts(res.top_extensions);
    } catch (e: any) {
      onNotify(e.message || 'Failed to query files', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFiles();
  }, [scanId, category, extension, safetyZone, debouncedSearch, sortBy, sortDir, page]);

  const toggleSelect = (p: string) => {
    const next = new Set(selectedPaths);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    setSelectedPaths(next);
  };

  const selectableOnPage = items.filter((i) => i.safety_zone !== 'protected');
  const allPageSelected =
    selectableOnPage.length > 0 && selectableOnPage.every((i) => selectedPaths.has(i.path));

  const toggleAllOnPage = () => {
    const next = new Set(selectedPaths);
    if (allPageSelected) {
      selectableOnPage.forEach((i) => next.delete(i.path));
    } else {
      selectableOnPage.forEach((i) => next.add(i.path));
    }
    setSelectedPaths(next);
  };

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir(sortDir === 'desc' ? 'asc' : 'desc');
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
    setPage(0);
  };

  const handleDeleteSelected = async () => {
    setDeleting(true);
    try {
      const paths = Array.from(selectedPaths);
      const res = await api.recycleBin(
        paths,
        `Cleaned ${paths.length} files from Category Browser`
      );
      if (res.succeeded > 0) {
        onNotify(
          `Moved ${res.succeeded} file(s) (${formatBytes(res.freed_bytes)}) to Recycle Bin.`,
          'success'
        );
        setSelectedPaths(new Set());
        onDataChanged();
        await fetchFiles();
      } else {
        onNotify(res.errors[0]?.error || 'No files could be removed', 'error');
      }
    } catch (e: any) {
      onNotify(e.message || 'Delete failed', 'error');
    } finally {
      setDeleting(false);
      setConfirmOpen(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div className="space-y-5">
      {/* Category Pills */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => {
            setCategory('all');
            setExtension('');
            setPage(0);
          }}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
            category === 'all'
              ? 'bg-indigo-600 border-indigo-500 text-white'
              : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
          }`}
        >
          All Categories
        </button>
        {categories.map((c) => {
          const active = category === c.id;
          return (
            <button
              key={c.id}
              onClick={() => {
                setCategory(c.id);
                setExtension('');
                setPage(0);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-2 transition-all ${
                active
                  ? 'bg-slate-800 border-indigo-400 text-white'
                  : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: c.color }}
              />
              <span>{c.label}</span>
              <span className="text-[11px] text-slate-400">{formatBytes(c.total_bytes)}</span>
            </button>
          );
        })}
      </div>

      {/* Filters Bar */}
      <div className="glass-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename or path..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <select
            value={safetyZone}
            onChange={(e) => {
              setSafetyZone(e.target.value);
              setPage(0);
            }}
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-slate-200"
          >
            <option value="all">All Safety Zones</option>
            <option value="safe">Safe User Space Only</option>
            <option value="caution">Caution (AppData / Dev)</option>
            <option value="protected">Protected System Only</option>
          </select>

          {selectedPaths.size > 0 && (
            <button
              onClick={() => setConfirmOpen(true)}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5 shadow-lg shadow-rose-600/20"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Recycle Bin ({selectedPaths.size})
            </button>
          )}
        </div>

        {/* Top Extensions Quick Filter */}
        {topExts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/80">
            <span className="text-[11px] text-slate-400 mr-1">Top types:</span>
            {extension && (
              <button
                onClick={() => {
                  setExtension('');
                  setPage(0);
                }}
                className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[11px] font-medium"
              >
                Clear ({extension}) &times;
              </button>
            )}
            {topExts.map((ex) => (
              <button
                key={ex.extension}
                onClick={() => {
                  setExtension(extension === ex.extension ? '' : ex.extension);
                  setPage(0);
                }}
                className={`px-2 py-0.5 rounded-md text-[11px] font-mono transition-colors ${
                  extension === ex.extension
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {ex.extension} ({formatBytes(ex.bytes)})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span>
            Showing <strong className="text-white">{formatNumber(totalCount)}</strong> matching
            files · Total <strong className="text-white">{formatBytes(totalBytes)}</strong>
          </span>
          <span>
            Page {page + 1} of {totalPages}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900/70 text-slate-400 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleAllOnPage}
                    className="rounded border-slate-600 bg-slate-900 accent-indigo-500"
                  />
                </th>
                <th className="px-4 py-3">
                  <button
                    onClick={() => handleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-white"
                  >
                    File <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Safety</th>
                <th className="px-4 py-3">
                  <button
                    onClick={() => handleSort('mtime')}
                    className="inline-flex items-center gap-1 hover:text-white"
                  >
                    Modified <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-3 text-right">
                  <button
                    onClick={() => handleSort('size_bytes')}
                    className="inline-flex items-center gap-1 hover:text-white"
                  >
                    Size <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-3 text-right">Explorer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    Loading files...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    No files match your filters.
                  </td>
                </tr>
              ) : (
                items.map((f) => {
                  const locked = f.safety_zone === 'protected';
                  const checked = selectedPaths.has(f.path);
                  return (
                    <tr
                      key={f.id}
                      className={`hover:bg-slate-800/40 transition-colors ${
                        checked ? 'bg-indigo-600/10' : ''
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={checked}
                          onChange={() => toggleSelect(f.path)}
                          className="rounded border-slate-600 bg-slate-900 accent-indigo-500 disabled:opacity-30"
                        />
                      </td>
                      <td className="px-4 py-2.5 max-w-[340px]">
                        <div className="font-medium text-white truncate">{f.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">
                          {f.parent_path}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: CATEGORY_COLORS[f.category] || '#94a3b8' }}
                          />
                          {CATEGORY_LABELS[f.category] || f.category}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <SafetyBadge zone={f.safety_zone} />
                      </td>
                      <td className="px-4 py-2.5 text-slate-400">{formatDate(f.mtime)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-white">
                        {formatBytes(f.size_bytes)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => api.revealPath(f.path)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                          title="Show in Windows Explorer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between">
          <button
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Previous
          </button>
          <span className="text-xs text-slate-400">
            Page {page + 1} / {totalPages}
          </span>
          <button
            disabled={page + 1 >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 flex items-center gap-1"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        variant="danger"
        title={`Move ${selectedPaths.size} file(s) to Recycle Bin?`}
        description="Selected non-protected files will be safely sent to your Windows Recycle Bin."
        confirmLabel="Move to Recycle Bin"
        loading={deleting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleDeleteSelected}
      />
    </div>
  );
};
