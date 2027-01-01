import { addDays, format } from 'date-fns';
import type { useT } from '../../i18n';

type Strings = ReturnType<typeof useT>;

/** Lỗi của backup.rs (mã riêng, hoặc nguyên văn từ Windows / SQLite) → câu dễ hiểu. */
export function backupErrorText(t: Strings, error: string): string {
  if (/disk is full|os error (112|39)\b/.test(error)) return t.settings.backupErrors.full;
  if (/os error 5\b/.test(error)) return t.settings.backupErrors.denied;
  const known: Record<string, string> = t.settings.backupErrors;
  return known[error] ?? error;
}

/** "hôm nay 08:02", "hôm qua 23:10", "28/12/2026 22:10". */
export function backupWhen(t: Strings, savedAt: number, today: string): string {
  const at = new Date(savedAt);
  const day = format(at, 'yyyy-MM-dd');
  const time = format(at, 'HH:mm');
  if (day === today) return t.settings.backupToday(time);
  if (day === format(addDays(new Date(today + 'T00:00:00'), -1), 'yyyy-MM-dd')) return t.settings.backupYesterday(time);
  return `${format(at, 'd/M/yyyy')} ${time}`;
}

export function backupSize(bytes: number, language: string): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: 1 })} MB`;
}
