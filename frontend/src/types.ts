export interface DriveInfo {
  letter: string;
  path: string;
  label: string;
  drive_type: string;
  filesystem: string;
  total_bytes: number;
  used_bytes: number;
  free_bytes: number;
  used_percent: number;
  is_system_drive: boolean;
}

export interface UserFolder {
  name: string;
  path: string;
  icon: string;
}

export interface CategoryMeta {
  id: string;
  label: string;
  folder_name: string;
  color: string;
  description: string;
}

export interface ScanRecord {
  id: number;
  name: string;
  roots: string[];
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  phase: string;
  started_at: number;
  finished_at: number | null;
  total_files: number;
  total_folders: number;
  total_bytes: number;
  duplicate_groups: number;
  duplicate_reclaimable_bytes: number;
  error_count: number;
  error_message?: string | null;
}

export interface ActiveScanStatus {
  active: boolean;
  scan_id: number | null;
  name: string;
  roots: string[];
  status: string;
  phase: string;
  files_scanned: number;
  folders_scanned: number;
  bytes_scanned: number;
  error_count: number;
  current_path: string;
  started_at: number | null;
  elapsed_seconds: number;
  files_per_sec: number;
  dup_progress: number;
  dup_total: number;
  dup_groups_found: number;
  dup_reclaimable_bytes: number;
  message: string;
}

export interface CategorySummary {
  id: string;
  label: string;
  color: string;
  description: string;
  file_count: number;
  total_bytes: number;
  percent: number;
}

export interface FileItem {
  id: number;
  path: string;
  parent_path: string;
  name: string;
  extension: string;
  category: string;
  subtype: string;
  size_bytes: number;
  mtime: number;
  safety_zone: 'safe' | 'caution' | 'protected';
}

export interface FolderNode {
  path: string;
  parent_path: string | null;
  name: string;
  total_bytes: number;
  own_bytes: number;
  file_count: number;
  direct_file_count: number;
  folder_count: number;
  dominant_category: string;
  category_mix?: Record<string, number>;
  safety_zone: 'safe' | 'caution' | 'protected';
}

export interface ChaoticFolder {
  path: string;
  name: string;
  own_bytes: number;
  direct_file_count: number;
  category_count: number;
}

export interface ScanOverview {
  scan: ScanRecord;
  summary: {
    active_files: number;
    active_bytes: number;
    total_folders: number;
    safety_zones: Record<string, { file_count: number; total_bytes: number }>;
  };
  categories: CategorySummary[];
  category_taxonomy: CategoryMeta[];
  largest_files: FileItem[];
  root_folders: FolderNode[];
  insights: {
    quick_reclaimable_bytes: number;
    health_score: number;
    duplicates: {
      group_count: number;
      redundant_files: number;
      reclaimable_bytes: number;
    };
    old_installers: { file_count: number; total_bytes: number };
    temp_bloat: { file_count: number; total_bytes: number };
    stale_large: { file_count: number; total_bytes: number };
    chaotic_folders: { folder_count: number; folders: ChaoticFolder[] };
    dev_caches: { folder_count: number; total_bytes: number };
    empty_folders: { folder_count: number };
  };
}

export interface TreeResponse {
  current: FolderNode;
  breadcrumbs: { name: string; path: string }[];
  child_folders: FolderNode[];
  direct_files: FileItem[];
}

export interface DuplicateItem {
  id: number;
  group_id: number;
  file_id: number;
  path: string;
  name: string;
  parent_path: string;
  mtime: number;
  safety_zone: 'safe' | 'caution' | 'protected';
  is_recommended_keep: number;
}

export interface DuplicateGroup {
  id: number;
  sha256: string;
  file_size: number;
  file_count: number;
  reclaimable_bytes: number;
  category: string;
  sample_name: string;
  items: DuplicateItem[];
}

export interface OrganizeMove {
  source_path: string;
  dest_path: string;
  file_name: string;
  category: string;
  category_label: string;
  category_color: string;
  subtype: string;
  size_bytes: number;
  mtime: number;
  target_group: string;
}

export interface OrganizePreview {
  strategy: string;
  source_dirs: string[];
  destination_dir: string | null;
  total_files: number;
  total_bytes: number;
  destination_folders: {
    folder: string;
    display_name: string;
    category: string;
    category_label: string;
    color: string;
    file_count: number;
    total_bytes: number;
  }[];
  moves: OrganizeMove[];
  skipped_count: number;
  skipped: { path: string; reason: string }[];
}

export interface ActionBatch {
  id: number;
  action_type: 'organize' | 'recycle_bin' | 'empty_folders';
  description: string;
  created_at: number;
  item_count: number;
  total_bytes: number;
  status: 'completed' | 'partial' | 'undone' | 'failed';
  undone_at: number | null;
}

export interface ActionBatchItem {
  id: number;
  source_path: string;
  dest_path: string | null;
  size_bytes: number;
  status: string;
  error: string | null;
}
