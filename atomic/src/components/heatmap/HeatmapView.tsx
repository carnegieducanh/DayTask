import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import './heatmap.css';
import { startOfWeek, endOfWeek, startOfMonth, endOfMonth, addWeeks, addMonths, addDays, isToday, format } from 'date-fns';
import { vi as viLocale } from 'date-fns/locale';
import { useSmoothScroll } from '../../hooks/useSmoothScroll';
import { useTagColor } from '../../hooks/useTagColor';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useAppStore } from '../../store/appStore';
import { useT } from '../../i18n';
import type { Category, CategoryStat, TagStat } from '../../types';
import HeatmapGrid from './HeatmapGrid';
import TopStatsSection, { type StatItem } from './TopStatsSection';
import GoalShareBlock from './GoalShareBlock';
import YearBreakdown from './YearBreakdown';
import GoldenHoursSection from './GoldenHoursSection';
import { fmtMinutes, fmtHoursFloat, fmtDateRange, compareStats } from './heatmapFormat';

// ── Small presentational pieces ─────────────────────────────────────────────

function SectionHead({ num, title, children }: { num: string; title: string; children?: ReactNode }) {
  return (
    <div className="hv-section-head">
      <span className="hv-section-num">{num}</span>
      <h2 className="hv-section-title">{title}</h2>
      {children}
    </div>
  );
}

function PeriodNav({
  label, prevLabel, nextLabel, onPrev, onNext, nextDisabled,
}: {
  label: string;
  prevLabel: string;
  nextLabel: string;
  onPrev: () => void;
  onNext: () => void;
  nextDisabled: boolean;
}) {
  return (
    <div className="hv-period-nav">
      <button className="hv-round-btn" onClick={onPrev} title={prevLabel} aria-label={prevLabel}>
        <IconChevronLeft size={15} />
      </button>
      <span className="hv-period-label">{label}</span>
      <button className="hv-round-btn" onClick={onNext} disabled={nextDisabled} title={nextLabel} aria-label={nextLabel}>
        <IconChevronRight size={15} />
      </button>
    </div>
  );
}

function Figure({
  label, value, unit, sub, children,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  children?: ReactNode; // inline extras after the value (delta…)
}) {
  return (
    <div className="hv-figure">
      <span className="hv-figure-label">{label}</span>
      <span className="hv-figure-value">
        <span className="hv-figure-num">{value}</span>
        {unit && <span className="hv-figure-unit">{unit}</span>}
        {children}
      </span>
      {sub && <span className="hv-figure-sub">{sub}</span>}
    </div>
  );
}

function MonthChart({
  bars, labels, activeIdx,
}: {
  bars: { pct: number; title: string }[];
  labels: string[];
  activeIdx: number | null;
}) {
  return (
    <div className="hv-chart" style={{ gridTemplateColumns: 'repeat(12, minmax(0, 1fr))' }}>
      {bars.map((b, i) => (
        <div key={i} className="hv-chart-col" title={b.title}>
          <div className="hv-chart-track">
            <div className={`hv-chart-bar${i === activeIdx ? ' active' : ''}`} style={{ height: `${b.pct}%` }} />
          </div>
          <span className="hv-chart-label">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

// Bar height in % of the track — non-zero values keep a visible sliver.
function barPct(value: number, max: number): number {
  if (value <= 0) return 0;
  return Math.max(4, Math.round((value / Math.max(max, 1)) * 100));
}

// ── Cuộn tới đích được đặt từ tab khác (vd. chú thích dưới đồng hồ Today) ────

// Nhảy thẳng tới đích ngay trước lần vẽ đầu tiên (useLayoutEffect) — không trượt.
function useScrollTarget(wrapRef: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    if (!useAppStore.getState().heatmapScrollTarget) return;
    const wrap = wrapRef.current;
    // Mục Tuần đứng đầu trang → .hv-topstats đầu tiên là của tuần.
    const target = wrap?.querySelector<HTMLElement>('.hv-topstats');
    if (!wrap || !target) return;
    useAppStore.getState().setHeatmapScrollTarget(null);

    // Mục đang ở đầu hiệu ứng vào tab (translateY) → trừ đi để đo đúng vị trí đứng yên.
    const section = target.closest<HTMLElement>('.hv-section');
    const shift = section ? new DOMMatrixReadOnly(getComputedStyle(section).transform).m42 : 0;
    const offset = parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5;
    const max = wrap.scrollHeight - wrap.clientHeight;
    wrap.scrollTop = Math.max(0, Math.min(max,
      wrap.scrollTop + target.getBoundingClientRect().top - wrap.getBoundingClientRect().top - shift - offset));

    target.classList.add('is-focused');
    const onEnd = (e: AnimationEvent) => {
      if (e.target !== target || e.animationName !== 'hv-topstats-focus') return; // bỏ qua animation của con
      target.classList.remove('is-focused');
      target.removeEventListener('animationend', onEnd);
    };
    target.addEventListener('animationend', onEnd);
  }, [wrapRef]);
}

// ── HeatmapView ─────────────────────────────────────────────────────────────

export default function HeatmapView() {
  const t = useT();
  const {
    heatmap, heatmapDurations, heatmapMonthStats, heatmapTopTagHours,
    heatmapWeekCategoryStats, heatmapWeekCategoryStatsPrev, heatmapWeekTagStats, heatmapWeekTagStatsPrev,
    heatmapMonthCategoryStats, heatmapMonthCategoryStatsPrev, heatmapMonthTagStats, heatmapMonthTagStatsPrev,
    heatmapWeekDayActivity, heatmapWeekDayDurations, heatmapMonthSummary, heatmapMonthSummaryPrev,
    selectedYear, setSelectedYear,
    loadHeatmap, loadHeatmapDurations, loadHeatmapMonthStats, loadHeatmapTopTagHours,
    loadHeatmapWeekCategoryStats, loadHeatmapWeekCategoryStatsPrev, loadHeatmapWeekTagStats, loadHeatmapWeekTagStatsPrev,
    loadHeatmapMonthCategoryStats, loadHeatmapMonthCategoryStatsPrev, loadHeatmapMonthTagStats, loadHeatmapMonthTagStatsPrev,
    loadHeatmapWeekDayActivity, loadHeatmapWeekDayDurations, loadHeatmapMonthSummary, loadHeatmapMonthSummaryPrev,
    getStreak, getLongestStreak,
    heatmapYearCategoryStats, heatmapYearTagStats, heatmapYearGoalShare, loadHeatmapYearBreakdown,
    goldenHours, loadGoldenHours,
    language, categoryColors,
  } = useAppStore();
  const [streak, setStreak] = useState(0);
  const [yearLongestStreak, setYearLongestStreak] = useState(0);
  const [heatmapMode, setHeatmapMode] = useState<'count' | 'hours'>('hours');
  const [weekCompare, setWeekCompare] = useState(false);
  const [monthCompare, setMonthCompare] = useState(false);
  // Tính từ mốc của năm đang xem (periodAnchor): 0 = tuần/tháng này, hoặc tuần/tháng cuối của năm cũ
  const [weekOffset, setWeekOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);
  useSmoothScroll(contentRef);
  useScrollTarget(contentRef);
  const dateLocale = language === 'vi' ? viLocale : undefined;

  useEffect(() => {
    loadHeatmap(selectedYear);
    loadHeatmapDurations(selectedYear);
    loadHeatmapMonthStats(selectedYear);
    loadHeatmapYearBreakdown(selectedYear);
    getStreak().then(setStreak);
    let stale = false;
    getLongestStreak(selectedYear).then((n) => { if (!stale) setYearLongestStreak(n); });
    return () => { stale = true; };
  }, [selectedYear]);

  const thisYear = new Date().getFullYear();
  const isCurrentYear = selectedYear === thisYear;
  const hasPeriods = selectedYear <= thisYear; // năm chưa tới thì chưa có tuần/tháng nào để xem

  // Mốc của mục Tuần/Tháng: năm nay → hôm nay, năm cũ → ngày cuối năm đó
  const periodAnchor = useMemo(
    () => (selectedYear < thisYear ? new Date(selectedYear, 11, 31) : new Date()),
    [selectedYear, thisYear]
  );

  const changeYear = (year: number) => {
    setSelectedYear(year);
    setWeekOffset(0);
    setMonthOffset(0);
  };

  // Giờ vàng: 90 ngày gần nhất tới hôm qua, không theo năm đang xem — tính lại mỗi lần mở tab
  useEffect(() => {
    loadGoldenHours(true);
  }, []);

  // Week tier — navigable via weekOffset from the selected year's anchor.
  const weekStartDate = useMemo(
    () => addWeeks(startOfWeek(periodAnchor, { weekStartsOn: 0 }), weekOffset),
    [periodAnchor, weekOffset]
  );
  const weekEndDate = useMemo(() => endOfWeek(weekStartDate, { weekStartsOn: 0 }), [weekStartDate]);

  useEffect(() => {
    const weekStart = format(weekStartDate, 'yyyy-MM-dd');
    const weekEnd = format(weekEndDate, 'yyyy-MM-dd');
    const prevWeekStart = format(addWeeks(weekStartDate, -1), 'yyyy-MM-dd');
    const prevWeekEnd = format(addWeeks(weekEndDate, -1), 'yyyy-MM-dd');
    const sortBy = heatmapMode === 'hours' ? 'minutes' : 'tasks';
    loadHeatmapWeekCategoryStats(weekStart, weekEnd, sortBy);
    loadHeatmapWeekTagStats(weekStart, weekEnd, sortBy);
    loadHeatmapWeekCategoryStatsPrev(prevWeekStart, prevWeekEnd, sortBy);
    loadHeatmapWeekTagStatsPrev(prevWeekStart, prevWeekEnd, sortBy);
    loadHeatmapWeekDayActivity(weekStart, weekEnd);
    loadHeatmapWeekDayDurations(weekStart, weekEnd);
  }, [heatmapMode, weekStartDate, weekEndDate]);

  // Month tier — navigable via monthOffset from the selected year's anchor.
  const monthStartDate = useMemo(
    () => addMonths(startOfMonth(periodAnchor), monthOffset),
    [periodAnchor, monthOffset]
  );
  const monthEndDate = useMemo(() => endOfMonth(monthStartDate), [monthStartDate]);

  useEffect(() => {
    const monthStart = format(monthStartDate, 'yyyy-MM-dd');
    const monthEnd = format(monthEndDate, 'yyyy-MM-dd');
    const prevMonthStartDate = addMonths(monthStartDate, -1);
    const prevMonthEndDate = endOfMonth(prevMonthStartDate);
    const prevMonthStart = format(prevMonthStartDate, 'yyyy-MM-dd');
    const prevMonthEnd = format(prevMonthEndDate, 'yyyy-MM-dd');
    const sortBy = heatmapMode === 'hours' ? 'minutes' : 'tasks';
    loadHeatmapMonthCategoryStats(monthStart, monthEnd, sortBy);
    loadHeatmapMonthTagStats(monthStart, monthEnd, sortBy);
    loadHeatmapMonthCategoryStatsPrev(prevMonthStart, prevMonthEnd, sortBy);
    loadHeatmapMonthTagStatsPrev(prevMonthStart, prevMonthEnd, sortBy);
    loadHeatmapMonthSummary(monthStart, monthEnd);
    loadHeatmapMonthSummaryPrev(prevMonthStart, prevMonthEnd);
    loadHeatmapTopTagHours(`${format(monthStartDate, 'yyyy-MM')}-`);
  }, [heatmapMode, monthStartDate, monthEndDate]);

  const currentMonth = new Date().getMonth(); // 0-indexed

  // ── Basic aggregates ──────────────────────────────────────────────────────
  const totalDone    = heatmap.reduce((s, d) => s + d.count, 0);
  const activeDays   = heatmap.length;
  const totalMinutes = heatmapDurations.reduce((s, d) => s + d.minutes, 0);

  // Per-day counts for the navigated week (heatmapWeekDayActivity/-Durations are fetched
  // by explicit date range, independent of selectedYear — see weekOffset effect above).
  const weekTaskMap = useMemo(() => {
    const m: Record<string, number> = {};
    heatmapWeekDayActivity.forEach((d) => { m[d.date] = d.count; });
    return m;
  }, [heatmapWeekDayActivity]);

  const weekDurationMap = useMemo(() => {
    const m: Record<string, number> = {};
    heatmapWeekDayDurations.forEach((d) => { m[d.date] = d.minutes; });
    return m;
  }, [heatmapWeekDayDurations]);

  // ── Monthly totals (tasks) ────────────────────────────────────────────────
  const monthlyTotals = useMemo(() => {
    const totals = Array(12).fill(0);
    heatmap.forEach(({ date, count }) => {
      totals[parseInt(date.slice(5, 7)) - 1] += count;
    });
    return totals;
  }, [heatmap]);

  const maxMonthly = Math.max(...monthlyTotals, 1);

  // ── Full 12-month stats array (completion trend) ──────────────────────────
  const monthStatsArray = useMemo(() => {
    const arr = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, scheduled: 0, done: 0 }));
    heatmapMonthStats.forEach((s) => { arr[s.month - 1] = s; });
    return arr;
  }, [heatmapMonthStats]);

  // ── This month / prev month comparison (fetched by date range — see monthOffset effect above) ──
  const thisMonthStat = heatmapMonthSummary;
  const prevMonthStat = heatmapMonthSummaryPrev;
  const thisMonthMinutes = heatmapMonthSummary.minutes;
  const prevMonthMinutes = heatmapMonthSummaryPrev.minutes;

  const tasksDelta    = thisMonthStat.done - prevMonthStat.done;
  const minutesDelta  = thisMonthMinutes - prevMonthMinutes;

  const thisMonthRate = thisMonthStat.scheduled > 0
    ? Math.round((thisMonthStat.done / thisMonthStat.scheduled) * 100)
    : null;

  // ── Weekly summary strip ──────────────────────────────────────────────────
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStartDate, i)),
    [weekStartDate]
  );

  // ── Nav labels (between the prev/next buttons) ────────────────────────────
  const weekRangeLabel = useMemo(
    () => fmtDateRange(weekStartDate, weekEndDate, dateLocale),
    [weekStartDate, weekEndDate, dateLocale]
  );
  const monthRangeLabel = useMemo(
    () => t.calendar.monthLabel(monthStartDate.getMonth() + 1, monthStartDate.getFullYear()),
    [monthStartDate, t]
  );
  const prevWeekRangeLabel = useMemo(() => {
    const prevStart = addWeeks(weekStartDate, -1);
    const prevEnd = addWeeks(weekEndDate, -1);
    return fmtDateRange(prevStart, prevEnd, dateLocale);
  }, [weekStartDate, weekEndDate, dateLocale]);
  const prevMonthRangeLabel = useMemo(() => {
    const prevMonthStartDate = addMonths(monthStartDate, -1);
    return t.calendar.monthLabel(prevMonthStartDate.getMonth() + 1, prevMonthStartDate.getFullYear());
  }, [monthStartDate, t]);

  // TopStatsSection titles fall back to plain "This Week"/"This Month" only when
  // sitting on the current period — once navigated, show the actual range instead.
  const onThisWeek  = isCurrentYear && weekOffset === 0;
  const onThisMonth = isCurrentYear && monthOffset === 0;
  const weekPeriodTitle  = onThisWeek ? t.heatmap.weeklySummary : weekRangeLabel;
  const weekPeriodPrev   = onThisWeek ? t.heatmap.prevWeek : prevWeekRangeLabel;
  const monthPeriodTitle = onThisMonth ? t.heatmap.thisMonth : monthRangeLabel;
  const monthPeriodPrev  = onThisMonth ? t.heatmap.prevMonth : prevMonthRangeLabel;
  const byHours = heatmapMode === 'hours';
  const weekCategoriesLabel  = !onThisWeek ? t.heatmap.topCategoriesPast : byHours ? t.heatmap.topCategoriesHours : t.heatmap.topCategories;
  const weekTagsLabel        = !onThisWeek ? t.heatmap.topTagsPast : byHours ? t.heatmap.topHours : t.heatmap.topTags;
  const monthCategoriesLabel = !onThisMonth ? t.heatmap.topCategoriesPast : byHours ? t.heatmap.topCategoriesMonthHours : t.heatmap.topCategoriesMonth;
  const monthTagsLabel       = !onThisMonth ? t.heatmap.topTagsPast : byHours ? t.heatmap.topHoursMonth : t.heatmap.topTagsMonth;

  // ── Record helpers ────────────────────────────────────────────────────────
  // Đầu năm, hôm nay chưa xong việc nào thì chuỗi đang chạy vẫn còn → không được nhỏ hơn nó
  const longestStreak = isCurrentYear ? Math.max(yearLongestStreak, streak) : yearLongestStreak;

  const mostActiveDay = useMemo(() => {
    if (heatmap.length === 0) return null;
    return heatmap.reduce((max, d) => d.count > max.count ? d : max);
  }, [heatmap]);

  const bestMonthIdx = useMemo(() => {
    const max = Math.max(...monthlyTotals);
    return max === 0 ? null : monthlyTotals.indexOf(max);
  }, [monthlyTotals]);

  // So bằng tỷ lệ thật (không làm tròn); bằng nhau thì lấy tháng xong nhiều task hơn
  const bestRateMonthIdx = useMemo(() => {
    let best: number | null = null;
    monthStatsArray.forEach((m, i) => {
      if (m.done === 0) return;
      const b = best === null ? null : monthStatsArray[best];
      const diff = b ? m.done / m.scheduled - b.done / b.scheduled : 1;
      if (diff > 0 || (diff === 0 && b && m.done > b.done)) best = i;
    });
    return best;
  }, [monthStatsArray]);

  // Cột được tô son ở 2 biểu đồ năm: năm nay → tháng hiện tại, năm khác → tháng tốt nhất của biểu đồ đó
  const taskHighlightIdx = isCurrentYear ? currentMonth : bestMonthIdx;
  const rateHighlightIdx = isCurrentYear ? currentMonth : bestRateMonthIdx;

  const avgPerDay = activeDays > 0 ? (totalDone / activeDays).toFixed(1) : '0';

  const formatDay = (dateStr: string) => {
    const d = new Date(dateStr + 'T00:00:00');
    return t.heatmap.dayFormat(d);
  };

  // ── Category/Tag stats normalized to a shared shape for TopStatsSection ────
  const mapCategory = (c: CategoryStat): StatItem => ({
    key: c.category, name: t.cat[c.category], color: categoryColors[c.category], tasks: c.tasks, days: c.days, minutes: c.minutes,
  });
  // Màu tag = màu category chính của tag trong kỳ đang xem (thanh vẫn tô theo màu này);
  // kỳ đó không xác định được thì dùng màu chung của tag.
  const tagColorOf = useTagColor();
  const colorOfTagIn = (id: number, category: Category | null) =>
    (category && categoryColors[category]) || tagColorOf(id);
  const mapTag = (tag: TagStat): StatItem => ({
    key: tag.name, name: tag.name, color: colorOfTagIn(tag.id, tag.category), tasks: tag.tasks, days: tag.days, minutes: tag.minutes,
  });

  const weekCategoriesList     = useMemo(() => heatmapWeekCategoryStats.map(mapCategory), [heatmapWeekCategoryStats, categoryColors, t]);
  const weekCategoriesListPrev = useMemo(() => heatmapWeekCategoryStatsPrev.map(mapCategory), [heatmapWeekCategoryStatsPrev, categoryColors, t]);
  const weekTagsList           = useMemo(() => heatmapWeekTagStats.map(mapTag), [heatmapWeekTagStats, tagColorOf, categoryColors]);
  const weekTagsListPrev       = useMemo(() => heatmapWeekTagStatsPrev.map(mapTag), [heatmapWeekTagStatsPrev, tagColorOf, categoryColors]);

  const monthCategoriesList     = useMemo(() => heatmapMonthCategoryStats.map(mapCategory), [heatmapMonthCategoryStats, categoryColors, t]);
  const monthCategoriesListPrev = useMemo(() => heatmapMonthCategoryStatsPrev.map(mapCategory), [heatmapMonthCategoryStatsPrev, categoryColors, t]);
  const monthTagsList           = useMemo(() => heatmapMonthTagStats.map(mapTag), [heatmapMonthTagStats, tagColorOf, categoryColors]);
  const monthTagsListPrev       = useMemo(() => heatmapMonthTagStatsPrev.map(mapTag), [heatmapMonthTagStatsPrev, tagColorOf, categoryColors]);

  const yearCategoriesList = useMemo(() => heatmapYearCategoryStats.map(mapCategory), [heatmapYearCategoryStats, categoryColors, t]);
  const yearTagsList       = useMemo(() => heatmapYearTagStats.map(mapTag), [heatmapYearTagStats, tagColorOf, categoryColors]);

  // Danh mục / tag đứng đầu năm, theo thước đo đang chọn (Giờ hoặc Task)
  const topOfYear = (list: StatItem[]): StatItem | null => {
    const top = [...list].sort(compareStats(heatmapMode))[0];
    return top && (byHours ? top.minutes : top.tasks) > 0 ? top : null;
  };
  const yearTops = [
    { label: isCurrentYear ? t.heatmap.topCategoryThisYear : t.heatmap.topCategoryInYear(selectedYear), item: topOfYear(yearCategoriesList) },
    { label: isCurrentYear ? t.heatmap.topTagThisYear : t.heatmap.topTagInYear(selectedYear), item: topOfYear(yearTagsList) },
  ].flatMap(({ label, item }) => (item ? [{ label, item }] : []));

  // ── Year charts ───────────────────────────────────────────────────────────
  const taskBars = monthlyTotals.map((count, i) => ({
    pct: barPct(count, maxMonthly),
    title: `${t.heatmap.monthsShort[i]}: ${count}`,
  }));

  const completionRates = monthStatsArray.map((m) => (m.scheduled > 0 ? Math.round((m.done / m.scheduled) * 100) : 0));
  const maxCompletionRate = Math.max(...completionRates, 1);
  const completionBars = monthStatsArray.map((ms, i) => ({
    pct: barPct(completionRates[i], maxCompletionRate),
    title: `${t.heatmap.monthsShort[i]}: ${completionRates[i]}% (${ms.done}/${ms.scheduled})`,
  }));

  const deltaClass = (d: number) => (d > 0 ? ' up' : d < 0 ? ' down' : '');

  return (
    <div className="hv-wrap" ref={contentRef}>
      <div className="hv-page">

        <header className="hv-head">
          <div className="hv-head-main">
            <span className="hv-eyebrow">{t.nav.heatmap}</span>
            <div className="hv-title-row">
              <h1 className="hv-title">{t.heatmap.tierYear} {selectedYear}</h1>
              <div className="hv-year-nav">
                <button
                  className="hv-round-btn"
                  onClick={() => changeYear(selectedYear - 1)}
                  title={t.nav.prevYear}
                  aria-label={t.nav.prevYear}
                >
                  <IconChevronLeft size={16} />
                </button>
                <button
                  className="hv-round-btn"
                  onClick={() => changeYear(selectedYear + 1)}
                  title={t.nav.nextYear}
                  aria-label={t.nav.nextYear}
                >
                  <IconChevronRight size={16} />
                </button>
              </div>
            </div>
            <p className="hv-subtitle">{t.heatmap.subtitle(totalDone, activeDays)}</p>
          </div>
          <div className="hv-tabs">
            <button
              className={`hv-tab${heatmapMode === 'count' ? ' active' : ''}`}
              onClick={() => setHeatmapMode('count')}
            >
              {t.heatmap.countMode}
            </button>
            <button
              className={`hv-tab${heatmapMode === 'hours' ? ' active' : ''}`}
              onClick={() => setHeatmapMode('hours')}
            >
              {t.heatmap.hoursMode}
            </button>
          </div>
        </header>

        {/* Tuần + Tháng lên đầu (năm cũ mở ở tuần/tháng cuối năm), Năm xuống cuối — số La Mã theo thứ tự hiển thị */}

        {/* ═══════════════════════ I · TUẦN ═══════════════════════ */}
        {hasPeriods && (
          <section className="hv-section">
            <SectionHead num="I" title={t.heatmap.tierWeek}>
              <PeriodNav
                label={weekRangeLabel}
                prevLabel={t.heatmap.prevWeek}
                nextLabel={t.heatmap.nextWeek}
                onPrev={() => setWeekOffset((o) => o - 1)}
                onNext={() => setWeekOffset((o) => o + 1)}
                nextDisabled={weekOffset >= 0}
              />
            </SectionHead>

            <div className="hv-week">
              {weekDays.map((day) => {
                const dateStr  = format(day, 'yyyy-MM-dd');
                const tasks    = weekTaskMap[dateStr] ?? 0;
                const mins     = weekDurationMap[dateStr] ?? 0;
                const dayLabel = language === 'vi'
                  ? format(day, 'EEE', { locale: viLocale })
                  : format(day, 'EEE');
                const cls = [
                  'hv-day',
                  isToday(day) && 'today',
                  tasks === 0 && mins === 0 && 'empty',
                ].filter(Boolean).join(' ');
                return (
                  <div key={dateStr} className={cls}>
                    <span className="hv-day-dow">{dayLabel}</span>
                    <span className="hv-day-date">{format(day, 'd')}</span>
                    <span className="hv-day-tasks">{tasks > 0 ? `${tasks} task` : '—'}</span>
                    <span className="hv-day-hours">
                      {mins > 0 ? fmtMinutes(mins, t.heatmap.hourUnitShort, t.heatmap.minuteUnitShort) : '—'}
                    </span>
                  </div>
                );
              })}
            </div>

            <TopStatsSection
              title={weekPeriodTitle}
              mode={heatmapMode}
              compare={weekCompare}
              onCompareChange={setWeekCompare}
              categoriesLabel={weekCategoriesLabel}
              tagsLabel={weekTagsLabel}
              categoriesCurrent={weekCategoriesList}
              categoriesPrev={weekCategoriesListPrev}
              tagsCurrent={weekTagsList}
              tagsPrev={weekTagsListPrev}
              currentLabel={weekPeriodTitle}
              prevLabel={weekPeriodPrev}
            />
          </section>
        )}

        {/* ═══════════════════════ II · THÁNG ═══════════════════════ */}
        {hasPeriods && (
          <section className="hv-section">
            <SectionHead num="II" title={t.heatmap.tierMonth}>
              <PeriodNav
                label={monthRangeLabel}
                prevLabel={t.heatmap.prevMonth}
                nextLabel={t.heatmap.nextMonth}
                onPrev={() => setMonthOffset((o) => o - 1)}
                onNext={() => setMonthOffset((o) => o + 1)}
                nextDisabled={monthOffset >= 0}
              />
            </SectionHead>

            <div className="hv-figures hv-figures--md">
              <Figure label={t.heatmap.tasksDone} value={thisMonthStat.done}>
                {prevMonthStat.done > 0 && (
                  <span className={`hv-delta${deltaClass(tasksDelta)}`}>
                    {tasksDelta > 0 ? `+${tasksDelta}` : tasksDelta}
                  </span>
                )}
              </Figure>

              <Figure
                label={t.heatmap.totalHours}
                value={thisMonthMinutes > 0 ? fmtHoursFloat(thisMonthMinutes) : '—'}
                unit={thisMonthMinutes > 0 ? t.heatmap.hoursUnit : undefined}
              >
                {prevMonthMinutes > 0 && minutesDelta !== 0 && (
                  <span className={`hv-delta${deltaClass(minutesDelta)}`}>
                    {minutesDelta > 0 ? `+${fmtHoursFloat(minutesDelta)}` : fmtHoursFloat(minutesDelta)} {t.heatmap.hoursUnit}
                  </span>
                )}
              </Figure>

              {thisMonthRate !== null && (
                <Figure
                  label={t.heatmap.completionRate}
                  value={`${thisMonthRate}%`}
                  sub={
                    <span className="hv-rate-bar" aria-hidden>
                      <span style={{ width: `${thisMonthRate}%` }} />
                    </span>
                  }
                />
              )}

              {heatmapTopTagHours && (
                <Figure
                  label={t.heatmap.topTagHours}
                  value={
                    <>
                      <i className="hv-dot" style={{ background: colorOfTagIn(heatmapTopTagHours.id, heatmapTopTagHours.category) }} />
                      <span className="hv-figure-text">{heatmapTopTagHours.name}</span>
                    </>
                  }
                  sub={`${fmtHoursFloat(heatmapTopTagHours.minutes)} ${t.heatmap.hoursUnit}`}
                />
              )}
            </div>

            <TopStatsSection
              title={monthPeriodTitle}
              mode={heatmapMode}
              compare={monthCompare}
              onCompareChange={setMonthCompare}
              categoriesLabel={monthCategoriesLabel}
              tagsLabel={monthTagsLabel}
              categoriesCurrent={monthCategoriesList}
              categoriesPrev={monthCategoriesListPrev}
              tagsCurrent={monthTagsList}
              tagsPrev={monthTagsListPrev}
              currentLabel={monthPeriodTitle}
              prevLabel={monthPeriodPrev}
            />
          </section>
        )}

        {/* ═══════════════════════ III · GIỜ VÀNG ═══════════════════════
            90 ngày gần nhất tính tới hôm qua → chỉ có ở năm hiện tại */}
        {isCurrentYear && (
          <GoldenHoursSection
            data={goldenHours}
            head={(period) => (
              <SectionHead num="III" title={t.heatmap.goldenTitle}>
                {period}
              </SectionHead>
            )}
          />
        )}

        {/* ═══════════════════════ IV · NĂM ═══════════════════════ */}
        <section className="hv-section">
          <SectionHead num={isCurrentYear ? 'IV' : hasPeriods ? 'III' : 'I'} title={t.heatmap.tierYear} />

          <div className="hv-figures">
            <Figure label={t.heatmap.currentStreak} value={streak} sub={t.heatmap.streakDays} />
            <Figure label={t.heatmap.activeDays} value={activeDays} sub={t.heatmap.activeDaysIn(selectedYear)} />
            <Figure label={t.heatmap.tasksDone} value={totalDone} sub={t.heatmap.totalIn(selectedYear)} />
            <Figure label={t.heatmap.totalHours} value={fmtHoursFloat(totalMinutes)} sub={t.heatmap.hoursIn(selectedYear)} />
          </div>

          <div className="hv-block">
            <div className="hv-label">{t.heatmap.activityIn(selectedYear)}</div>
            <HeatmapGrid
              year={selectedYear}
              data={heatmap}
              mode={heatmapMode}
              durations={heatmapDurations}
            />
          </div>

          <GoalShareBlock share={heatmapYearGoalShare} mode={heatmapMode} emptyText={isCurrentYear ? t.heatmap.goalShareEmptyYear : t.heatmap.goalShareEmptyPast} />

          {yearTops.length > 0 && (
            <div className="hv-figures hv-figures--md hv-yeartops">
              {yearTops.map(({ label, item }) => (
                <Figure
                  key={label}
                  label={label}
                  value={
                    <>
                      <i className="hv-dot" style={{ background: item.color }} />
                      <span className="hv-figure-text">{item.name}</span>
                    </>
                  }
                  sub={byHours ? `${fmtHoursFloat(item.minutes)} ${t.heatmap.hoursUnit}` : `${item.tasks} ${t.today.taskUnit}`}
                />
              ))}
            </div>
          )}

          <YearBreakdown
            title={t.heatmap.categoriesInYear(selectedYear)}
            mode={heatmapMode}
            items={yearCategoriesList}
            emptyText={t.heatmap.yearNoDone}
          />
          <YearBreakdown
            title={t.heatmap.tagsInYear(selectedYear)}
            mode={heatmapMode}
            items={yearTagsList}
            emptyText={t.heatmap.noTagData}
          />

          <div className="hv-charts">
            <div className="hv-block">
              <div className="hv-label">{t.heatmap.tasksByMonth}</div>
              <MonthChart bars={taskBars} labels={t.heatmap.monthsShort} activeIdx={taskHighlightIdx} />
            </div>
            <div className="hv-block">
              <div className="hv-label">{t.heatmap.completionTrend}</div>
              <MonthChart bars={completionBars} labels={t.heatmap.monthsShort} activeIdx={rateHighlightIdx} />
            </div>
          </div>

          <div className="hv-block">
            <div className="hv-label">{t.heatmap.records}</div>
            <div className="hv-figures hv-figures--sm">
              <Figure label={t.heatmap.longestStreak} value={longestStreak} unit={t.heatmap.dayUnit} />
              <Figure label={t.heatmap.mostActiveDay} value={mostActiveDay ? formatDay(mostActiveDay.date) : '—'} />
              <Figure label={t.heatmap.avgPerDay} value={avgPerDay} />
              <Figure
                label={t.heatmap.bestMonth}
                value={bestMonthIdx !== null ? t.heatmap.bestMonthLabel(bestMonthIdx + 1) : '—'}
              />
            </div>
          </div>
        </section>

      </div>
    </div>
  );
}
