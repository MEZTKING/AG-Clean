import React, { useEffect, useState } from 'react';
import { Folder, HardDrive, ArrowUp, X, Check } from 'lucide-react';
import { api } from '../api';

interface Props {
  open: boolean;
  title?: string;
  initialPath?: string;
  onClose: () => void;
  onSelect: (path: string) => void;
}

export const FolderPickerModal: React.FC<Props> = ({
  open,
  title = 'Select Folder',
  initialPath = '',
  onClose,
  onSelect,
}) => {
  const [current, setCurrent] = useState(initialPath);
  const [parent, setParent] = useState<string | null>(null);
  const [entries, setEntries] = useState<{ name: string; path: string; is_drive: boolean }[]>([]);
  const [manualPath, setManualPath] = useState(initialPath);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPath = async (p: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.browseDir(p || undefined);
      setCurrent(res.current);
      setParent(res.parent);
      setEntries(res.entries);
      setManualPath(res.current);
      if (res.error) setError(res.error);
    } catch (e: any) {
      setError(e.message || 'Failed to browse folder');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadPath(initialPath);
    }
  }, [open, initialPath]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-[#111827] border border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-800 flex items-center gap-2">
          <button
            onClick={() => loadPath(parent ?? '')}
            disabled={current === ''}
            className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs flex items-center gap-1"
          >
            <ArrowUp className="w-3.5 h-3.5" />
            Up
          </button>
          <input
            type="text"
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') loadPath(manualPath);
            }}
            placeholder="Type a path like C:\Users\Name\Downloads"
            className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white font-mono focus:outline-none focus:border-indigo-500"
          />
          <button
            onClick={() => loadPath(manualPath)}
            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
          >
            Go
          </button>
        </div>

        {error && (
          <div className="px-4 py-2 bg-rose-500/10 border-b border-rose-500/20 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5 min-h-[260px]">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-400">Loading folders...</div>
          ) : entries.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">No subfolders here.</div>
          ) : (
            entries.map((entry) => (
              <button
                key={entry.path}
                onClick={() => loadPath(entry.path)}
                className="w-full px-3 py-2 rounded-lg hover:bg-slate-800/80 flex items-center gap-2.5 text-left transition-colors"
              >
                {entry.is_drive ? (
                  <HardDrive className="w-4 h-4 text-indigo-400 shrink-0" />
                ) : (
                  <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <span className="text-sm text-slate-200 truncate">{entry.name}</span>
              </button>
            ))
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900/50 flex items-center justify-between gap-3">
          <div className="text-xs text-slate-400 font-mono truncate">
            {current || 'This PC (select a drive or folder)'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              disabled={!current}
              onClick={() => {
                if (current) onSelect(current);
              }}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              Choose Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
