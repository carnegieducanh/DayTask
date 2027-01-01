import { useEffect } from 'react';
import './DeleteToast.css';
import { useAppStore } from '../store/appStore';
import { useT } from '../i18n';
import { backupErrorText } from './settings/backupFormat';

const RESTORED_VISIBLE_MS = 6000;

// Sao lưu chạy ngầm nên lỗi phải tự hiện ra, không đợi người dùng mở Cài đặt mới biết.
export default function BackupNotice() {
  const t = useT();
  const notice = useAppStore((s) => s.backupNotice);
  const running = useAppStore((s) => s.backupRunning);
  const runBackup = useAppStore((s) => s.runBackup);
  const dismiss = useAppStore((s) => s.dismissBackupNotice);

  useEffect(() => {
    if (notice?.type !== 'restored') return;
    const timer = setTimeout(dismiss, RESTORED_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);

  if (!notice) return null;

  return (
    <div className="delete-toast backup-toast" role={notice.type === 'restored' ? 'status' : 'alert'}>
      <span className="delete-toast-msg">
        {notice.type === 'restored' && t.settings.backupRestored}
        {notice.type === 'restoreFailed' && t.settings.backupRestoreFailed(backupErrorText(t, notice.error))}
        {notice.type === 'backupFailed' && t.settings.backupFailed(backupErrorText(t, notice.error))}
      </span>
      {notice.type === 'backupFailed' && (
        <button className="delete-toast-undo" onClick={() => runBackup(false)} disabled={running}>
          {t.settings.backupRetry}
        </button>
      )}
      <button className="delete-toast-undo" onClick={dismiss}>
        {t.settings.close}
      </button>
    </div>
  );
}
