import { useT } from '../../i18n';
import { useAppStore } from '../../store/appStore';
import type { GoalShare } from '../../types';
import { fmtHoursFloat, fmtMinutes } from './heatmapFormat';

interface Props {
  share: GoalShare;
  mode: 'count' | 'hours';
  emptyText: string;
}

// "Thời gian cho mục tiêu năm" trong kỳ (tuần / tháng): bao nhiêu phần giờ làm (hoặc số task
// xong, ở chế độ Task) thuộc về mục tiêu năm, và chia cho từng mục tiêu ra sao.
// Dải chồng màu dưới con số: mỗi mục tiêu một đoạn theo màu danh mục, phần còn lại là việc khác.
export default function GoalShareBlock({ share, mode, emptyText }: Props) {
  const t = useT();
  const { categoryColors } = useAppStore();
  const fmtMins = (m: number) => fmtMinutes(m, t.heatmap.hourUnitShort, t.heatmap.minuteUnitShort);

  const goalMinutes = share.goals.reduce((s, g) => s + g.minutes, 0);
  const goalTasks = share.goals.reduce((s, g) => s + g.tasks, 0);
  // Chế độ Giờ mà kỳ này chưa có phút nào (task xong không đặt giờ) → đếm theo task
  const byHours = mode === 'hours' && share.totalMinutes > 0;
  const total = byHours ? share.totalMinutes : share.totalTasks;
  const part = byHours ? goalMinutes : goalTasks;
  const valueOf = (g: GoalShare['goals'][number]) => (byHours ? g.minutes : g.tasks);
  const pct = total > 0 ? Math.round((part / total) * 100) : 0;

  return (
    <div className="hv-goalshare">
      <div className="hv-goalshare-head">
        <span className="hv-label">{t.heatmap.goalShareTitle}</span>
      </div>

      {share.goals.length === 0 ? (
        <div className="hv-empty">{emptyText}</div>
      ) : (
        <div className="hv-goalshare-body">
          <div className="hv-goalshare-figure">
            <span className="hv-figure-value">
              <span className="hv-figure-num">{pct}</span>
              <span className="hv-figure-unit">%</span>
            </span>
            <span className="hv-goalshare-bar" aria-hidden>
              {share.goals.map((g) => {
                const w = total > 0 ? (valueOf(g) / total) * 100 : 0;
                return w > 0 ? (
                  <span key={g.goal_id} style={{ width: `${w}%`, background: categoryColors[g.category] }} title={g.title} />
                ) : null;
              })}
            </span>
            <span className="hv-figure-sub">
              {byHours
                ? t.heatmap.goalShareHours(fmtHoursFloat(goalMinutes), fmtHoursFloat(share.totalMinutes))
                : t.heatmap.goalShareTasks(goalTasks, share.totalTasks)}
            </span>
          </div>

          <div className="tag-stats-list hv-goalshare-list">
            {share.goals.map((g) => (
              <div key={g.goal_id} className="tag-stat-row hv-goalshare-row">
                <span className="tag-stat-name" title={g.title}>
                  <i className="hv-dot" style={{ background: categoryColors[g.category] }} />
                  <span className="tag-stat-label">{g.title}</span>
                </span>
                <div className="tag-stat-bar-wrap">
                  <div
                    className="tag-stat-bar"
                    style={{ width: `${total > 0 ? Math.max(2, Math.round((valueOf(g) / total) * 100)) : 0}%`, background: categoryColors[g.category] }}
                  />
                </div>
                <span className="tag-stat-hours">
                  <span className="tag-stat-hours-value">
                    {byHours ? fmtMins(g.minutes) : `${g.tasks} ${t.today.taskUnit}`}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
