import { useEffect, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { IconDatabase, IconFolder } from "@tabler/icons-react";
import { useAppStore } from "../../store/appStore";
import type { BackupFile } from "../../store/slices/backupSlice";
import { useT } from "../../i18n";
import { backupErrorText, backupSize, backupWhen } from "./backupFormat";

/** Mục "Sao lưu tự động" của tab Dữ liệu. */
export default function BackupSection() {
  const t = useT();
  const { today, language, backupDir, backupFiles, backupRunning, backupError, loadBackups, runBackup, restoreBackup } =
    useAppStore();

  const [showList, setShowList] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    loadBackups().catch((e) => setError(String(e)));
  }, [loadBackups]);

  const latest = backupFiles.find((f) => f.kind === "daily");

  async function handleOpenDir() {
    setError("");
    try {
      await revealItemInDir(latest ? `${backupDir}\\${latest.name}` : backupDir);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleRestore(file: BackupFile) {
    if (!window.confirm(t.settings.backupRestoreConfirm(backupWhen(t, file.saved_at, today)))) return;
    setError("");
    setRestoring(file.name);
    try {
      // Thành công thì app khởi động lại, không có gì để làm tiếp ở đây
      await restoreBackup(file.name);
    } catch (e) {
      setRestoring(null);
      setError(t.settings.backupRestoreFailed(backupErrorText(t, String(e))));
    }
  }

  return (
    <section className="st-section">
      <div className="st-section-head">
        <span className="st-section-num">II</span>
        <h3 className="st-section-title">{t.settings.autoBackup}</h3>
      </div>

      <div className="st-row">
        <div className="st-row-text">
          <div className="st-row-label">
            {latest ? t.settings.backupLast(backupWhen(t, latest.saved_at, today)) : t.settings.backupNone}
          </div>
          <div className="st-row-desc">{t.settings.backupDesc}</div>
          {backupDir && <div className="st-row-desc st-backup-dir">{backupDir}</div>}
        </div>
      </div>

      <div className="st-btn-row">
        <button className="st-btn" onClick={() => runBackup(true)} disabled={backupRunning || restoring !== null}>
          <IconDatabase size={14} stroke={1.75} />
          {backupRunning ? t.settings.backupRunning : t.settings.backupNow}
        </button>
        <button className="st-btn" onClick={handleOpenDir} disabled={!latest}>
          <IconFolder size={14} stroke={1.75} />
          {t.settings.backupOpenDir}
        </button>
      </div>

      {backupError && <p className="st-note err">{t.settings.backupFailed(backupErrorText(t, backupError))}</p>}
      {error && <p className="st-note err">{error}</p>}

      {backupFiles.length > 0 && (
        <button className="st-add" onClick={() => setShowList(!showList)} aria-expanded={showList}>
          {showList ? t.settings.backupHideList : t.settings.backupShowList(backupFiles.length)}
        </button>
      )}
      {showList && (
        <ul className="st-backup-list">
          {backupFiles.map((file) => (
            <li key={file.name} className="st-backup">
              <span className="st-backup-when">{backupWhen(t, file.saved_at, today)}</span>
              {file.kind === "safety" && <span className="st-backup-kind">{t.settings.backupSafety}</span>}
              <span className="st-backup-size">{backupSize(file.size, language)}</span>
              <button className="st-link" onClick={() => handleRestore(file)} disabled={restoring !== null}>
                {restoring === file.name ? t.settings.backupRestoring : t.settings.backupRestore}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
