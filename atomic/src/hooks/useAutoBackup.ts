import { useEffect } from 'react';
import { useAppStore } from '../store/appStore';

// Chờ app mở xong (nạp dữ liệu, chạy migration) rồi mới chép DB.
const START_DELAY_MS = 5000;

/** Mỗi ngày một bản: lúc mở app và lúc app đang chạy mà sang ngày mới. */
export function useAutoBackup() {
  const today = useAppStore((s) => s.today);
  const runBackup = useAppStore((s) => s.runBackup);
  const checkRestoreOutcome = useAppStore((s) => s.checkRestoreOutcome);

  useEffect(() => {
    checkRestoreOutcome().catch(() => {});
  }, [checkRestoreOutcome]);

  useEffect(() => {
    const timer = setTimeout(() => runBackup(false), START_DELAY_MS);
    return () => clearTimeout(timer);
  }, [today, runBackup]);
}
