import type { Category, GoalShare, GoalTimeStat } from '../types';

// Thời gian cho mục tiêu = phút theo khung giờ của task ĐÃ XONG có gắn goal_id — cùng cách
// đếm "giờ làm" với Heatmap/Lịch (khung đã lên lịch của việc đã tick xong).

export function entryMinutes(start: string | null, end: string | null): number {
  if (!start || !end || end <= start) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}

/** Một task gắn mục tiêu, kèm khung giờ của chính ngày đó (nếu có). */
export interface GoalTaskRow {
  goal_id: number;
  goal_year: number;
  date: string;
  is_done: number;
  start_time: string | null;
  end_time: string | null;
}

export interface GoalTimeRange {
  today: string;
  weekStart: string;
  weekEnd: string;
  quarterStart: string;
  quarterEnd: string;
}

// Mục tiêu năm nào chỉ tính các buổi trong năm đó. Task gốc của chuỗi lặp vừa giữ cài đặt lặp
// vừa là buổi đầu tiên: chuyển chuỗi sang mục tiêu năm mới là kéo theo cả buổi cũ của năm trước
// (từng làm thẻ 2027 báo "187 ngày chưa động tới"). Dòng khác năm vẫn tạo stat rỗng, để thẻ hiện
// "Chưa có việc nào xong" thay vì "Chưa có việc nào gắn mục tiêu".
export function computeGoalTimeStats(rows: GoalTaskRow[], range: GoalTimeRange): Record<number, GoalTimeStat> {
  const out: Record<number, GoalTimeStat> = {};
  for (const r of rows) {
    const s = (out[r.goal_id] ??= {
      goal_id: r.goal_id, weekMins: 0, quarterMins: 0, totalMins: 0, doneTasks: 0, lastDate: null, nextDate: null,
    });
    if (Number(r.date.slice(0, 4)) !== r.goal_year) continue;
    if (r.is_done) {
      const mins = entryMinutes(r.start_time, r.end_time);
      s.totalMins += mins;
      s.doneTasks += 1;
      if (r.date >= range.weekStart && r.date <= range.weekEnd) s.weekMins += mins;
      if (r.date >= range.quarterStart && r.date <= range.quarterEnd) s.quarterMins += mins;
      if (!s.lastDate || r.date > s.lastDate) s.lastDate = r.date;
    } else if (r.start_time && r.date >= range.today && (!s.nextDate || r.date < s.nextDate)) {
      // Chỉ tính việc đã xếp lên timeline — bản lặp nằm chờ trong khay chưa phải "đã lên lịch"
      s.nextDate = r.date;
    }
  }
  return out;
}

/** Một task đã xong trong kỳ (goal_id null = không thuộc mục tiêu nào / mục tiêu đã xoá / mục tiêu của năm khác). */
export interface DoneTaskRow {
  task_id: number;
  goal_id: number | null;
  goal_title: string | null;
  goal_category: Category | null;
  start_time: string | null;
  end_time: string | null;
}

export function computeGoalShare(rows: DoneTaskRow[]): GoalShare {
  const byGoal = new Map<number, GoalShare['goals'][number]>();
  const seen = new Set<number>(); // task có nhiều khung giờ ra nhiều dòng → chỉ đếm 1 task
  let totalMinutes = 0;
  for (const r of rows) {
    const firstRow = !seen.has(r.task_id);
    seen.add(r.task_id);
    const mins = entryMinutes(r.start_time, r.end_time);
    totalMinutes += mins;
    if (r.goal_id == null || r.goal_title == null || r.goal_category == null) continue;
    const g = byGoal.get(r.goal_id) ?? { goal_id: r.goal_id, title: r.goal_title, category: r.goal_category, tasks: 0, minutes: 0 };
    if (firstRow) g.tasks += 1;
    g.minutes += mins;
    byGoal.set(r.goal_id, g);
  }
  return {
    totalTasks: seen.size,
    totalMinutes,
    goals: [...byGoal.values()].sort((a, b) => b.minutes - a.minutes || b.tasks - a.tasks),
  };
}

export const EMPTY_GOAL_SHARE: GoalShare = { totalTasks: 0, totalMinutes: 0, goals: [] };
