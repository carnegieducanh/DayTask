import type { StateCreator } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { format } from 'date-fns';
import { isTauri } from '../mockDb';
import type { AppState } from '../appStore';

// Phần ghi file nằm ở src-tauri/src/backup.rs.

export interface BackupFile {
  name: string;
  /** safety = dữ liệu được cất ngay trước một lần khôi phục. */
  kind: 'daily' | 'safety';
  saved_at: number;
  size: number;
}

interface BackupList {
  dir: string;
  files: BackupFile[];
}

/** Thông báo nổi: lỗi thì ở lại tới khi đóng, khôi phục xong thì tự ẩn. */
export type BackupNotice =
  | { type: 'backupFailed'; error: string }
  | { type: 'restoreFailed'; error: string }
  | { type: 'restored' };

export interface BackupSlice {
  backupDir: string;
  /** Mới nhất trước. */
  backupFiles: BackupFile[];
  backupRunning: boolean;
  /** Lỗi của lần sao lưu gần nhất, null = ổn. */
  backupError: string | null;
  backupNotice: BackupNotice | null;

  loadBackups: () => Promise<void>;
  /** Sao lưu hôm nay; đã có bản của hôm nay thì chỉ làm lại khi `force`. */
  runBackup: (force: boolean) => Promise<void>;
  /** Đưa dữ liệu về bản `name` rồi khởi động lại app. Ném lỗi nếu không chuẩn bị được. */
  restoreBackup: (name: string) => Promise<void>;
  /** Hỏi kết quả khôi phục của lần mở app này. */
  checkRestoreOutcome: () => Promise<void>;
  dismissBackupNotice: () => void;
}

export const createBackupSlice: StateCreator<AppState, [], [], BackupSlice> = (set, get) => ({
  backupDir: '',
  backupFiles: [],
  backupRunning: false,
  backupError: null,
  backupNotice: null,

  loadBackups: async () => {
    if (!isTauri()) return;
    const { dir, files } = await invoke<BackupList>('backup_list');
    set({ backupDir: dir, backupFiles: files });
  },

  runBackup: async (force) => {
    if (!isTauri() || get().backupRunning) return;
    set({ backupRunning: true });
    try {
      const { dir, files } = await invoke<BackupList>('backup_now', { date: get().today, force });
      const failedBefore = get().backupNotice?.type === 'backupFailed';
      set({ backupDir: dir, backupFiles: files, backupError: null, ...(failedBefore ? { backupNotice: null } : {}) });
    } catch (e) {
      const error = String(e);
      // Bấm tay thì lỗi đã hiện ngay trong Cài đặt, chỉ lần chạy ngầm mới cần thông báo nổi
      set({ backupError: error, ...(force ? {} : { backupNotice: { type: 'backupFailed', error } }) });
    } finally {
      set({ backupRunning: false });
    }
  },

  restoreBackup: async (name) => {
    await invoke('backup_restore', { name, stamp: format(new Date(), 'yyyy-MM-dd-HHmmss') });
  },

  checkRestoreOutcome: async () => {
    if (!isTauri()) return;
    const outcome = await invoke<{ error: string | null } | null>('backup_restore_outcome');
    if (!outcome) return;
    set({ backupNotice: outcome.error ? { type: 'restoreFailed', error: outcome.error } : { type: 'restored' } });
  },

  dismissBackupNotice: () => set({ backupNotice: null }),
});
