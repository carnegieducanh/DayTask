import type { StateCreator } from 'zustand';
import type Database from '@tauri-apps/plugin-sql';
import { endOfMonth, format, startOfMonth, subDays, subMonths } from 'date-fns';
import type { Category, DayActivity, DayDuration, TagStat, CategoryStat, MonthStat, MonthSummary, GoalShare, ScheduledSlot } from '../../types';
import { isTauri, dbGetHeatmap, dbGetDayActivity, dbGetDoneDates, dbGetStreak, dbGetDoneTaskRows, dbGetScheduledSlots } from '../mockDb';
import { computeGoalShare, EMPTY_GOAL_SHARE, type DoneTaskRow } from '../../utils/goalTime';
import { computeGoldenHours, GOLDEN_LOOKBACK_DAYS, type GoldenHours } from '../../utils/goldenHours';
import { longestStreakSince } from '../../utils/streak';
import { getDb } from '../db';
import type { AppState } from '../appStore';

const EMPTY_MONTH_SUMMARY: MonthSummary = { scheduled: 0, done: 0, minutes: 0 };

// Task được tính vào mẫu số của tỷ lệ hoàn thành: đã xong, hoặc đã lên timeline mà ngày đã tới.
// Bản lặp còn nằm trong khay Day view là "thực đơn" chứ không phải việc bị bỏ → không tính.
const countsForRate = (todayParam: string) => `(
       tasks.is_done = 1 OR (tasks.date <= ${todayParam} AND EXISTS (
         SELECT 1 FROM task_time_entries e WHERE e.task_id = tasks.id AND e.date = tasks.date
       ))
     )`;

const todayStr = () => format(new Date(), 'yyyy-MM-dd');

async function queryDayActivity(db: Database, startDate: string, endDate: string): Promise<DayActivity[]> {
  return db.select<DayActivity[]>(
    `SELECT date, COUNT(*) as count FROM tasks WHERE is_done = 1 AND date >= $1 AND date <= $2 GROUP BY date`,
    [startDate, endDate]
  );
}

async function queryMonthSummary(db: Database, startDate: string, endDate: string): Promise<MonthSummary> {
  const taskRows = await db.select<{ scheduled: number; done: number }[]>(
    `SELECT COUNT(*) as scheduled, COALESCE(SUM(is_done), 0) as done FROM tasks
     WHERE date >= $1 AND date <= $2 AND ${countsForRate('$3')}`,
    [startDate, endDate, todayStr()]
  );
  const minuteRows = await db.select<{ minutes: number }[]>(
    `SELECT COALESCE(SUM(
       CASE WHEN tte.end_time > tte.start_time THEN
         (CAST(SUBSTR(tte.end_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.end_time, 4, 2) AS INTEGER)) -
         (CAST(SUBSTR(tte.start_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.start_time, 4, 2) AS INTEGER))
       ELSE 0 END
     ), 0) as minutes
     FROM task_time_entries tte
     JOIN tasks t ON t.id = tte.task_id
     WHERE tte.date >= $1 AND tte.date <= $2 AND t.is_done = 1`,
    [startDate, endDate]
  );
  return {
    scheduled: taskRows[0]?.scheduled ?? 0,
    done: taskRows[0]?.done ?? 0,
    minutes: minuteRows[0]?.minutes ?? 0,
  };
}

type SortBy = 'tasks' | 'minutes';

// Mọi task đã xong trong kỳ + mục tiêu nó thuộc về (LEFT JOIN: mục tiêu đã xoá → coi như không thuộc).
// Mục tiêu năm nào chỉ nhận buổi trong năm đó, như thẻ Kế hoạch năm (xem computeGoalTimeStats).
// Lấy khung giờ theo kỳ như queryCategoryStats, để tổng giờ ở đây khớp tổng giờ làm của kỳ.
async function queryGoalShare(db: Database, startDate: string, endDate: string): Promise<GoalShare> {
  const rows = await db.select<DoneTaskRow[]>(
    `SELECT t.id as task_id, g.id as goal_id, g.title as goal_title, g.category as goal_category,
       tte.start_time, tte.end_time
     FROM tasks t
     LEFT JOIN goals g ON g.id = t.goal_id AND g.year = CAST(SUBSTR(t.date, 1, 4) AS INTEGER)
     LEFT JOIN task_time_entries tte ON tte.task_id = t.id AND tte.date >= $1 AND tte.date <= $2
     WHERE t.date >= $1 AND t.date <= $2 AND t.is_done = 1`,
    [startDate, endDate]
  );
  return computeGoalShare(rows);
}

async function queryCategoryStats(db: Database, startDate: string, endDate: string, sortBy: SortBy): Promise<CategoryStat[]> {
  const orderClause = sortBy === 'minutes' ? 'ORDER BY minutes DESC, tasks DESC' : 'ORDER BY tasks DESC, minutes DESC';
  return db.select<CategoryStat[]>(
    `SELECT t.category as category,
       COUNT(DISTINCT t.id) as tasks,
       COUNT(DISTINCT CASE WHEN tte.end_time > tte.start_time THEN tte.date END) as days,
       COALESCE(SUM(
         CASE WHEN tte.end_time > tte.start_time THEN
           (CAST(SUBSTR(tte.end_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.end_time, 4, 2) AS INTEGER)) -
           (CAST(SUBSTR(tte.start_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.start_time, 4, 2) AS INTEGER))
         ELSE 0 END
       ), 0) as minutes
     FROM tasks t
     LEFT JOIN task_time_entries tte ON tte.task_id = t.id AND tte.date >= $1 AND tte.date <= $2
     WHERE t.date >= $1 AND t.date <= $2 AND t.is_done = 1
     GROUP BY t.category
     ${orderClause}`,
    [startDate, endDate]
  );
}

// Category chính của tag trong kỳ (task đã xong nhiều nhất, hòa thì dùng gần nhất) → màu tag trong kỳ đó.
// `dateCond` là điều kiện trên t2.date dùng chung tham số với query ngoài.
const tagCategoryInPeriod = (dateCond: string) => `(
       SELECT t2.category FROM task_tags tt2
       JOIN tasks t2 ON t2.id = tt2.task_id
       WHERE tt2.tag_id = tg.id AND t2.is_done = 1 AND ${dateCond}
       GROUP BY t2.category
       ORDER BY COUNT(*) DESC, MAX(t2.date) DESC
       LIMIT 1
     )`;

async function queryTagStats(db: Database, startDate: string, endDate: string, sortBy: SortBy): Promise<TagStat[]> {
  const orderClause = sortBy === 'minutes' ? 'ORDER BY minutes DESC, tasks DESC' : 'ORDER BY tasks DESC, minutes DESC';
  return db.select<TagStat[]>(
    `SELECT tg.id, tg.name,
       ${tagCategoryInPeriod('t2.date >= $1 AND t2.date <= $2')} as category,
       COUNT(DISTINCT t.id) as tasks,
       COUNT(DISTINCT CASE WHEN tte.end_time > tte.start_time THEN tte.date END) as days,
       COALESCE(SUM(
         CASE WHEN tte.end_time > tte.start_time THEN
           (CAST(SUBSTR(tte.end_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.end_time, 4, 2) AS INTEGER)) -
           (CAST(SUBSTR(tte.start_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.start_time, 4, 2) AS INTEGER))
         ELSE 0 END
       ), 0) as minutes
     FROM tags tg
     JOIN task_tags tt ON tt.tag_id = tg.id
     JOIN tasks t ON t.id = tt.task_id
     LEFT JOIN task_time_entries tte ON tte.task_id = t.id AND tte.date >= $1 AND tte.date <= $2
     WHERE t.date >= $1 AND t.date <= $2 AND t.is_done = 1
     GROUP BY tg.id
     ${orderClause}`,
    [startDate, endDate]
  );
}

export interface HeatmapSlice {
  heatmap: DayActivity[];
  /** 3 tháng gần nhất cho heatmap nhỏ ở Today — theo khoảng ngày, không theo năm (tháng 1 còn cần T11, T12 năm trước) */
  recentActivity: DayActivity[];
  heatmapDurations: DayDuration[];
  heatmapMonthStats: MonthStat[];
  heatmapTopTagHours: { id: number; name: string; category: Category | null; minutes: number } | null;

  // Week tier — top categories/tags this week + previous week (for comparison)
  heatmapWeekCategoryStats: CategoryStat[];
  heatmapWeekCategoryStatsPrev: CategoryStat[];
  heatmapWeekTagStats: TagStat[];
  heatmapWeekTagStatsPrev: TagStat[];

  // Month tier — top categories/tags this month + previous month (for comparison)
  heatmapMonthCategoryStats: CategoryStat[];
  heatmapMonthCategoryStatsPrev: CategoryStat[];
  heatmapMonthTagStats: TagStat[];
  heatmapMonthTagStatsPrev: TagStat[];

  // Week tier — per-day activity for the navigated week (independent of the year picker)
  heatmapWeekDayActivity: DayActivity[];
  heatmapWeekDayDurations: DayDuration[];

  // Month tier — totals for the navigated month + previous month (independent of the year picker)
  heatmapMonthSummary: MonthSummary;
  heatmapMonthSummaryPrev: MonthSummary;

  loadHeatmap: (year: number) => Promise<void>;
  loadHeatmapDurations: (year: number) => Promise<void>;
  loadHeatmapMonthStats: (year: number) => Promise<void>;
  loadHeatmapTopTagHours: (yearMonthPrefix: string) => Promise<void>;
  loadRecentActivity: () => Promise<void>;
  getStreak: () => Promise<number>;
  /** Chuỗi ngày dài nhất đạt được trong năm, đếm cả phần chuỗi kéo từ năm trước sang */
  getLongestStreak: (year: number) => Promise<number>;

  loadHeatmapWeekCategoryStats: (startDate: string, endDate: string, sortBy: SortBy) => Promise<void>;
  loadHeatmapWeekCategoryStatsPrev: (startDate: string, endDate: string, sortBy: SortBy) => Promise<void>;
  loadHeatmapWeekTagStats: (startDate: string, endDate: string, sortBy: SortBy) => Promise<void>;
  loadHeatmapWeekTagStatsPrev: (startDate: string, endDate: string, sortBy: SortBy) => Promise<void>;

  loadHeatmapMonthCategoryStats: (startDate: string, endDate: string, sortBy: SortBy) => Promise<void>;
  loadHeatmapMonthCategoryStatsPrev: (startDate: string, endDate: string, sortBy: SortBy) => Promise<void>;
  loadHeatmapMonthTagStats: (startDate: string, endDate: string, sortBy: SortBy) => Promise<void>;
  loadHeatmapMonthTagStatsPrev: (startDate: string, endDate: string, sortBy: SortBy) => Promise<void>;

  loadHeatmapWeekDayActivity: (startDate: string, endDate: string) => Promise<void>;
  loadHeatmapWeekDayDurations: (startDate: string, endDate: string) => Promise<void>;
  loadHeatmapMonthSummary: (startDate: string, endDate: string) => Promise<void>;
  loadHeatmapMonthSummaryPrev: (startDate: string, endDate: string) => Promise<void>;

  // Mục Năm: toàn bộ danh mục, tag và thời gian cho mục tiêu của năm đang xem
  heatmapYearCategoryStats: CategoryStat[];
  heatmapYearTagStats: TagStat[];
  heatmapYearGoalShare: GoalShare;
  loadHeatmapYearBreakdown: (year: number) => Promise<void>;

  // Giờ vàng: GOLDEN_LOOKBACK_DAYS ngày tới hết hôm qua (hôm nay chưa xong nên không tính)
  goldenHours: GoldenHours | null;
  /** force = tính lại kể cả khi đã có số liệu tới hôm qua (Heatmap); Day view chỉ cần có là được. */
  loadGoldenHours: (force?: boolean) => Promise<void>;
}

export const createHeatmapSlice: StateCreator<AppState, [], [], HeatmapSlice> = (set, get) => ({
  heatmapYearCategoryStats: [],
  heatmapYearTagStats: [],
  heatmapYearGoalShare: EMPTY_GOAL_SHARE,
  goldenHours: null,

  heatmap: [],
  recentActivity: [],
  heatmapDurations: [],
  heatmapMonthStats: [],
  heatmapTopTagHours: null,

  heatmapWeekCategoryStats: [],
  heatmapWeekCategoryStatsPrev: [],
  heatmapWeekTagStats: [],
  heatmapWeekTagStatsPrev: [],

  heatmapMonthCategoryStats: [],
  heatmapMonthCategoryStatsPrev: [],
  heatmapMonthTagStats: [],
  heatmapMonthTagStatsPrev: [],

  heatmapWeekDayActivity: [],
  heatmapWeekDayDurations: [],
  heatmapMonthSummary: EMPTY_MONTH_SUMMARY,
  heatmapMonthSummaryPrev: EMPTY_MONTH_SUMMARY,

  loadHeatmap: async (year) => {
    if (!isTauri()) { set({ heatmap: dbGetHeatmap(year) }); return; }
    const db = await getDb();
    const rows = await db.select<DayActivity[]>(
      `SELECT date, COUNT(*) as count FROM tasks
       WHERE is_done = 1 AND date LIKE $1
       GROUP BY date`,
      [`${year}-%`]
    );
    set({ heatmap: rows });
  },

  loadRecentActivity: async () => {
    const now = new Date();
    const from = format(startOfMonth(subMonths(now, 2)), 'yyyy-MM-dd');
    const to = format(endOfMonth(now), 'yyyy-MM-dd');
    if (!isTauri()) { set({ recentActivity: dbGetDayActivity(from, to) }); return; }
    set({ recentActivity: await queryDayActivity(await getDb(), from, to) });
  },

  loadHeatmapDurations: async (year) => {
    if (!isTauri()) { set({ heatmapDurations: [] }); return; }
    const db = await getDb();
    const rows = await db.select<DayDuration[]>(
      `SELECT tte.date,
         COALESCE(SUM(
           (CAST(SUBSTR(tte.end_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.end_time, 4, 2) AS INTEGER)) -
           (CAST(SUBSTR(tte.start_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.start_time, 4, 2) AS INTEGER))
         ), 0) as minutes
       FROM task_time_entries tte
       JOIN tasks t ON t.id = tte.task_id
       WHERE tte.date LIKE $1 AND tte.end_time > tte.start_time AND t.is_done = 1
       GROUP BY tte.date`,
      [`${year}-%`]
    );
    set({ heatmapDurations: rows });
  },

  loadHeatmapMonthStats: async (year) => {
    if (!isTauri()) { set({ heatmapMonthStats: [] }); return; }
    const db = await getDb();
    const rows = await db.select<MonthStat[]>(
      `SELECT
         CAST(SUBSTR(date, 6, 2) AS INTEGER) as month,
         COUNT(*) as scheduled,
         SUM(is_done) as done
       FROM tasks
       WHERE date LIKE $1 AND ${countsForRate('$2')}
       GROUP BY month
       ORDER BY month`,
      [`${year}-%`, todayStr()]
    );
    set({ heatmapMonthStats: rows });
  },

  loadHeatmapTopTagHours: async (yearMonthPrefix) => {
    if (!isTauri()) { set({ heatmapTopTagHours: null }); return; }
    const db = await getDb();
    const rows = await db.select<{ id: number; name: string; category: Category | null; minutes: number }[]>(
      `SELECT tg.id, tg.name,
         ${tagCategoryInPeriod('t2.date LIKE $1')} as category,
         COALESCE(SUM(
           CASE WHEN tte.end_time > tte.start_time THEN
             (CAST(SUBSTR(tte.end_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.end_time, 4, 2) AS INTEGER)) -
             (CAST(SUBSTR(tte.start_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.start_time, 4, 2) AS INTEGER))
           ELSE 0 END
         ), 0) as minutes
       FROM tags tg
       JOIN task_tags tt ON tt.tag_id = tg.id
       JOIN tasks t ON t.id = tt.task_id
       LEFT JOIN task_time_entries tte ON tte.task_id = t.id AND tte.date LIKE $1
       WHERE tte.end_time > tte.start_time AND t.is_done = 1
       GROUP BY tg.id
       ORDER BY minutes DESC
       LIMIT 1`,
      [`${yearMonthPrefix}%`]
    );
    set({ heatmapTopTagHours: rows.length > 0 && rows[0].minutes > 0 ? rows[0] : null });
  },

  getStreak: async () => {
    if (!isTauri()) return dbGetStreak();
    const db = await getDb();
    const rows = await db.select<{ date: string }[]>(
      `SELECT DISTINCT date FROM tasks WHERE is_done = 1 ORDER BY date DESC`
    );
    if (rows.length === 0) return 0;
    let streak = 0;
    let cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    for (const row of rows) {
      const d = new Date(row.date + 'T00:00:00');
      const diff = Math.round((cursor.getTime() - d.getTime()) / 86400000);
      if (diff > 1) break;
      streak++;
      cursor = d;
    }
    return streak;
  },

  getLongestStreak: async (year) => {
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    if (!isTauri()) return longestStreakSince(dbGetDoneDates(to), from);
    const db = await getDb();
    const rows = await db.select<{ date: string }[]>(
      `SELECT DISTINCT date FROM tasks WHERE is_done = 1 AND date <= $1 ORDER BY date`,
      [to]
    );
    return longestStreakSince(rows.map((r) => r.date), from);
  },

  loadHeatmapWeekCategoryStats: async (startDate, endDate, sortBy) => {
    if (!isTauri()) { set({ heatmapWeekCategoryStats: [] }); return; }
    const db = await getDb();
    set({ heatmapWeekCategoryStats: await queryCategoryStats(db, startDate, endDate, sortBy) });
  },
  loadHeatmapWeekCategoryStatsPrev: async (startDate, endDate, sortBy) => {
    if (!isTauri()) { set({ heatmapWeekCategoryStatsPrev: [] }); return; }
    const db = await getDb();
    set({ heatmapWeekCategoryStatsPrev: await queryCategoryStats(db, startDate, endDate, sortBy) });
  },
  loadHeatmapWeekTagStats: async (startDate, endDate, sortBy) => {
    if (!isTauri()) { set({ heatmapWeekTagStats: [] }); return; }
    const db = await getDb();
    set({ heatmapWeekTagStats: await queryTagStats(db, startDate, endDate, sortBy) });
  },
  loadHeatmapWeekTagStatsPrev: async (startDate, endDate, sortBy) => {
    if (!isTauri()) { set({ heatmapWeekTagStatsPrev: [] }); return; }
    const db = await getDb();
    set({ heatmapWeekTagStatsPrev: await queryTagStats(db, startDate, endDate, sortBy) });
  },

  loadHeatmapMonthCategoryStats: async (startDate, endDate, sortBy) => {
    if (!isTauri()) { set({ heatmapMonthCategoryStats: [] }); return; }
    const db = await getDb();
    set({ heatmapMonthCategoryStats: await queryCategoryStats(db, startDate, endDate, sortBy) });
  },
  loadHeatmapMonthCategoryStatsPrev: async (startDate, endDate, sortBy) => {
    if (!isTauri()) { set({ heatmapMonthCategoryStatsPrev: [] }); return; }
    const db = await getDb();
    set({ heatmapMonthCategoryStatsPrev: await queryCategoryStats(db, startDate, endDate, sortBy) });
  },
  loadHeatmapMonthTagStats: async (startDate, endDate, sortBy) => {
    if (!isTauri()) { set({ heatmapMonthTagStats: [] }); return; }
    const db = await getDb();
    set({ heatmapMonthTagStats: await queryTagStats(db, startDate, endDate, sortBy) });
  },
  loadHeatmapMonthTagStatsPrev: async (startDate, endDate, sortBy) => {
    if (!isTauri()) { set({ heatmapMonthTagStatsPrev: [] }); return; }
    const db = await getDb();
    set({ heatmapMonthTagStatsPrev: await queryTagStats(db, startDate, endDate, sortBy) });
  },

  loadHeatmapWeekDayActivity: async (startDate, endDate) => {
    if (!isTauri()) { set({ heatmapWeekDayActivity: [] }); return; }
    const db = await getDb();
    set({ heatmapWeekDayActivity: await queryDayActivity(db, startDate, endDate) });
  },
  loadHeatmapWeekDayDurations: async (startDate, endDate) => {
    if (!isTauri()) { set({ heatmapWeekDayDurations: [] }); return; }
    const db = await getDb();
    const rows = await db.select<DayDuration[]>(
      `SELECT tte.date,
         COALESCE(SUM(
           CASE WHEN tte.end_time > tte.start_time THEN
             (CAST(SUBSTR(tte.end_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.end_time, 4, 2) AS INTEGER)) -
             (CAST(SUBSTR(tte.start_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(tte.start_time, 4, 2) AS INTEGER))
           ELSE 0 END
         ), 0) as minutes
       FROM task_time_entries tte
       JOIN tasks t ON t.id = tte.task_id
       WHERE tte.date >= $1 AND tte.date <= $2 AND t.is_done = 1
       GROUP BY tte.date`,
      [startDate, endDate]
    );
    set({ heatmapWeekDayDurations: rows });
  },
  loadHeatmapMonthSummary: async (startDate, endDate) => {
    if (!isTauri()) { set({ heatmapMonthSummary: EMPTY_MONTH_SUMMARY }); return; }
    const db = await getDb();
    set({ heatmapMonthSummary: await queryMonthSummary(db, startDate, endDate) });
  },
  loadHeatmapMonthSummaryPrev: async (startDate, endDate) => {
    if (!isTauri()) { set({ heatmapMonthSummaryPrev: EMPTY_MONTH_SUMMARY }); return; }
    const db = await getDb();
    set({ heatmapMonthSummaryPrev: await queryMonthSummary(db, startDate, endDate) });
  },

  loadHeatmapYearBreakdown: async (year) => {
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    if (!isTauri()) {
      set({ heatmapYearCategoryStats: [], heatmapYearTagStats: [], heatmapYearGoalShare: computeGoalShare(dbGetDoneTaskRows(from, to)) });
      return;
    }
    const db = await getDb();
    const [categories, tags, goalShare] = await Promise.all([
      queryCategoryStats(db, from, to, 'minutes'),
      queryTagStats(db, from, to, 'minutes'),
      queryGoalShare(db, from, to),
    ]);
    if (get().selectedYear !== year) return; // đã bấm sang năm khác trong lúc chờ
    set({ heatmapYearCategoryStats: categories, heatmapYearTagStats: tags, heatmapYearGoalShare: goalShare });
  },

  loadGoldenHours: async (force = false) => {
    const now = new Date();
    const to = format(subDays(now, 1), 'yyyy-MM-dd');
    const from = format(subDays(now, GOLDEN_LOOKBACK_DAYS), 'yyyy-MM-dd');
    if (!force && get().goldenHours?.to === to) return;
    let slots: ScheduledSlot[];
    if (!isTauri()) {
      slots = dbGetScheduledSlots(from, to);
    } else {
      const db = await getDb();
      slots = await db.select<ScheduledSlot[]>(
        `SELECT tte.date, tte.start_time, tte.end_time, t.is_done, t.category
         FROM task_time_entries tte
         JOIN tasks t ON t.id = tte.task_id
         WHERE tte.date >= $1 AND tte.date <= $2`,
        [from, to]
      );
    }
    set({ goldenHours: computeGoldenHours(slots, from, to) });
  },
});
