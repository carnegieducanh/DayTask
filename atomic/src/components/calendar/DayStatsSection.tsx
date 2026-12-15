import { useRef } from 'react';
import { useSmoothScroll } from '../../hooks/useSmoothScroll';
import { IconClock } from '@tabler/icons-react';
import { useT } from '../../i18n';
import { formatMins, type DayStat } from './calendarUtils';

export default function DayStatsSection({
  stats,
  otherMins = 0,
  otherColor = '#616161',
  doneMins,
  totalMins,
  showCatDone = false,
}: {
  stats: DayStat[];
  otherMins?: number;
  otherColor?: string;
  doneMins?: number;
  totalMins?: number;
  showCatDone?: boolean;
}) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  useSmoothScroll(scrollRef);

  if (!stats.length && otherMins <= 0) {
    return (
      <div className="cal-week-stats">
        <div className="cal-week-stats-empty">{t.calendar.noTasks}</div>
      </div>
    );
  }

  const total = stats.reduce((sum, s) => sum + s.totalMins, 0);

  return (
    <div ref={scrollRef} className="cal-week-stats">
      {stats.length > 0 && (
        <>
          <div className="cal-week-stat-total-row">
            <span className="cal-week-stat-total-label">
              <IconClock size="0.75rem" />
              {doneMins !== undefined ? t.calendar.statsDoneOfTotal : t.calendar.statsTotal}
            </span>
            <span className="cal-week-stat-total-val">
              {doneMins !== undefined
                ? `${formatMins(doneMins) || '0m'} / ${formatMins(totalMins ?? total) || '0m'}`
                : formatMins(total)}
            </span>
          </div>

          <div className="cal-week-stat-bar">
            {stats.map((s) => (
              <div
                key={s.category}
                className="cal-week-stat-bar-seg"
                style={{
                  width: `${(s.totalMins / total) * 100}%`,
                  background: s.color,
                }}
              />
            ))}
          </div>

          <div className="cal-week-stat-cats">
            {stats.map((s) => (
              <div key={s.category} className="cal-week-stat-cat">
                <div className="cal-week-stat-cat-left">
                  <span className="cal-week-stat-dot" style={{ background: s.color }} />
                  <span className="cal-week-stat-cat-name">{t.cat[s.category]}</span>
                </div>
                {showCatDone && s.doneMins !== undefined ? (
                  <span className="cal-week-stat-cat-val cal-week-stat-cat-val-split">
                    <span className="cal-week-stat-cat-done">{formatMins(s.doneMins) || '0m'}</span>
                    <span className="cal-week-stat-cat-sep">/</span>
                    <span className="cal-week-stat-cat-sched">{formatMins(s.totalMins) || '0m'}</span>
                  </span>
                ) : (
                  <span className="cal-week-stat-cat-val">{formatMins(s.totalMins)}</span>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {otherMins > 0 && (
        <div
          className="cal-week-stat-cat"
          style={stats.length > 0 ? { marginTop: 4, paddingTop: 4, borderTop: '0.5px solid var(--border-1)' } : undefined}
        >
          <div className="cal-week-stat-cat-left">
            <span className="cal-week-stat-dot" style={{ background: otherColor }} />
            <span className="cal-week-stat-cat-name">{t.cat.other}</span>
          </div>
          <span className="cal-week-stat-cat-val">{formatMins(otherMins)}</span>
        </div>
      )}
    </div>
  );
}
