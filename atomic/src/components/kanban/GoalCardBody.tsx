import type { ReactNode } from "react";
import { differenceInCalendarDays, format, getQuarter } from "date-fns";
import { useAppStore } from "../../store/appStore";
import { useT } from "../../i18n";
import { quarterSpan } from "../../utils/quarterUtils";
import { fmtMinutes } from "../heatmap/heatmapFormat";
import type { Goal, GoalTimeStat, Quarter } from "../../types";

interface Props {
  goal: Goal;
  /** Nút hành động hiện khi hover (vd. xóa) — overlay lúc kéo không có. */
  actions?: ReactNode;
}

// Mục tiêu đang làm mà ngần này ngày không có việc nào xong = bị bỏ quên. Không miễn cho mục
// tiêu có lịch sắp tới: task lặp luôn tự tạo buổi hôm nay, bỏ qua 14 ngày vẫn là bỏ quên.
const NEGLECT_DAYS = 14;

// Nội dung thẻ mục tiêu, dùng chung cho GoalCard (trên bảng) và GoalCardOverlay (lúc kéo)
// để hai bản không lệch nhau.
export default function GoalCardBody({ goal, actions }: Props) {
  const t = useT();
  const { checklistItems, goalTimeStats } = useAppStore();

  const items = checklistItems[goal.id] ?? [];
  const totalItems = items.length;
  const doneItems = items.filter((i) => i.is_done).length;
  const pct = totalItems === 0 ? 0 : (doneItems / totalItems) * 100;

  const quarterLabel = goal.quarters.includes("full")
    ? t.quarter.full
    : t.kanban.quarterSpan(quarterSpan(goal.quarters, (q) => t.kanban.quarterNum[q]));

  // Bố cục gọn (2026-11-23): tiêu đề lên đầu, mô tả 1 dòng, nhãn danh mục + quý + checklist
  // gom chung một hàng chân — để cột nhiều thẻ đỡ phải cuộn.
  return (
    <>
      <div className="goal-card-top">
        <div className="goal-title">{goal.title}</div>
        {actions}
        {goal.status === "done" && (
          // Emoji thật theo yêu cầu user (2026-12-18) — ngoại lệ của quy tắc "không emoji"
          <span className="goal-seal" role="img" title={t.kanban.completed} aria-label={t.kanban.completed}>
            🎉
          </span>
        )}
      </div>
      {goal.description && <div className="goal-desc">{goal.description}</div>}
      <div className="goal-foot">
        <span className="tag goal-cat">{t.cat[goal.category]}</span>
        <span className="goal-quarter">{quarterLabel}</span>
        {totalItems > 0 && (
          <span className="goal-check">
            <span className="goal-check-track">
              <span className="goal-check-fill" style={{ width: `${pct}%` }} />
            </span>
            {doneItems} / {totalItems}
          </span>
        )}
      </div>
      <GoalTimeRow goal={goal} stat={goalTimeStats[goal.id]} />
    </>
  );
}

// Dòng "thời gian đã bỏ ra": giờ tuần này · giờ quý này | lần gần nhất / việc đã lên lịch tiếp.
// Giờ = khung giờ của task đã xong có gắn mục tiêu (cùng cách đếm với Heatmap).
function GoalTimeRow({ goal, stat }: { goal: Goal; stat: GoalTimeStat | undefined }) {
  const t = useT();
  const now = new Date();
  const isCurrentYear = goal.year === now.getFullYear();
  const fmt = (m: number) => fmtMinutes(m, t.heatmap.hourUnitShort, t.heatmap.minuteUnitShort);
  const fmtDate = (d: string) => format(new Date(d + "T00:00:00"), "dd/MM");
  const quarterNum = t.kanban.quarterNum[`Q${getQuarter(now)}` as Exclude<Quarter, "full">];

  if (!stat) {
    // Chỉ nhắc ở mục tiêu đang làm của năm nay — mục chưa bắt đầu / đã xong thì để thẻ gọn
    if (goal.status !== "doing" || !isCurrentYear) return null;
    return <div className="goal-time goal-time--empty">{t.kanban.noLinkedTasks}</div>;
  }

  const sinceLast = stat.lastDate ? differenceInCalendarDays(now, new Date(stat.lastDate + "T00:00:00")) : null;
  const neglected = goal.status === "doing" && isCurrentYear && sinceLast !== null && sinceLast >= NEGLECT_DAYS;

  const parts: string[] = [];
  if (goal.status !== "done" && isCurrentYear) {
    if (stat.weekMins > 0) parts.push(t.kanban.timeWeek(fmt(stat.weekMins)));
    if (stat.quarterMins > 0) parts.push(t.kanban.timeQuarter(fmt(stat.quarterMins), quarterNum));
  }
  if (parts.length === 0 && stat.totalMins > 0) parts.push(t.kanban.timeTotal(fmt(stat.totalMins)));
  if (parts.length === 0 && stat.doneTasks > 0) parts.push(t.kanban.timeTasks(stat.doneTasks));

  const relLast =
    sinceLast === null ? null
    : sinceLast <= 0 ? t.kanban.lastToday
    : sinceLast === 1 ? t.kanban.lastYesterday
    : t.kanban.lastDaysAgo(sinceLast);
  const untilNext = stat.nextDate ? differenceInCalendarDays(new Date(stat.nextDate + "T00:00:00"), now) : null;
  const nextLabel =
    untilNext === null ? null
    : untilNext <= 0 ? t.kanban.lastToday
    : untilNext === 1 ? t.kanban.nextTomorrow
    : fmtDate(stat.nextDate!);
  // Thẻ bị bỏ quên đã ghi số ngày ở bên trái → bên phải chỉ còn buổi đã lên lịch (nếu có)
  const right = nextLabel ? t.kanban.nextPlanned(nextLabel) : neglected ? null : relLast;

  const tip = [
    neglected && t.kanban.tipNeglected,
    isCurrentYear && t.kanban.tipWeek(fmt(stat.weekMins)),
    isCurrentYear && t.kanban.tipQuarter(quarterNum, fmt(stat.quarterMins)),
    t.kanban.tipTotal(fmt(stat.totalMins), stat.doneTasks),
    stat.lastDate && t.kanban.tipLast(fmtDate(stat.lastDate)),
    stat.nextDate && t.kanban.tipNext(fmtDate(stat.nextDate)),
  ]
    .filter(Boolean)
    .join("\n");

  if (neglected) {
    return (
      <div className="goal-time goal-time--neglected" title={tip}>
        <span className="goal-time-main">{t.kanban.neglected(sinceLast!)}</span>
        {right && <span className="goal-time-side">{right}</span>}
      </div>
    );
  }

  // Có task gắn nhưng chưa task nào xong
  if (parts.length === 0) parts.push(t.kanban.noDoneTasks);

  return (
    <div className="goal-time" title={tip}>
      <span className="goal-time-main">{parts.join(" · ")}</span>
      {right && <span className="goal-time-side">{right}</span>}
    </div>
  );
}
