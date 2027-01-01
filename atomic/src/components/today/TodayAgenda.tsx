import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { addDays, format } from "date-fns";
import { IconCalendarEvent, IconCheck, IconChevronRight } from "@tabler/icons-react";
import { useAppStore } from "../../store/appStore";
import { useT } from "../../i18n";
import type { Task, TaskTimeEntry } from "../../types";
import { agendaTasks } from "./agendaTasks";
import { UndoArrowIcon } from "./icons";
import { useTickCollapse } from "./useTickCollapse";

// Section heads go through blockRef too (ids no task has), so they slide with
// the blocks when a tick re-sorts the list instead of jumping.
const PENDING_HEAD_ID = -1;
const DONE_HEAD_ID = -2;
const LEFTOVER_HEAD_ID = -3;

export default function TodayAgenda({
  label,
  isToday,
  tasks,
  entries,
  onOpenCalendar,
}: {
  label: string;
  isToday: boolean;
  /** Pending first, then done — each by start time. */
  tasks: Task[];
  entries: TaskTimeEntry[];
  onOpenCalendar: () => void;
}) {
  const t = useT();
  const categoryColors = useAppStore((s) => s.categoryColors);
  const today = useAppStore((s) => s.today);
  const calendarTasks = useAppStore((s) => s.calendarTasks);
  const calendarTimeEntries = useAppStore((s) => s.calendarTimeEntries);
  const loadCalendarDay = useAppStore((s) => s.loadCalendarDay);

  // Việc có giờ của hôm qua chưa tích, để tích luôn ở đây thay vì phải mở lại ngày cũ. Lấy từ
  // cache lịch vì mọi thao tác với task đều đồng bộ cache đó. Vẫn là việc của hôm qua: không
  // tính vào số liệu hôm nay.
  const yesterday = format(addDays(new Date(today + "T00:00:00"), -1), "yyyy-MM-dd");
  useEffect(() => {
    if (isToday) loadCalendarDay(yesterday);
  }, [isToday, yesterday, loadCalendarDay]);
  const leftoverEntries = useMemo(
    () => (isToday ? calendarTimeEntries.filter((e) => e.date === yesterday) : []),
    [isToday, calendarTimeEntries, yesterday],
  );
  // Lúc vừa sang ngày, `tasks` còn là của hôm qua tới khi nạp xong: bỏ task đang có trong đó,
  // không thì một task hiện ở cả hai mục.
  const leftovers = useMemo(
    () =>
      agendaTasks(
        calendarTasks.filter(
          (task) => task.date === yesterday && !task.is_done && !tasks.some((x) => x.id === task.id),
        ),
        leftoverEntries,
      ),
    [calendarTasks, leftoverEntries, yesterday, tasks],
  );

  const listRef = useRef<HTMLDivElement>(null);
  const doneIds = useMemo(() => new Set(tasks.filter((task) => task.is_done).map((task) => task.id)), [tasks]);
  // Untick plays the tick animation too (collapse in Done, grow back in
  // Pending) — a plain slide up read as faster than ticking (2026-12-19).
  const { checkingIds, blockRef, handleTick } = useTickCollapse(listRef, doneIds, { collapseOnUntick: true });

  // No hover effects while the blocks scroll — the list itself (Today) or the
  // page around it (focus view, Today's page): blocks gliding under a still
  // cursor otherwise open their drawer (text shoved 40px right) / flash the
  // undo preview one after another, which reads as scroll jank (2026-12-19).
  // Scroll events don't bubble, so catch them on the way down (capture) and
  // keep the ones from the list or an ancestor. Class set on the DOM directly
  // — React never touches this className.
  const hasList = tasks.length > 0 || leftovers.length > 0;
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let timer = 0;
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node) || !e.target.contains(list)) return;
      list.classList.add("is-scrolling");
      clearTimeout(timer);
      timer = window.setTimeout(() => list.classList.remove("is-scrolling"), 150);
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      clearTimeout(timer);
    };
  }, [hasList]);

  const pending = tasks.filter((task) => !task.is_done);
  const done = tasks.filter((task) => task.is_done);

  function renderHead(key: string, refId: number, text: string, count: number, isDone = false) {
    return (
      <div key={key} ref={blockRef(refId)} className={`today-agenda-sec${isDone ? " is-done" : ""}`}>
        <span>{text}</span>
        <span className="today-agenda-sec-count">{count}</span>
      </div>
    );
  }

  function renderBlock(task: Task) {
    const entry = [...entries, ...leftoverEntries].find((e) => e.task_id === task.id);
    const color = task.color ?? categoryColors[task.category];
    // In flight: collapsing on its way to the other section, already showing
    // the state it's heading to (no undo preview meanwhile).
    const ticking = checkingIds.has(task.id);
    const checked = !!task.is_done !== ticking;
    // Same block as the week strip (.tws-block); the whole block ticks,
    // the drawer click just bubbles up.
    return (
      <div
        key={task.id}
        ref={blockRef(task.id)}
        className={`tws-block today-agenda-block${checked ? " done" : ""}${ticking ? " ticking" : ""}`}
        style={{ "--tws-c": color } as CSSProperties}
        onClick={() => handleTick(task)}
        title={task.is_done ? t.taskCard.markUndone : t.taskCard.markDone}
      >
        <button className="tws-block-drawer">
          {/* Undo arrow on done tasks, as in the week strip */}
          {task.is_done ? <UndoArrowIcon size={18} /> : <IconCheck size={18} strokeWidth={3} />}
        </button>
        <div className="tws-block-body">
          <div className="tws-block-time">
            {entry?.start_time} - {entry?.end_time}
          </div>
          <div className="tws-block-title">{task.title}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="today-agenda">
      <div className="today-col-head">
        <span className={`today-col-title${isToday ? " is-today" : ""}`}>{label}</span>
        <button className="today-cal-link" onClick={onOpenCalendar} title={t.today.openCalendarTip}>
          <IconCalendarEvent size={14} stroke={1.75} />
          <span>{t.today.openCalendar}</span>
          <IconChevronRight size={12} stroke={2} />
        </button>
      </div>
      {hasList && (
        // One flat keyed array (heads + blocks share a parent and one children
        // array): a ticked block keeps its DOM node when it moves to the done
        // section, so the tick collapse / grow-back and FLIP still work.
        <div className="today-agenda-list" ref={listRef}>
          {[
            leftovers.length > 0 &&
              renderHead("head-leftover", LEFTOVER_HEAD_ID, t.today.agendaLeftover, leftovers.length),
            ...leftovers.map(renderBlock),
            pending.length > 0 && renderHead("head-pending", PENDING_HEAD_ID, t.today.agendaPending, pending.length),
            ...pending.map(renderBlock),
            done.length > 0 && renderHead("head-done", DONE_HEAD_ID, t.today.agendaDone, done.length, true),
            ...done.map(renderBlock),
          ]}
        </div>
      )}
      {tasks.length === 0 && (
        <div className="today-empty" onClick={onOpenCalendar}>
          {t.today.agendaEmpty}
        </div>
      )}
    </div>
  );
}
