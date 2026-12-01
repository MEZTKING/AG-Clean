import type {
  ActionBatch,
  ActionBatchItem,
  ActiveScanStatus,
  CategoryMeta,
  DriveInfo,
  DuplicateGroup,
  FileItem,
  OrganizePreview,
  ScanOverview,
  ScanRecord,
  TreeResponse,
  UserFolder,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data.detail || detail;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return res.json();
}

export const api = {
  getDrives: () =>
    request<{
      drives: DriveInfo[];
      user_folders: UserFolder[];
      categories: CategoryMeta[];
    }>('/api/system/drives'),

  browseDir: (path?: string) =>
    request<{
      current: string;
      parent: string | null;
      entries: { name: string; path: string; is_drive: boolean }[];
      error?: string;
    }>(`/api/fs/browse${path ? `?path=${encodeURIComponent(path)}` : ''}`),

  revealPath: (path: string) =>
    request<{ ok: boolean }>('/api/fs/reveal', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),

  listScans: () =>
    request<{ scans: ScanRecord[]; active_status: ActiveScanStatus }>('/api/scans'),

  getScanStatus: () => request<ActiveScanStatus>('/api/scans/status'),

  startScan: (payload: {
    roots: string[];
    name: string;
    detect_duplicates: boolean;
    dup_min_bytes: number;
  }) =>
    request<ActiveScanStatus>('/api/scans/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelScan: () =>
    request<{ cancelled: boolean; status: ActiveScanStatus }>('/api/scans/cancel', {
      method: 'POST',
    }),

  deleteScan: (scanId: number) =>
    request<{ deleted: boolean }>(`/api/scans/${scanId}`, { method: 'DELETE' }),

  getOverview: (scanId: number) =>
    request<ScanOverview>(`/api/scans/${scanId}/overview`),

  getTree: (scanId: number, path?: string) =>
    request<TreeResponse>(
      `/api/scans/${scanId}/tree${path ? `?path=${encodeURIComponent(path)}` : ''}`
    ),

  queryFiles: (
    scanId: number,
    params: {
      category?: string;
      extension?: string;
      safety_zone?: string;
      search?: string;
      min_bytes?: number;
      sort_by?: string;
      sort_dir?: string;
      limit?: number;
      offset?: number;
    }
  ) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return request<{
      total_count: number;
      total_bytes: number;
      items: FileItem[];
      top_extensions: { extension: string; cnt: number; bytes: number }[];
    }>(`/api/scans/${scanId}/files?${qs.toString()}`);
  },

  queryDuplicates: (
    scanId: number,
    params: {
      category?: string;
      search?: string;
      min_bytes?: number;
      limit?: number;
      offset?: number;
    }
  ) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return request<{
      group_count: number;
      reclaimable_bytes: number;
      redundant_files: number;
      groups: DuplicateGroup[];
    }>(`/api/scans/${scanId}/duplicates?${qs.toString()}`);
  },

  getSpaceSaverBucket: (scanId: number, bucket: string, limit = 150, offset = 0) =>
    request<{
      bucket: string;
      kind: 'files' | 'folders';
      total_count: number;
      total_bytes: number;
      items: any[];
    }>(`/api/scans/${scanId}/space-saver/${bucket}?limit=${limit}&offset=${offset}`),

  previewOrganize: (payload: {
    source_dirs: string[];
    destination_dir?: string | null;
    strategy: string;
    include_subfolders: boolean;
    min_age_days: number;
    exclude_categories: string[];
  }) =>
    request<OrganizePreview>('/api/organize/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  applyOrganize: (payload: {
    moves: { source_path: string; dest_path: string }[];
    description: string;
  }) =>
    request<{
      batch_id: number;
      status: string;
      succeeded: number;
      failed: number;
      total_bytes: number;
      errors: { source_path: string; error: string }[];
    }>('/api/organize/apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  recycleBin: (paths: string[], description: string) =>
    request<{
      batch_id: number;
      status: string;
      succeeded: number;
      failed: number;
      freed_bytes: number;
      errors: { source_path: string; error: string }[];
    }>('/api/actions/recycle-bin', {
      method: 'POST',
      body: JSON.stringify({ paths, description }),
    }),

  listBatches: () => request<{ batches: ActionBatch[] }>('/api/actions/batches'),

  getBatchItems: (batchId: number) =>
    request<{ batch_id: number; items: ActionBatchItem[] }>(
      `/api/actions/batches/${batchId}/items`
    ),

  undoBatch: (batchId: number) =>
    request<{
      batch_id: number;
      status: string;
      restored: number;
      failed: number;
      errors: { path: string; error: string }[];
    }>(`/api/actions/batches/${batchId}/undo`, { method: 'POST' }),
};

export function formatBytes(bytes: number | null | undefined, decimals = 1): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const val = bytes / Math.pow(k, i);
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val.toFixed(decimals)} ${sizes[i]}`;
}

export function formatDate(epochSeconds: number | null | undefined): string {
  if (!epochSeconds) return '—';
  const d = new Date(epochSeconds * 1000);
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(epochSeconds: number | null | undefined): string {
  if (!epochSeconds) return '—';
  const d = new Date(epochSeconds * 1000);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatNumber(n: number | null | undefined): string {
  return (n ?? 0).toLocaleString();
}

export const CATEGORY_COLORS: Record<string, string> = {
  videos: '#8b5cf6',
  images: '#ec4899',
  audio: '#14b8a6',
  documents: '#3b82f6',
  archives: '#f59e0b',
  installers: '#f97316',
  code: '#10b981',
  design: '#d946ef',
  databases: '#06b6d4',
  temp: '#ef4444',
  system: '#64748b',
  other: '#94a3b8',
};

export const CATEGORY_LABELS: Record<string, string> = {
  videos: 'Videos',
  images: 'Images & Photos',
  audio: 'Audio & Music',
  documents: 'Documents',
  archives: 'Archives',
  installers: 'Installers & ISOs',
  code: 'Code & Projects',
  design: '3D, Design & Fonts',
  databases: 'Databases & Backups',
  temp: 'Temp, Cache & Logs',
  system: 'System & Apps',
  other: 'Other Files',
};
