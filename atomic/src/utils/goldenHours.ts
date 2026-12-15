import type { Category, ScheduledSlot } from '../types';

// "Giờ vàng" = khung giờ trong ngày dồn nhiều thời gian làm việc ĐÃ XONG nhất, tính trên
// các khung đã lên lịch của N ngày gần nhất. Không dùng tỉ lệ hoàn thành làm thước chính:
// dữ liệu thật của người dùng gần như tick xong mọi khung đã đặt (~99%), nên tỉ lệ theo giờ
// gần như phẳng — tỉ lệ chỉ dùng để chỉ ra khung giờ "yếu" khi nó thấp hẳn so với trung bình.

export const GOLDEN_LOOKBACK_DAYS = 90;
const WINDOW_HOURS = 3;          // độ dài một khung giờ vàng
const WEAK_WINDOW_HOURS = 2;     // độ dài khung xét "giờ yếu"
const WEAK_MIN_SLOTS = 8;        // khung yếu phải có ít nhất ngần này việc đặt giờ
const WEAK_GAP = 0.1;            // thấp hơn trung bình ≥ 10 điểm % mới nêu
const SECOND_WINDOW_RATIO = 0.6; // khung vàng thứ 2 phải đạt ≥ 60% khung thứ nhất
const MIN_DONE_MINUTES = 600;    // dưới 10 giờ làm thì chưa đủ để kết luận
const MIN_DONE_SLOTS = 10;
const CATEGORY_LIMIT = 4;
const CATEGORY_MIN_MINUTES = 120;

export interface HourStat {
  hour: number;
  minutes: number;    // phút làm việc đã xong rơi vào giờ này (khung 8:30–10:00 chia cho 8h và 9h)
  scheduled: number;  // số việc đặt giờ bắt đầu trong giờ này
  done: number;
}

export interface HourWindow {
  start: number;  // giờ bắt đầu (gồm)
  end: number;    // giờ kết thúc (không gồm)
  minutes: number;
  share: number;  // phần của tổng phút làm việc, 0–1
}

export interface WeakWindow {
  start: number;
  end: number;
  rate: number;
  done: number;
  scheduled: number;
}

export interface WeekdayStat {
  dow: number;          // 0 = CN
  minutes: number;
  avgMinutes: number;   // trung bình mỗi ngày thứ đó trong kỳ
}

export interface CategoryPeak {
  category: Category;
  minutes: number;
  start: number;
  end: number;
  share: number;  // phần thời gian của danh mục nằm trong khung đỉnh
  perHour: number[];  // phút theo từng giờ (24 phần tử) — vẽ dải nhiệt
}

export interface GoldenHours {
  from: string;
  to: string;
  days: number;
  scheduled: number;
  done: number;
  doneMinutes: number;
  overallRate: number | null;
  hours: HourStat[];          // đủ 24 giờ
  windows: HourWindow[];      // 0–2 khung giờ vàng, theo thứ tự trong ngày
  weak: WeakWindow | null;
  weekdays: WeekdayStat[];    // CN → T7
  bestDow: number | null;
  categories: CategoryPeak[];
  enough: boolean;
}

function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

function sumRange(arr: number[], start: number, len: number): number {
  let s = 0;
  for (let i = start; i < start + len && i < arr.length; i++) s += arr[i];
  return s;
}

/** Khung [h, h+len) có tổng lớn nhất, bỏ qua các khung đè lên `exclude`. */
function bestWindow(perHour: number[], len: number, exclude?: { start: number; end: number }): { start: number; total: number } | null {
  let best: { start: number; total: number } | null = null;
  for (let h = 0; h + len <= 24; h++) {
    if (exclude && h < exclude.end && h + len > exclude.start) continue;
    const total = sumRange(perHour, h, len);
    if (total > 0 && (!best || total > best.total)) best = { start: h, total };
  }
  return best;
}

export function computeGoldenHours(slots: ScheduledSlot[], from: string, to: string): GoldenHours {
  const minutesByHour = Array(24).fill(0) as number[];
  const scheduledByHour = Array(24).fill(0) as number[];
  const doneByHour = Array(24).fill(0) as number[];
  const minutesByDow = Array(7).fill(0) as number[];
  const minutesByCat = new Map<Category, number[]>();
  let scheduled = 0;
  let done = 0;
  let doneMinutes = 0;

  for (const s of slots) {
    const a = toMin(s.start_time);
    const b = toMin(s.end_time);
    if (b <= a) continue;
    const startHour = Math.floor(a / 60);
    scheduled += 1;
    scheduledByHour[startHour] += 1;
    if (!s.is_done) continue;
    done += 1;
    doneByHour[startHour] += 1;
    doneMinutes += b - a;
    minutesByDow[new Date(s.date + 'T00:00:00').getDay()] += b - a;
    const catHours = minutesByCat.get(s.category) ?? (Array(24).fill(0) as number[]);
    for (let h = startHour; h < 24 && h * 60 < b; h++) {
      const overlap = Math.min(b, (h + 1) * 60) - Math.max(a, h * 60);
      if (overlap <= 0) continue;
      minutesByHour[h] += overlap;
      catHours[h] += overlap;
    }
    minutesByCat.set(s.category, catHours);
  }

  const days = Math.max(1, Math.round((new Date(to + 'T00:00:00').getTime() - new Date(from + 'T00:00:00').getTime()) / 86400000) + 1);
  const overallRate = scheduled > 0 ? done / scheduled : null;

  // Khung giờ vàng: khung 3 giờ nhiều phút nhất, rồi một khung không đè lên nó nếu đủ lớn
  const windows: HourWindow[] = [];
  const first = bestWindow(minutesByHour, WINDOW_HOURS);
  if (first) {
    const w1 = { start: first.start, end: first.start + WINDOW_HOURS };
    windows.push({ ...w1, minutes: first.total, share: doneMinutes ? first.total / doneMinutes : 0 });
    const second = bestWindow(minutesByHour, WINDOW_HOURS, w1);
    if (second && second.total >= first.total * SECOND_WINDOW_RATIO) {
      windows.push({
        start: second.start, end: second.start + WINDOW_HOURS, minutes: second.total,
        share: doneMinutes ? second.total / doneMinutes : 0,
      });
    }
    windows.sort((x, y) => x.start - y.start);
  }

  // Khung yếu: tỉ lệ hoàn thành (theo giờ bắt đầu) thấp hẳn so với trung bình
  let weak: WeakWindow | null = null;
  if (overallRate !== null) {
    for (let h = 0; h + WEAK_WINDOW_HOURS <= 24; h++) {
      const n = sumRange(scheduledByHour, h, WEAK_WINDOW_HOURS);
      if (n < WEAK_MIN_SLOTS) continue;
      const d = sumRange(doneByHour, h, WEAK_WINDOW_HOURS);
      const rate = d / n;
      if (rate <= overallRate - WEAK_GAP && (!weak || rate < weak.rate)) {
        weak = { start: h, end: h + WEAK_WINDOW_HOURS, rate, done: d, scheduled: n };
      }
    }
  }

  // Trung bình theo thứ: chia cho số lần thứ đó xuất hiện trong kỳ
  const dowCount = Array(7).fill(0) as number[];
  for (let i = 0; i < days; i++) {
    const d = new Date(from + 'T00:00:00');
    d.setDate(d.getDate() + i);
    dowCount[d.getDay()] += 1;
  }
  const weekdays: WeekdayStat[] = minutesByDow.map((minutes, dow) => ({
    dow, minutes, avgMinutes: dowCount[dow] ? minutes / dowCount[dow] : 0,
  }));
  const bestDow = doneMinutes > 0
    ? weekdays.reduce((best, w) => (w.avgMinutes > weekdays[best].avgMinutes ? w.dow : best), 0)
    : null;

  // Khung đỉnh của từng danh mục lớn
  const categories: CategoryPeak[] = [...minutesByCat.entries()]
    .map(([category, perHour]) => ({ category, perHour, minutes: perHour.reduce((x, y) => x + y, 0) }))
    .filter((c) => c.minutes >= CATEGORY_MIN_MINUTES)
    .sort((x, y) => y.minutes - x.minutes)
    .slice(0, CATEGORY_LIMIT)
    .flatMap(({ category, perHour, minutes }) => {
      const w = bestWindow(perHour, WINDOW_HOURS);
      return w ? [{ category, minutes, start: w.start, end: w.start + WINDOW_HOURS, share: w.total / minutes, perHour }] : [];
    });

  return {
    from, to, days, scheduled, done, doneMinutes, overallRate,
    hours: minutesByHour.map((minutes, hour) => ({ hour, minutes, scheduled: scheduledByHour[hour], done: doneByHour[hour] })),
    windows, weak, weekdays, bestDow, categories,
    enough: doneMinutes >= MIN_DONE_MINUTES && done >= MIN_DONE_SLOTS,
  };
}
