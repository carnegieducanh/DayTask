import { Fragment, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { useAppStore } from '../../store/appStore';
import { GOLDEN_LOOKBACK_DAYS, type GoldenHours } from '../../utils/goldenHours';
import { fmtHoursFloat, fmtMinutes } from './heatmapFormat';

interface Props {
  data: GoldenHours | null;
  /** Đầu mục La Mã (SectionHead của HeatmapView) */
  head: (period: ReactNode) => ReactNode;
}

// Khoảng giờ hiện trên biểu đồ: tối thiểu 6h–22h, nới ra nếu có dữ liệu ngoài khoảng đó
function visibleHours(data: GoldenHours): number[] {
  const withData = data.hours.filter((h) => h.minutes > 0 || h.scheduled > 0).map((h) => h.hour);
  const first = Math.min(6, ...withData);
  const last = Math.max(21, ...withData);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

const pctOf = (x: number) => Math.round(x * 100);

export default function GoldenHoursSection({ data, head }: Props) {
  const t = useT();
  const { categoryColors } = useAppStore();
  const fmtMins = (m: number) => fmtMinutes(Math.round(m), t.heatmap.hourUnitShort, t.heatmap.minuteUnitShort);
  const period = <span className="hv-period-label hv-period-label--static">{t.heatmap.goldenPeriod(GOLDEN_LOOKBACK_DAYS)}</span>;

  if (!data) return <section className="hv-section">{head(period)}</section>;
  if (!data.enough) {
    return (
      <section className="hv-section">
        {head(period)}
        <div className="hv-empty">{t.heatmap.goldenNotEnough}</div>
      </section>
    );
  }

  const hours = visibleHours(data);
  const maxHourMins = Math.max(...hours.map((h) => data.hours[h].minutes), 1);
  const isGolden = (h: number) => data.windows.some((w) => h >= w.start && h < w.end);
  const maxDow = Math.max(...data.weekdays.map((w) => w.avgMinutes), 1);
  const ranges = data.windows.map((w) => t.heatmap.hourRange(w.start, w.end));
  const shares = data.windows.map((w) => `${pctOf(w.share)}%`);

  return (
    <section className="hv-section">
      {head(period)}

      <div className="hv-golden-lead">
        <p className="hv-golden-title">
          {t.heatmap.goldenLead}:{' '}
          {ranges.map((r, i) => (
            <Fragment key={r}>
              {i > 0 && ` ${t.heatmap.goldenAnd} `}
              <em>{r}</em>
            </Fragment>
          ))}
        </p>
        <p className="hv-golden-sub">
          {shares.length > 1 ? t.heatmap.goldenLeadSub2(shares.join(` ${t.heatmap.goldenAnd} `)) : t.heatmap.goldenLeadSub(shares[0] ?? '0%')}
        </p>
      </div>

      <div className="hv-golden-charts">
        <div className="hv-block">
          <div className="hv-label">{t.heatmap.goldenByHour}</div>
          <div className="hv-chart hv-golden-hours" style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}>
            {hours.map((h) => {
              const s = data.hours[h];
              return (
                <div key={h} className="hv-chart-col" title={t.heatmap.goldenHourTip(h, fmtMins(s.minutes), s.done, s.scheduled)}>
                  <div className="hv-chart-track">
                    <div
                      className={`hv-chart-bar${isGolden(h) ? ' active' : ''}`}
                      style={{ height: `${s.minutes > 0 ? Math.max(3, Math.round((s.minutes / maxHourMins) * 100)) : 0}%` }}
                    />
                  </div>
                  <span className={`hv-chart-label${isGolden(h) ? ' hv-golden-label' : ''}`}>{h % 2 === 0 ? h : ''}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="hv-block">
          <div className="hv-label">{t.heatmap.goldenByDow}</div>
          <div className="hv-chart hv-golden-dows" style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
            {data.weekdays.map((w) => (
              <div
                key={w.dow}
                className="hv-chart-col"
                title={t.heatmap.goldenDowTip(t.journal.dowFull[w.dow], fmtHoursFloat(w.avgMinutes))}
              >
                <div className="hv-chart-track">
                  <div
                    className={`hv-chart-bar${w.dow === data.bestDow ? ' active' : ''}`}
                    style={{ height: `${w.avgMinutes > 0 ? Math.max(3, Math.round((w.avgMinutes / maxDow) * 100)) : 0}%` }}
                  />
                </div>
                <span className="hv-chart-label">{t.calendar.weekDowShort[w.dow]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="hv-figures hv-figures--md">
        <div className="hv-figure">
          <span className="hv-figure-label">{t.heatmap.goldenAvgPerDay}</span>
          <span className="hv-figure-value">
            <span className="hv-figure-num">{fmtHoursFloat(data.doneMinutes / data.days)}</span>
          </span>
          <span className="hv-figure-sub">{t.heatmap.goldenPerDay}</span>
        </div>
        <div className="hv-figure">
          <span className="hv-figure-label">{t.heatmap.goldenBestDay}</span>
          <span className="hv-figure-value">
            <span className="hv-figure-num">{data.bestDow !== null ? t.journal.dowFull[data.bestDow] : '—'}</span>
          </span>
          {data.bestDow !== null && (
            <span className="hv-figure-sub">
              {t.heatmap.goldenBestDaySub(fmtHoursFloat(data.weekdays[data.bestDow].avgMinutes))}
            </span>
          )}
        </div>
        <div className="hv-figure">
          <span className="hv-figure-label">{t.heatmap.goldenRate}</span>
          <span className="hv-figure-value">
            <span className="hv-figure-num">{data.overallRate !== null ? `${pctOf(data.overallRate)}%` : '—'}</span>
          </span>
          <span className="hv-figure-sub">{t.heatmap.goldenRateSub(data.done, data.scheduled)}</span>
        </div>
        <div className="hv-figure">
          <span className="hv-figure-label">{t.heatmap.goldenWeak}</span>
          <span className="hv-figure-value">
            <span className={`hv-figure-num${data.weak ? ' hv-golden-weak' : ''}`}>
              {data.weak ? t.heatmap.hourRange(data.weak.start, data.weak.end) : t.heatmap.goldenWeakNone}
            </span>
          </span>
          <span className="hv-figure-sub">
            {data.weak
              ? t.heatmap.goldenWeakSub(pctOf(data.weak.rate), data.weak.done, data.weak.scheduled)
              : t.heatmap.goldenWeakNoneSub}
          </span>
        </div>
      </div>

      {data.categories.length > 0 && (
        <div className="hv-block">
          <div className="hv-label">{t.heatmap.goldenByCategory}</div>
          <div className="hv-golden-cats">
            {data.categories.map((c) => {
              const max = Math.max(...c.perHour, 1);
              const range = t.heatmap.hourRange(c.start, c.end);
              return (
                <div key={c.category} className="hv-golden-cat" title={t.heatmap.goldenCatTip(range, pctOf(c.share))}>
                  <span className="tag-stat-name">
                    <i className="hv-dot" style={{ background: categoryColors[c.category] }} />
                    <span className="tag-stat-label">{t.cat[c.category]}</span>
                  </span>
                  <span className="hv-golden-strip" style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}>
                    {hours.map((h) => (
                      <i
                        key={h}
                        style={{
                          background: c.perHour[h] > 0 ? categoryColors[c.category] : undefined,
                          opacity: c.perHour[h] > 0 ? 0.18 + 0.82 * (c.perHour[h] / max) : undefined,
                        }}
                      />
                    ))}
                  </span>
                  <span className="hv-golden-cat-peak">{t.heatmap.goldenCatPeak(range, pctOf(c.share))}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
