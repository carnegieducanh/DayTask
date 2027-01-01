// In-memory mock database used when running in browser (no Tauri/SQLite)
import { addDays, format, subDays } from 'date-fns';
import type { Task, Goal, DayActivity, GoalChecklistItem, TaskTimeEntry, Tag, ScheduledSlot } from '../types';
import type { GoalTaskRow, DoneTaskRow } from '../utils/goalTime';
import { repeatSlotOn } from '../utils/repeatSchedule';
import type { TagCategoryRow } from '../utils/tagColor';

export const isTauri = () =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let _nextTaskId = 200;
let _nextGoalId = 100;

const today = format(new Date(), 'yyyy-MM-dd');

// ---------- seed tasks ----------

export const mockTasks: Task[] = [
  { id: 1, title: 'Họp team sprint planning', description: 'Discuss sprint goals and assign tickets', category: 'work', date: today, is_done: 0, repeat_daily: 0, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: null },
  { id: 2, title: 'Đọc sách 30 phút', description: 'Atomic Habits — chương 7', category: 'personal', date: today, is_done: 0, repeat_daily: 0, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: null },
  { id: 3, title: 'Tập thể dục buổi sáng', description: 'Chạy bộ 5km + stretch', category: 'health', date: today, is_done: 1, repeat_daily: 0, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: null },
  { id: 4, title: 'Review code pull request', description: 'PR #42 — refactor auth module', category: 'work', date: today, is_done: 1, repeat_daily: 0, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: null },
  { id: 5, title: 'Gửi báo cáo tuần', description: 'Tổng kết KPI tuần, gửi cho manager', category: 'work', date: today, is_done: 1, repeat_daily: 0, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: null },
  { id: 6, title: 'Viết blog post kỹ thuật', description: 'Chủ đề: Zustand vs Redux — so sánh thực tế', category: 'creative', date: today, is_done: 0, repeat_daily: 0, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: 9 },
  // Template for recurring task — series_id = null means it IS the template
  { id: 7, title: 'Thiền buổi sáng', description: 'Thở sâu + body scan 15 phút', category: 'mindfulness', date: today, is_done: 1, repeat_daily: 1, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: null },
  { id: 8, title: 'Lên kế hoạch sprint Q3', description: 'Roadmap tính năng, ước tính effort từng item', category: 'work', date: today, is_done: 0, repeat_daily: 0, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: null },
  { id: 9, title: 'Học tiếng Anh 1 tiếng', description: 'Luyện nghe IELTS Listening test 3', category: 'learn', date: today, is_done: 0, repeat_daily: 0, series_id: null, repeat_end_date: null, created_at: today, color: null, deck_position: null, repeat_days: null, goal_id: 1 },
];

const MOCK_TIME_ENTRIES_KEY = 'mock_time_entries_v4';

// Task mẫu 90 ngày qua: gắn xen kẽ vài mục tiêu (null = việc khác) để Kế hoạch năm / Heatmap
// có số liệu, và đặt giờ dồn vào buổi sáng + đầu chiều để "Giờ vàng" có dữ liệu ở trình duyệt.
const MOCK_PAST_GOALS: (number | null)[] = [6, null, 9, null, 1, 6, null];
const MOCK_PAST_STARTS = ['08:00', '09:00', '14:30', '10:00', '15:00', '20:30', '07:30', '09:30'];

function loadMockTimeEntries(): TaskTimeEntry[] {
  try {
    const stored = localStorage.getItem(MOCK_TIME_ENTRIES_KEY);
    if (stored) return JSON.parse(stored);
  } catch {}
  return [
    { task_id: 7, date: today, start_time: '06:30', end_time: '06:45' },
    { task_id: 3, date: today, start_time: '07:00', end_time: '08:00' },
    { task_id: 6, date: today, start_time: '09:00', end_time: '10:00' },
    { task_id: 4, date: today, start_time: '10:00', end_time: '11:00' },
    { task_id: 1, date: today, start_time: '14:00', end_time: '15:30' },
    { task_id: 8, date: today, start_time: '15:30', end_time: '16:00' },
    { task_id: 5, date: today, start_time: '16:00', end_time: '16:30' },
    { task_id: 9, date: today, start_time: '19:00', end_time: '20:00' },
    { task_id: 2, date: today, start_time: '21:00', end_time: '21:30' },
  ];
}

function persistTimeEntries(): void {
  try {
    localStorage.setItem(MOCK_TIME_ENTRIES_KEY, JSON.stringify(mockTimeEntries));
  } catch {}
}

export const mockTimeEntries: TaskTimeEntry[] = loadMockTimeEntries();

// heatmap: past 90 days with varying activity
const heatPattern = [2,0,3,1,4,2,0,1,3,2,4,1,0,3,2,1,4,2,3,0,1,2,4,3,1,0,2,3,1,4,2,0,3,2,4,1,3,0,2,1,4,3,2,0,1,3,2,4,2,0,3,1,4,2,1,3,4,2,0,3,1,2,4,3,0,2,1,3,4,1,2,0,3,1,4,2,0,3,1,2,4,3,0,1,2,3,4,2,1,0];
const hasStoredPastEntries = mockTimeEntries.some((e) => e.date < today);
for (let i = 1; i <= 90; i++) {
  const dateStr = format(subDays(new Date(), i), 'yyyy-MM-dd');
  const count = heatPattern[(i - 1) % heatPattern.length];
  for (let j = 0; j < count; j++) {
    const id = _nextTaskId++;
    const start = MOCK_PAST_STARTS[(i * 3 + j) % MOCK_PAST_STARTS.length];
    // Việc đặt buổi tối thỉnh thoảng bị bỏ dở → "giờ yếu" có dữ liệu
    const isDone = start >= '20:00' && i % 3 === 0 ? 0 : 1;
    mockTasks.push({
      id,
      title: `Task ${j + 1}`,
      description: null,
      category: (['work', 'learn', 'work', 'health', 'creative'] as const)[(i + j) % 5],
      date: dateStr,
      is_done: isDone,
      repeat_daily: 0,
      series_id: null,
      repeat_end_date: null,
      created_at: dateStr,
      color: null,
      deck_position: null,
      repeat_days: null,
      goal_id: MOCK_PAST_GOALS[(i + j) % MOCK_PAST_GOALS.length],
    });
    if (!hasStoredPastEntries) {
      const [h, m] = start.split(':').map(Number);
      const endMin = h * 60 + m + (j % 2 === 0 ? 60 : 90);
      const end = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
      mockTimeEntries.push({ task_id: id, date: dateStr, start_time: start, end_time: end });
    }
  }
}

// ---------- seed goals ----------

export const mockGoals: Goal[] = [
  { id: 1, title: 'Học tiếng Anh IELTS 7.0', description: 'Luyện thi 4 kỹ năng, thi thử mỗi tháng', category: 'learn', priority: 'high', year: 2026, quarters: ['Q3'], status: 'todo', progress: 0, position: 0, created_at: today },
  { id: 2, title: 'Mua xe mới', description: 'Tiết kiệm đủ ngân sách, chọn model phù hợp', category: 'personal', priority: 'mid', year: 2026, quarters: ['Q4'], status: 'todo', progress: 0, position: 1, created_at: today },
  { id: 3, title: 'Tham gia khóa thiền định', description: '10 ngày Vipassana', category: 'health', priority: 'low', year: 2026, quarters: ['Q2'], status: 'todo', progress: 0, position: 2, created_at: today },
  { id: 4, title: 'Hoàn thiện portfolio cá nhân', description: 'Website giới thiệu dự án và kỹ năng', category: 'work', priority: 'mid', year: 2026, quarters: ['Q2'], status: 'todo', progress: 0, position: 3, created_at: today },
  { id: 5, title: 'Tăng cân lên 70kg', description: 'Gym 4 buổi/tuần, chế độ dinh dưỡng', category: 'health', priority: 'high', year: 2026, quarters: ['Q3'], status: 'doing', progress: 55, position: 0, created_at: today },
  { id: 6, title: 'Học Python & Data Science', description: 'Hoàn thành 3 khóa online, làm 2 project', category: 'learn', priority: 'high', year: 2026, quarters: ['Q3', 'Q4'], status: 'doing', progress: 35, position: 1, created_at: today },
  { id: 7, title: 'Tiết kiệm 50 triệu', description: 'Đặt aside 5 triệu/tháng tự động', category: 'personal', priority: 'mid', year: 2026, quarters: ['full'], status: 'doing', progress: 40, position: 2, created_at: today },
  { id: 8, title: 'Đọc 12 cuốn sách', description: 'Mỗi tháng 1 cuốn, ghi chú tóm tắt', category: 'personal', priority: 'low', year: 2026, quarters: ['full'], status: 'doing', progress: 75, position: 3, created_at: today },
  { id: 9, title: 'Ra mắt side project', description: 'App quản lý chi tiêu cá nhân', category: 'work', priority: 'high', year: 2026, quarters: ['Q2'], status: 'doing', progress: 85, position: 4, created_at: today },
  { id: 10, title: 'Lập kế hoạch tài chính năm', description: 'Ngân sách, đầu tư, quỹ khẩn cấp', category: 'personal', priority: 'high', year: 2026, quarters: ['Q1'], status: 'done', progress: 100, position: 0, created_at: today },
  { id: 11, title: 'Khám sức khỏe định kỳ', description: 'Xét nghiệm tổng quát đầu năm', category: 'health', priority: 'low', year: 2026, quarters: ['Q1'], status: 'done', progress: 100, position: 1, created_at: today },
  { id: 12, title: 'Setup môi trường làm việc', description: 'Màn hình, bàn phím cơ, microphone', category: 'work', priority: 'low', year: 2026, quarters: ['Q1'], status: 'done', progress: 100, position: 2, created_at: today },
];

// ---------- seed checklist items ----------

let _nextChecklistId = 1;

export const mockChecklist: GoalChecklistItem[] = [
  // Goal 5 — Tăng cân 70kg (doing, 3/5 done)
  { id: _nextChecklistId++, goal_id: 5, text: 'Đăng ký gym', is_done: 1, position: 0 },
  { id: _nextChecklistId++, goal_id: 5, text: 'Lập chế độ ăn', is_done: 1, position: 1 },
  { id: _nextChecklistId++, goal_id: 5, text: 'Tập 4 buổi/tuần đủ 1 tháng', is_done: 1, position: 2 },
  { id: _nextChecklistId++, goal_id: 5, text: 'Đạt 65kg', is_done: 0, position: 3 },
  { id: _nextChecklistId++, goal_id: 5, text: 'Đạt 70kg', is_done: 0, position: 4 },
  // Goal 8 — Đọc 12 cuốn sách (doing, 9/12 done)
  { id: _nextChecklistId++, goal_id: 8, text: 'Atomic Habits', is_done: 1, position: 0 },
  { id: _nextChecklistId++, goal_id: 8, text: 'Deep Work', is_done: 1, position: 1 },
  { id: _nextChecklistId++, goal_id: 8, text: 'The 4-Hour Workweek', is_done: 1, position: 2 },
  { id: _nextChecklistId++, goal_id: 8, text: 'Thinking, Fast and Slow', is_done: 1, position: 3 },
  { id: _nextChecklistId++, goal_id: 8, text: 'Man\'s Search for Meaning', is_done: 1, position: 4 },
  { id: _nextChecklistId++, goal_id: 8, text: 'The Power of Now', is_done: 1, position: 5 },
  { id: _nextChecklistId++, goal_id: 8, text: 'Ikigai', is_done: 1, position: 6 },
  { id: _nextChecklistId++, goal_id: 8, text: 'Sapiens', is_done: 1, position: 7 },
  { id: _nextChecklistId++, goal_id: 8, text: 'The Alchemist', is_done: 1, position: 8 },
  { id: _nextChecklistId++, goal_id: 8, text: '4000 Weeks', is_done: 0, position: 9 },
  { id: _nextChecklistId++, goal_id: 8, text: 'Psychology of Money', is_done: 0, position: 10 },
  { id: _nextChecklistId++, goal_id: 8, text: 'Essentialism', is_done: 0, position: 11 },
];

// ---------- in-memory ops ----------

// Bản trong bộ nhớ của materializeRepeats (taskSlice.ts): tạo instance còn thiếu của
// chuỗi lặp cho [start, end] theo lịch thứ/giờ; scheduledOnly = chỉ tạo các buổi có giờ.
export function dbMaterializeRepeats(
  start: string,
  end: string,
  scheduledOnly: boolean,
): { task: Task; entry: TaskTimeEntry | null; tagIds: number[] }[] {
  const templates = mockTasks.filter(
    (t) =>
      t.repeat_daily === 1 &&
      t.series_id === null &&
      t.date < end &&
      (t.repeat_end_date === null || t.repeat_end_date >= start) &&
      (!scheduledOnly || t.repeat_days !== null)
  );
  const created: { task: Task; entry: TaskTimeEntry | null; tagIds: number[] }[] = [];
  for (let d = new Date(start + 'T00:00:00'); ; d = addDays(d, 1)) {
    const date = format(d, 'yyyy-MM-dd');
    if (date > end) break;
    for (const tpl of templates) {
      if (tpl.date >= date || (tpl.repeat_end_date && tpl.repeat_end_date < date)) continue;
      if (mockTasks.some((inst) => inst.series_id === tpl.id && inst.date === date)) continue;
      const slot = repeatSlotOn(tpl.repeat_days, date);
      if (!slot || (scheduledOnly && !slot.start)) continue;
      const instance: Task = {
        id: _nextTaskId++,
        title: tpl.title,
        description: null,
        category: tpl.category,
        date,
        is_done: 0,
        repeat_daily: 0,
        series_id: tpl.id,
        repeat_end_date: null,
        created_at: tpl.created_at,
        color: null,
        deck_position: tpl.deck_position,
        repeat_days: tpl.repeat_days,
        goal_id: tpl.goal_id,
      };
      mockTasks.push(instance);
      const tagIds = [...(mockTaskTags[tpl.id] ?? [])];
      if (tagIds.length) mockTaskTags[instance.id] = [...tagIds];
      let entry: TaskTimeEntry | null = null;
      if (slot.start && slot.end) {
        entry = { task_id: instance.id, date, start_time: slot.start, end_time: slot.end };
        mockTimeEntries.push(entry);
        persistTimeEntries();
      }
      created.push({ task: instance, entry: entry && { ...entry }, tagIds });
    }
  }
  return created;
}

export function dbGetTasks(date: string): Task[] {
  return mockTasks.filter((t) => t.date === date).sort((a, b) => a.is_done - b.is_done || a.id - b.id);
}

export function dbAddTask(task: Omit<Task, 'id' | 'created_at'>): Task {
  const t: Task = { ...task, id: _nextTaskId++, created_at: format(new Date(), 'yyyy-MM-dd HH:mm:ss') };
  mockTasks.push(t);
  return t;
}

// Trả về id các instance đã bị xoá (tắt lặp, hoặc đổi lịch thứ/giờ) để store gỡ khỏi state.
export function dbUpdateTask(id: number, updates: Partial<Task>): number[] {
  const task = mockTasks.find((t) => t.id === id);
  if (!task) return [];

  const isSeriesTask = task.repeat_daily === 1 || task.series_id != null;
  const templateId = task.series_id ?? (task.repeat_daily === 1 ? task.id : null);
  const removed: number[] = [];
  const removeWhere = (pred: (t: Task) => boolean) => {
    for (let i = mockTasks.length - 1; i >= 0; i--) {
      const t = mockTasks[i];
      if (!pred(t)) continue;
      removed.push(t.id);
      delete mockTaskTags[t.id];
      mockTasks.splice(i, 1);
    }
    for (let i = mockTimeEntries.length - 1; i >= 0; i--) {
      if (removed.includes(mockTimeEntries[i].task_id)) mockTimeEntries.splice(i, 1);
    }
    persistTimeEntries();
  };

  if (!isSeriesTask || !templateId) {
    Object.assign(task, updates);
    return removed;
  }

  // Đổi lịch thứ/giờ: ghi lên template, xoá instance tương lai chưa xong để tạo lại theo lịch mới
  const turningOff = updates.repeat_daily === 0 && task.repeat_daily === 1;
  const nextSchedule = updates.repeat_days ?? null;
  if ('repeat_days' in updates && !turningOff && nextSchedule !== (task.repeat_days ?? null)) {
    const today = format(new Date(), 'yyyy-MM-dd');
    for (const t of mockTasks) {
      if (t.id === templateId || t.series_id === templateId) t.repeat_days = nextSchedule;
    }
    removeWhere((t) => t.series_id === templateId && t.date > today && t.is_done === 0 && t.id !== id);
  }

  const SERIES_FIELDS = new Set(['title', 'category', 'goal_id']);
  const INSTANCE_FIELDS = new Set(['description', 'is_done']);

  const seriesUpdates = Object.fromEntries(Object.entries(updates).filter(([k]) => SERIES_FIELDS.has(k)));
  const instanceUpdates = Object.fromEntries(Object.entries(updates).filter(([k]) => INSTANCE_FIELDS.has(k)));

  if (Object.keys(seriesUpdates).length > 0) {
    const tpl = mockTasks.find((t) => t.id === templateId);
    if (tpl) Object.assign(tpl, seriesUpdates);
    for (const inst of mockTasks) {
      if (inst.series_id === templateId && inst.date >= task.date) Object.assign(inst, seriesUpdates);
    }
  }

  if (Object.keys(instanceUpdates).length > 0) Object.assign(task, instanceUpdates);

  // Handle repeat_daily toggle
  if ('repeat_daily' in updates) {
    if (turningOff) {
      // Convert template to regular task and delete all instances
      const tpl = mockTasks.find((t) => t.id === templateId);
      if (tpl) {
        tpl.repeat_daily = 0;
        tpl.repeat_end_date = null;
        tpl.repeat_days = null;
      }
      removeWhere((t) => t.series_id === templateId);
    } else if (updates.repeat_daily === 1 && task.repeat_daily === 0 && task.series_id == null) {
      task.repeat_daily = 1;
    }
  }
  return removed;
}

export function dbReorderDeckTasks(orderedTaskIds: number[], date: string): void {
  orderedTaskIds.forEach((id, i) => {
    const task = mockTasks.find((t) => t.id === id);
    if (!task) return;
    task.deck_position = i;

    // Recurring task: carry this order onto the template + future instances too,
    // so the deck stays arranged the same way on days not reordered yet.
    const templateId = task.series_id ?? (task.repeat_daily === 1 ? task.id : null);
    if (templateId) {
      for (const t of mockTasks) {
        if (t.id === templateId || (t.series_id === templateId && t.date >= date)) {
          t.deck_position = i;
        }
      }
    }
  });
}

export function dbDeleteTask(id: number): void {
  const task = mockTasks.find((t) => t.id === id);
  if (!task) return;

  const isSeriesTask = task.repeat_daily === 1 || task.series_id != null;
  const templateId = task.series_id ?? (task.repeat_daily === 1 ? task.id : null);

  if (isSeriesTask && templateId) {
    const tpl = mockTasks.find((t) => t.id === templateId);
    const templateStartDate = tpl?.date;

    if (!templateStartDate || task.date <= templateStartDate) {
      // Delete entire series
      const idsToDelete = new Set(
        mockTasks.filter((t) => t.id === templateId || t.series_id === templateId).map((t) => t.id)
      );
      for (const tid of idsToDelete) delete mockTaskTags[tid];
      for (let i = mockTasks.length - 1; i >= 0; i--) {
        if (idsToDelete.has(mockTasks[i].id)) mockTasks.splice(i, 1);
      }
    } else {
      // Stop series from task.date onwards
      const yesterday = format(subDays(new Date(task.date + 'T00:00:00'), 1), 'yyyy-MM-dd');
      if (tpl) tpl.repeat_end_date = yesterday;
      for (let i = mockTasks.length - 1; i >= 0; i--) {
        if (mockTasks[i].series_id === templateId && mockTasks[i].date >= task.date) {
          delete mockTaskTags[mockTasks[i].id];
          mockTasks.splice(i, 1);
        }
      }
    }
  } else {
    const idx = mockTasks.findIndex((t) => t.id === id);
    if (idx !== -1) {
      delete mockTaskTags[id];
      mockTasks.splice(idx, 1);
      for (let i = mockTimeEntries.length - 1; i >= 0; i--) {
        if (mockTimeEntries[i].task_id === id) mockTimeEntries.splice(i, 1);
      }
      persistTimeEntries();
    }
  }
}

export function dbGetGoals(year: number): Goal[] {
  return mockGoals
    .filter((g) => g.year === year)
    .sort((a, b) => {
      const order = { todo: 0, doing: 1, done: 2 };
      return order[a.status] - order[b.status] || a.position - b.position;
    });
}

export function dbAddGoal(goal: Omit<Goal, 'id' | 'created_at'>): Goal {
  const g: Goal = { ...goal, id: _nextGoalId++, created_at: format(new Date(), 'yyyy-MM-dd HH:mm:ss') };
  mockGoals.push(g);
  return g;
}

export function dbUpdateGoal(id: number, updates: Partial<Goal>): void {
  const idx = mockGoals.findIndex((g) => g.id === id);
  if (idx !== -1) Object.assign(mockGoals[idx], updates);
}

export function dbDeleteGoal(id: number): void {
  const idx = mockGoals.findIndex((g) => g.id === id);
  if (idx !== -1) mockGoals.splice(idx, 1);
}

export function dbGetChecklistItems(goalId: number): GoalChecklistItem[] {
  return mockChecklist.filter((i) => i.goal_id === goalId).sort((a, b) => a.position - b.position);
}

export function dbGetAllChecklistItems(): GoalChecklistItem[] {
  return mockChecklist;
}

export function dbAddChecklistItem(goalId: number, text: string): GoalChecklistItem {
  const maxPos = mockChecklist.filter((i) => i.goal_id === goalId).reduce((m, i) => Math.max(m, i.position), -1);
  const item: GoalChecklistItem = { id: _nextChecklistId++, goal_id: goalId, text, is_done: 0, position: maxPos + 1 };
  mockChecklist.push(item);
  return item;
}

export function dbToggleChecklistItem(id: number): void {
  const item = mockChecklist.find((i) => i.id === id);
  if (item) item.is_done = item.is_done ? 0 : 1;
}

export function dbUpdateChecklistItem(id: number, text: string): void {
  const item = mockChecklist.find((i) => i.id === id);
  if (item) item.text = text;
}

export function dbDeleteChecklistItem(id: number): void {
  const idx = mockChecklist.findIndex((i) => i.id === id);
  if (idx !== -1) mockChecklist.splice(idx, 1);
}

export function dbDeleteChecklistItemsByGoal(goalId: number): void {
  for (let i = mockChecklist.length - 1; i >= 0; i--) {
    if (mockChecklist[i].goal_id === goalId) mockChecklist.splice(i, 1);
  }
}

export function dbGetCalendarTasks(startDate: string, endDate: string): Task[] {
  return mockTasks
    .filter((t) => t.date >= startDate && t.date <= endDate)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function dbGetHeatmap(year: number): DayActivity[] {
  return dbGetDayActivity(`${year}-01-01`, `${year}-12-31`);
}

export function dbGetDayActivity(start: string, end: string): DayActivity[] {
  const map = new Map<string, number>();
  for (const t of mockTasks) {
    if (t.is_done && t.date >= start && t.date <= end) {
      map.set(t.date, (map.get(t.date) ?? 0) + 1);
    }
  }
  return Array.from(map.entries()).map(([date, count]) => ({ date, count }));
}

export function dbGetTimeEntries(date: string): TaskTimeEntry[] {
  return mockTimeEntries.filter((e) => e.date === date);
}

export function dbGetCalendarTimeEntries(startDate: string, endDate: string): TaskTimeEntry[] {
  return mockTimeEntries.filter((e) => e.date >= startDate && e.date <= endDate);
}

export function dbSaveTimeEntry(taskId: number, date: string, startTime: string, endTime: string): void {
  const idx = mockTimeEntries.findIndex((e) => e.task_id === taskId && e.date === date);
  if (idx !== -1) {
    mockTimeEntries[idx].start_time = startTime;
    mockTimeEntries[idx].end_time = endTime;
  } else {
    mockTimeEntries.push({ task_id: taskId, date, start_time: startTime, end_time: endTime });
  }
  persistTimeEntries();
}

export function dbDeleteTimeEntry(taskId: number, date: string): void {
  const idx = mockTimeEntries.findIndex((e) => e.task_id === taskId && e.date === date);
  if (idx !== -1) mockTimeEntries.splice(idx, 1);
  persistTimeEntries();
}

// ---------- task ↔ mục tiêu, giờ vàng (bản trong bộ nhớ của các truy vấn trong slice) ----------

function entryOf(taskId: number, date: string): TaskTimeEntry | undefined {
  return mockTimeEntries.find((e) => e.task_id === taskId && e.date === date);
}

export function dbGetGoalTaskRows(goalIds: number[]): GoalTaskRow[] {
  const years = new Map(mockGoals.filter((g) => goalIds.includes(g.id)).map((g) => [g.id, g.year]));
  return mockTasks.flatMap((t) => {
    const year = t.goal_id != null ? years.get(t.goal_id) : undefined;
    if (year === undefined) return [];
    const e = entryOf(t.id, t.date);
    return [{
      goal_id: t.goal_id as number, goal_year: year, date: t.date, is_done: t.is_done,
      start_time: e?.start_time ?? null, end_time: e?.end_time ?? null,
    }];
  });
}

export function dbGetDoneTaskRows(start: string, end: string): DoneTaskRow[] {
  return mockTasks
    .filter((t) => t.is_done === 1 && t.date >= start && t.date <= end)
    .map((t) => {
      const e = entryOf(t.id, t.date);
      const g = t.goal_id != null
        ? mockGoals.find((x) => x.id === t.goal_id && x.year === Number(t.date.slice(0, 4)))
        : undefined;
      return {
        task_id: t.id, goal_id: g ? g.id : null, goal_title: g?.title ?? null, goal_category: g?.category ?? null,
        start_time: e?.start_time ?? null, end_time: e?.end_time ?? null,
      };
    });
}

export function dbGetScheduledSlots(from: string, to: string): ScheduledSlot[] {
  return mockTimeEntries
    .filter((e) => e.date >= from && e.date <= to)
    .flatMap((e) => {
      const t = mockTasks.find((x) => x.id === e.task_id);
      return t ? [{ date: e.date, start_time: e.start_time, end_time: e.end_time, is_done: t.is_done, category: t.category }] : [];
    });
}

export function dbUnlinkGoalTasks(goalId: number): void {
  for (const t of mockTasks) if (t.goal_id === goalId) t.goal_id = null;
}

// ---------- tags ----------

let _nextTagId = 8;

export const mockTags: Tag[] = [
  { id: 1, name: 'Khẩn cấp',  color: '#F87171', created_at: today },
  { id: 2, name: 'Deep Work',  color: '#60A5FA', created_at: today },
  { id: 3, name: 'Họp',        color: '#A78BFA', created_at: today },
  { id: 4, name: 'Học tập',    color: '#34D399', created_at: today },
  { id: 5, name: 'Sức khỏe',   color: '#2DD4BF', created_at: today },
  { id: 6, name: 'Cá nhân',    color: '#FB923C', created_at: today },
  { id: 7, name: 'Nhanh',      color: '#FACC15', created_at: today },
];

// task_id → tag_ids
export const mockTaskTags: Record<number, number[]> = {
  1: [3, 1],    // Họp team:           Họp + Khẩn cấp
  2: [4, 6],    // Đọc sách:           Học tập + Cá nhân
  3: [5],       // Tập thể dục:        Sức khỏe
  4: [2, 1],    // Review code:        Deep Work + Khẩn cấp
  5: [7, 1],    // Gửi báo cáo:        Nhanh + Khẩn cấp
  6: [2, 4],    // Viết blog:          Deep Work + Học tập
  7: [5, 7],    // Thiền:              Sức khỏe + Nhanh
  8: [3, 2],    // Lên kế hoạch:       Họp + Deep Work
  9: [4],       // Học tiếng Anh:      Học tập
};

export function dbGetTags(): Tag[] {
  return [...mockTags];
}

export function dbAddTag(name: string, color: string): Tag {
  const tag: Tag = { id: _nextTagId++, name, color, created_at: format(new Date(), 'yyyy-MM-dd HH:mm:ss') };
  mockTags.push(tag);
  return tag;
}

export function dbUpdateTag(id: number, name: string): void {
  const tag = mockTags.find((t) => t.id === id);
  if (tag) tag.name = name;
}

export function dbDeleteTag(id: number): void {
  const idx = mockTags.findIndex((t) => t.id === id);
  if (idx !== -1) mockTags.splice(idx, 1);
  for (const taskId of Object.keys(mockTaskTags)) {
    const tid = Number(taskId);
    mockTaskTags[tid] = (mockTaskTags[tid] ?? []).filter((tId) => tId !== id);
  }
}

export function dbGetTaskTagsForDate(date: string): Record<number, number[]> {
  const taskIds = new Set(mockTasks.filter((t) => t.date === date).map((t) => t.id));
  const result: Record<number, number[]> = {};
  for (const [taskId, tagIds] of Object.entries(mockTaskTags)) {
    const tid = Number(taskId);
    if (taskIds.has(tid)) result[tid] = [...tagIds];
  }
  return result;
}

export function dbGetCalendarTaskTags(startDate: string, endDate: string): Record<number, number[]> {
  const taskIds = new Set(
    mockTasks.filter((t) => t.date >= startDate && t.date <= endDate).map((t) => t.id)
  );
  const result: Record<number, number[]> = {};
  for (const [taskId, tagIds] of Object.entries(mockTaskTags)) {
    const tid = Number(taskId);
    if (taskIds.has(tid)) result[tid] = [...tagIds];
  }
  return result;
}

/** Giống query `loadTagCategories` (Tauri): đếm task theo (tag, category) để chọn màu tag. */
export function dbGetTagCategoryRows(recentFrom: string): TagCategoryRow[] {
  const byKey = new Map<string, TagCategoryRow>();
  for (const [taskId, tagIds] of Object.entries(mockTaskTags)) {
    const task = mockTasks.find((t) => t.id === Number(taskId));
    if (!task) continue;
    const done = task.is_done === 1 ? 1 : 0;
    const recent = done && task.date >= recentFrom ? 1 : 0;
    for (const tagId of tagIds) {
      const key = `${tagId}|${task.category}`;
      const row = byKey.get(key);
      if (row) {
        row.n_recent += recent;
        row.n_done += done;
        row.n += 1;
        if (task.date > row.last_date) row.last_date = task.date;
      } else {
        byKey.set(key, { tag_id: tagId, category: task.category, n_recent: recent, n_done: done, n: 1, last_date: task.date });
      }
    }
  }
  return [...byKey.values()];
}

export function dbSetTaskTags(taskId: number, tagIds: number[]): void {
  const task = mockTasks.find((t) => t.id === taskId);
  const isSeriesTask = task && (task.repeat_daily === 1 || task.series_id != null);
  const templateId = task?.series_id ?? (task?.repeat_daily === 1 ? taskId : null);
  const fromDate = task?.date;

  if (isSeriesTask && templateId && fromDate) {
    // Update template + all instances from this date onwards
    const affected = mockTasks
      .filter((t) => t.id === templateId || (t.series_id === templateId && t.date >= fromDate))
      .map((t) => t.id);
    for (const id of affected) mockTaskTags[id] = [...tagIds];
  } else {
    mockTaskTags[taskId] = [...tagIds];
  }
}

/** Các ngày có task xong tới hết `end`, tăng dần */
export function dbGetDoneDates(end: string): string[] {
  return [...new Set(mockTasks.filter((t) => t.is_done && t.date <= end).map((t) => t.date))].sort();
}

export function dbGetStreak(): number {
  const dates = [...new Set(mockTasks.filter((t) => t.is_done).map((t) => t.date))].sort().reverse();
  if (!dates.length) return 0;
  let streak = 0;
  let cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  for (const d of dates) {
    const date = new Date(d + 'T00:00:00');
    const diff = Math.round((cursor.getTime() - date.getTime()) / 86400000);
    if (diff > 1) break;
    streak++;
    cursor = date;
  }
  return streak;
}
