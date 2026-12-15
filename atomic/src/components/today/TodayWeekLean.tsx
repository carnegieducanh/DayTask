import { useMemo } from "react";
import { addDays, format, startOfWeek } from "date-fns";
import { useAppStore } from "../../store/appStore";
import { useT } from "../../i18n";
import { useTagColor } from "../../hooks/useTagColor";
import { tagCategoriesInRange } from "../../utils/tagColor";
import { calcRangeCategoryStats, calcRangeTagStats, formatMins } from "../calendar/calendarUtils";
import type { Task, TaskTimeEntry } from "../../types";

const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const sundayOf = (dateStr: string) => startOfWeek(new Date(dateStr + "T00:00:00"), { weekStartsOn: 0 });

type LeanItem = { name: string; color: string; mins: number };

/**
 * Dòng chú thích dưới đồng hồ: tuần THẬT hiện tại (CN→T7, như đồng hồ — không theo
 * selectedDate) nghiêng về danh mục + tag nào. Tính theo giờ của task đã xong, giống
 * chế độ Giờ của Heatmap; danh mục "Khác" không tính (như cột danh mục của Today).
 */
export default function TodayWeekLean({ today }: { today: string }) {
  const t = useT();
  const selectedDate = useAppStore((s) => s.selectedDate);
  const tasks = useAppStore((s) => s.tasks);
  const taskTimeEntries = useAppStore((s) => s.taskTimeEntries);
  const taskTags = useAppStore((s) => s.taskTags);
  const calendarTasks = useAppStore((s) => s.calendarTasks);
  const calendarTimeEntries = useAppStore((s) => s.calendarTimeEntries);
  const calendarTaskTags = useAppStore((s) => s.calendarTaskTags);
  const tags = useAppStore((s) => s.tags);
  const categoryColors = useAppStore((s) => s.categoryColors);
  const openHeatmapWeekTop = useAppStore((s) => s.openHeatmapWeekTop);
  const tagColorOf = useTagColor();

  const weekStart = sundayOf(today);
  const start = ymd(weekStart);
  const end = ymd(addDays(weekStart, 6));

  // Dữ liệu là cache lịch mà TodayWeekStrip nạp: trọn (các) năm của tuần đang chọn.
  // Chọn ngày ở năm khác thì cache không chứa tuần này → ẩn đi thay vì hiện số sai.
  const selStart = sundayOf(selectedDate);
  const covered =
    start >= `${ymd(selStart).slice(0, 4)}-01-01` && end <= `${ymd(addDays(selStart, 6)).slice(0, 4)}-12-31`;

  const lean = useMemo(() => {
    if (!covered) return null;
    // Task của ngày đang chọn (tasks/taskTimeEntries) mới hơn cache lịch → đè lên, như dải tuần.
    const byId = new Map<number, Task>();
    for (const task of [...calendarTasks, ...tasks]) {
      if (task.date >= start && task.date <= end) byId.set(task.id, task);
    }
    const done = [...byId.values()].filter((task) => task.is_done === 1);
    if (done.length === 0) return null;

    const seen = new Set<string>();
    const entries: TaskTimeEntry[] = [];
    for (const e of [...taskTimeEntries, ...calendarTimeEntries]) {
      if (e.date < start || e.date > end) continue;
      const key = `${e.task_id}|${e.date}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push(e);
    }

    const tagMap: Record<number, number[]> = {};
    for (const task of done) tagMap[task.id] = taskTags[task.id] ?? calendarTaskTags[task.id] ?? [];

    const topCat = calcRangeCategoryStats(done, entries, start, end, categoryColors).find(
      (s) => s.category !== "other" && s.totalMins > 0,
    );
    const topTag = calcRangeTagStats(done, entries, tagMap, tags, start, end).find((s) => s.totalMins > 0);
    if (!topCat && !topTag) return null;

    // Màu tag = danh mục chính của tag trong chính tuần này (như Heatmap/Lịch).
    let tagColor = "";
    if (topTag) {
      const cat = tagCategoriesInRange(done, tagMap, start, end)[topTag.tagId];
      tagColor = (cat && categoryColors[cat]) || tagColorOf(topTag.tagId);
    }

    const cat: LeanItem | null = topCat
      ? { name: t.cat[topCat.category], color: topCat.color, mins: topCat.totalMins }
      : null;
    const tag: LeanItem | null = topTag ? { name: topTag.name, color: tagColor, mins: topTag.totalMins } : null;
    return { cat, tag };
  }, [
    covered,
    start,
    end,
    tasks,
    taskTimeEntries,
    taskTags,
    calendarTasks,
    calendarTimeEntries,
    calendarTaskTags,
    tags,
    categoryColors,
    tagColorOf,
    t,
  ]);

  // Luôn giữ chỗ một dòng để đồng hồ không nhích lên khi dữ liệu nạp xong.
  if (!lean) return <div className="today-clock-lean" aria-hidden="true" />;

  const { cat, tag } = lean;
  // Chỉ ngắt dòng được ở 2 chỗ: sau "…nghiêng về" (cả cụm tên + giờ xuống dòng 2) và,
  // nếu vẫn quá dài, sau dấu "·" — dấu chấm dính vào mục trước, không mở đầu dòng mới.
  return (
    <button type="button" className="today-clock-lean" onClick={openHeatmapWeekTop} title={t.today.weekLeanOpen}>
      {/* key đổi khi top đổi → mờ dần hiện lại */}
      <span key={`${cat?.name ?? ""}|${tag?.name ?? ""}`} className="today-clock-lean-in">
        <span className="today-clock-lean-lead">{t.today.weekLeanLead}</span>{" "}
        <span className="today-clock-lean-items">
          {cat && (
            <span className="today-clock-lean-item" title={t.today.weekLeanCatTip(cat.name, formatMins(cat.mins))}>
              <i className="today-clock-lean-dot" style={{ background: cat.color }} />
              {cat.name}
              {tag && <span className="today-clock-lean-sep">·</span>}
            </span>
          )}
          {cat && tag && " "}
          {tag && (
            <span className="today-clock-lean-item" title={t.today.weekLeanTagTip(tag.name, formatMins(tag.mins))}>
              <span className="today-clock-lean-hash" style={{ color: tag.color }}>
                #
              </span>
              {tag.name}
              <span className="today-clock-lean-time">{formatMins(tag.mins)}</span>
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
