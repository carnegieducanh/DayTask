export type Category = 'work' | 'personal' | 'health' | 'learn' | 'creative' | 'mindfulness' | 'finance' | 'other';
export type Priority = 'high' | 'mid' | 'low';
export type GoalStatus = 'todo' | 'doing' | 'done';
export type Quarter = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'full';

export interface Task {
  id: number;
  title: string;
  description: string | null;
  category: Category;
  date: string;
  is_done: number;
  repeat_daily: number;
  series_id: number | null;
  repeat_end_date: string | null;
  created_at: string;
  color: string | null;
  deck_position: number | null;
  // Lịch lặp theo thứ/giờ (JSON, xem utils/repeatSchedule.ts). Cột chỉ nằm trên
  // template; khi đọc ra, instance được gán lịch của template để modal hiện đúng.
  repeat_days: string | null;
  // Mục tiêu năm mà task phục vụ (goals.id), null = không thuộc mục tiêu nào.
  goal_id: number | null;
}

export interface NewTask {
  title: string;
  description?: string;
  category: Category;
  date: string;
  repeat_daily?: number;
  repeat_days?: string | null;
  goal_id?: number | null;
}

export interface TaskUpdate {
  title?: string;
  description?: string | null;
  category?: Category;
  is_done?: number;
  repeat_daily?: number;
  repeat_end_date?: string | null;
  color?: string | null;
  repeat_days?: string | null;
  goal_id?: number | null;
}

export interface TaskTimeEntry {
  task_id: number;
  date: string;
  start_time: string;
  end_time: string;
}

export interface Goal {
  id: number;
  title: string;
  description: string | null;
  category: Category;
  priority: Priority;
  year: number;
  quarters: Quarter[];
  status: GoalStatus;
  progress: number;
  position: number;
  created_at: string;
}

export interface NewGoal {
  title: string;
  description?: string;
  category: Category;
  priority?: Priority;
  year: number;
  quarters: Quarter[];
  status?: GoalStatus;
}

export interface GoalUpdate {
  title?: string;
  description?: string;
  category?: Category;
  priority?: Priority;
  quarters?: Quarter[];
  status?: GoalStatus;
  progress?: number;
  position?: number;
}

/** Thời gian đã bỏ ra cho một mục tiêu — tính từ task đã xong có gắn goal_id (phút theo khung giờ),
 *  chỉ các buổi trong đúng năm của mục tiêu. */
export interface GoalTimeStat {
  goal_id: number;
  weekMins: number;     // tuần hiện tại (CN → T7)
  quarterMins: number;  // quý hiện tại
  totalMins: number;    // cả năm của mục tiêu
  doneTasks: number;
  lastDate: string | null;  // ngày gần nhất có task xong
  nextDate: string | null;  // ngày sớm nhất từ hôm nay có task chưa xong
}

/** Một mục tiêu trong khối "Thời gian cho mục tiêu năm" của Heatmap. */
export interface GoalShareItem {
  goal_id: number;
  title: string;
  category: Category;
  tasks: number;
  minutes: number;
}

export interface GoalShare {
  totalTasks: number;    // mọi task đã xong trong kỳ
  totalMinutes: number;
  goals: GoalShareItem[];
}

/** Một khung giờ đã xếp lịch (dùng để tính giờ vàng). */
export interface ScheduledSlot {
  date: string;
  start_time: string;
  end_time: string;
  is_done: number;
  category: Category;
}

export interface GoalChecklistItem {
  id: number;
  goal_id: number;
  text: string;
  is_done: number;
  position: number;
}

export interface DayActivity {
  date: string;
  count: number;
}

export interface DayDuration {
  date: string;
  minutes: number;
}

export interface TagStat {
  id: number;
  name: string;
  /** category có nhiều task đã xong nhất của tag trong kỳ → màu tag (null thì dùng màu chung, hooks/useTagColor) */
  category: Category | null;
  tasks: number;
  days: number;
  minutes: number;
}

export interface CategoryStat {
  category: Category;
  tasks: number;
  days: number;
  minutes: number;
}

// scheduled = mẫu số của tỷ lệ hoàn thành (xem countsForRate trong heatmapSlice)
export interface MonthStat {
  month: number;
  scheduled: number;
  done: number;
}

export interface MonthSummary {
  scheduled: number;
  done: number;
  minutes: number;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
  created_at: string;
}

export type Tab = 'today' | 'focus' | 'kanban' | 'vision' | 'heatmap' | 'calendar' | 'journal' | 'quotes' | 'books' | 'projects';
/** Tab có mặt trên thanh điều hướng ('focus' mở bằng logo hoặc phím Space). */
export type NavTab = Exclude<Tab, 'focus'>;

// ── Vision (Tầm nhìn) ──
export type AimKind = 'score' | 'level' | 'amount' | 'checklist';
export type AimStatus = 'not_started' | 'in_progress' | 'achieved';

export interface Vision {
  id: number;
  title: string;
  target_date: string;       // 'YYYY-MM-DD'
  start_date: string;        // ngày lập — mốc đầu của thanh "thời gian đã qua"
  motto: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface NewVision {
  title: string;
  target_date: string;
  start_date: string;
  motto?: string | null;
}

// level: các bậc thấp → cao; bậc có `parts` thì xong khi mọi part xong.
// checklist: mỗi phần tử là 1 việc (parts luôn rỗng).
export interface AimItem {
  name: string;
  done: boolean;
  parts: { name: string; done: boolean }[];
}

export interface VisionAim {
  id: number;
  vision_id: number;
  title: string;
  category: Category;
  kind: AimKind;
  preset: string | null;
  scale_min: number | null;
  scale_max: number | null;
  target_value: number | null;  // score/amount: giá trị đích; level: index bậc mục tiêu
  unit: string | null;
  items: AimItem[];
  status: AimStatus;
  achieved_date: string | null;
  next_step: string | null;
  next_date: string | null;     // 'YYYY-MM'
  position: number;
  created_at: string;
}

export type NewVisionAim = Omit<VisionAim, 'id' | 'position' | 'created_at' | 'achieved_date'>;

export interface VisionAimLog {
  id: number;
  aim_id: number;
  date: string;
  value: number;
  note: string | null;
}

export type JournalType = 'gratitude' | 'lesson';

export interface JournalEntry {
  id: number;
  date: string;
  type: JournalType;
  items: string[];
  created_at: string;
  updated_at: string;
}

export interface JournalStats {
  gratitudeDays: number;
  lessonDays: number;
}
export interface VocabWord {
  id: number;
  word: string;
  ipa: string;
  meaning: string;
  meaning_en: string;
  position: number;
  created_at: string;
}

export type QuoteHeroMode = 'random_daily' | 'manual' | 'random_favorites';

export interface Quote {
  id: number;
  text: string;
  author: string | null;
  language: string;
  is_favorite: number;
  tags: string[];
  created_at: string;
}

export interface NewQuote {
  text: string;
  author?: string;
  language: string;
  tags?: string[];
}

export type BookStatus = 'reading' | 'finished' | 'want_to_read';

export interface Book {
  id: number;
  title: string;
  author: string | null;
  cover_image: string | null;
  status: BookStatus;
  started_date: string | null;
  finished_date: string | null;
  notes: string | null;
  tags: string[];
  created_at: string;
}

export interface NewBook {
  title: string;
  author?: string | null;
  cover_image?: string | null;
  status: BookStatus;
  started_date?: string | null;
  finished_date?: string | null;
  notes?: string | null;
  tags?: string[];
}

export type ProjectStatus = 'in_progress' | 'completed';
export type ProjectCategory = 'product' | 'figma' | 'piano';

export interface ProjectFolder {
  id: number;
  name: string;
  category: ProjectCategory;
  cover_image: string | null;
  cover_position: string | null;
  project_count: number;
  last_activity: string | null;
  created_at: string;
}

export interface FolderTag {
  id: number;
  name: string;
  project_count: number;
}

export interface Project {
  id: number;
  title: string;
  category: ProjectCategory;
  status: ProjectStatus;
  start_date: string | null;
  completed_date: string | null;
  notes: string | null;
  link_repo: string | null;
  link_youtube: string | null;
  composer: string | null;
  cover_image: string | null;
  cover_image_thumb: string | null;
  cover_position: string | null;
  folders: string[];
  created_at: string;
}

export interface NewProject {
  title: string;
  category: ProjectCategory;
  status: ProjectStatus;
  start_date?: string | null;
  completed_date?: string | null;
  notes?: string | null;
  cover_image?: string | null;
  cover_image_thumb?: string | null;
  link_repo?: string | null;
  link_youtube?: string | null;
  composer?: string | null;
  folders: string[];
}

export type Theme = 'light' | 'dark';
export type Language = 'vi' | 'en';
export type AccentColor = 'blue' | 'orange' | 'green' | 'purple' | 'red' | 'yellow' | 'custom';
export type CategoryColors = Record<Category, string>;
