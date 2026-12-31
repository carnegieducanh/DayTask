import { useMemo } from 'react';
import { useT } from '../../i18n';
import { compareStats, fmtMinutes } from './heatmapFormat';
import type { StatItem } from './TopStatsSection';

interface Props {
  title: string;
  mode: 'count' | 'hours';
  items: StatItem[];
  emptyText: string;
}

// Mọi danh mục (hoặc mọi tag) của cả năm — khác "Top" ở Tuần/Tháng: không cắt bớt, và mỗi dòng
// luôn có đủ thời lượng · số task · số ngày. Chế độ Giờ/Task chỉ đổi thứ tự, độ dài thanh và số
// được nhấn. Danh sách chia 2 cột, đọc hết cột trái rồi sang cột phải.
export default function YearBreakdown({ title, mode, items, emptyText }: Props) {
  const t = useT();
  const sorted = useMemo(() => [...items].sort(compareStats(mode)), [items, mode]);
  const valueOf = (item: StatItem) => (mode === 'hours' ? item.minutes : item.tasks);
  const max = Math.max(...sorted.map(valueOf), 1);

  return (
    <div className="hv-yearstats">
      <div className="hv-yearstats-head">
        <span className="hv-label">{title}</span>
      </div>

      {sorted.length === 0 ? (
        <div className="hv-empty">{emptyText}</div>
      ) : (
        <div className="hv-yearstats-list">
          {sorted.map((item) => (
            <div key={item.key} className="tag-stat-row hv-yearstats-row">
              <span className="tag-stat-name" title={item.name}>
                <i className="hv-dot" style={{ background: item.color }} />
                <span className="tag-stat-label">{item.name}</span>
              </span>
              <div className="tag-stat-bar-wrap">
                <div
                  className="tag-stat-bar"
                  style={{ width: `${(valueOf(item) / max) * 100}%`, background: item.color }}
                />
              </div>
              <span className={`hv-yearstats-num${mode === 'hours' ? ' is-main' : ''}`}>
                {item.minutes > 0 ? fmtMinutes(item.minutes, t.heatmap.hourUnitShort, t.heatmap.minuteUnitShort) : '—'}
              </span>
              <span className={`hv-yearstats-num${mode === 'count' ? ' is-main' : ''}`}>
                {item.tasks} {t.today.taskUnit}
              </span>
              <span className="hv-yearstats-num">
                {item.days > 0 ? `${item.days}${t.heatmap.dayUnitShort}` : '—'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
