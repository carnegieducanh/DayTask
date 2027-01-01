import { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useSmoothScroll, useSmoothScrollX } from "../../hooks/useSmoothScroll";
import { format } from "date-fns";
import { IconTag, IconTrash, IconCheck, IconCalendarMinus, IconCopy, IconChevronUp } from "@tabler/icons-react";
import { useAppStore } from "../../store/appStore";
import { COLOR_PALETTE } from "../../utils/colorPalette";
import { useT } from "../../i18n";
import AddTaskModal from "../today/AddTaskModal";
import type { Category, Task, TaskTimeEntry } from "../../types";

const HOUR_HEIGHT = 72; // px per hour
const MIN_DRAG_DURATION = 15; // minimum minutes to trigger task creation
const DEFAULT_DURATION = 60; // default task duration in minutes for tasks without time entry
const DRAG_MOVE_THRESHOLD = 4; // px before a mousedown on a task is treated as a move
const MIN_RESIZE_DURATION = 15; // minimum minutes when resizing
const FIXED_HEIGHT_DURATION = 25; // shorter tasks are drawn this tall when there's room before the next task (see computeLayout)
const CARD_HEIGHT = 52; // px — floating card while a scheduled task is dragged back to the deck; also the deck-drag ghost's bottom clamp
const DECK_COLS = 3; // deck grid columns — must match grid-template-columns of .day-deck-cards-clip
const DECK_MAX_ROWS = 3; // deck rows shown before the grid scrolls instead of growing
const DECK_SLOT_HYSTERESIS = 8; // px the cursor must stray from the current deck slot before the placeholder moves
const AUTO_SCROLL_EDGE = 60; // px from the grid's top/bottom viewport edge that triggers auto-scroll
const AUTO_SCROLL_MAX_SPEED = 18; // px per animation frame once the cursor is right at the edge

// Pure function of the grid's rect + cursor Y — no closures, safe to call from a ref-driven rAF loop.
// distFromTop/distFromBottom go negative once the cursor is actually past that edge (e.g. dragged
// off the app window) — clamped to full speed rather than treated as "no longer near the edge",
// otherwise a single fast mousemove that jumps straight past the threshold (or off-window, where no
// further events arrive to recover it) would freeze the ref at 0 and auto-scroll would stop dead.
function computeAutoScrollSpeed(rect: DOMRect, clientY: number): number {
  const distFromTop = clientY - rect.top;
  const distFromBottom = rect.bottom - clientY;
  if (distFromTop < AUTO_SCROLL_EDGE) {
    return -AUTO_SCROLL_MAX_SPEED * Math.min(1, 1 - distFromTop / AUTO_SCROLL_EDGE);
  }
  if (distFromBottom < AUTO_SCROLL_EDGE) {
    return AUTO_SCROLL_MAX_SPEED * Math.min(1, 1 - distFromBottom / AUTO_SCROLL_EDGE);
  }
  return 0;
}

// Deck slot (0..maxIndex) nearest the cursor, read from the rendered grid cells (cards plus the
// drop placeholder, each tagged data-deck-slot). Cells are uniform, so a slot's position depends
// only on its index — moving the placeholder never moves the slot under the cursor, which keeps
// this from flapping. The hysteresis only guards the gaps between cells, where cursor jitter
// would otherwise toggle two neighbours.
function pickDeckSlot(clip: HTMLElement, x: number, y: number, current: number, maxIndex: number): number {
  let best = current;
  let bestDist = Infinity;
  let currentDist = Infinity;
  clip.querySelectorAll<HTMLElement>("[data-deck-slot]").forEach((el) => {
    const r = el.getBoundingClientRect();
    const dist = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    const slot = Number(el.dataset.deckSlot);
    if (slot === current) currentDist = dist;
    if (dist < bestDist) {
      bestDist = dist;
      best = slot;
    }
  });
  if (currentDist <= DECK_SLOT_HYSTERESIS) best = current;
  return Math.max(0, Math.min(best, maxIndex));
}

// Map a slot in the (possibly category-filtered) deck grid to an insertion index in the full deck
// order: before the visible card now in that slot, or right after the last visible card. Unfiltered,
// visible === others and this is just `slot`.
function fullDeckInsertIndex(others: number[], visible: number[], slot: number): number {
  if (slot < visible.length) return others.indexOf(visible[slot]);
  if (visible.length === 0) return others.length;
  return others.indexOf(visible[visible.length - 1]) + 1;
}

function timeToMin(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function minToTime(min: number): string {
  const clamped = Math.max(0, Math.min(Math.round(min), 1439));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function minToPx(min: number): number {
  return (min / 60) * HOUR_HEIGHT;
}

function pxToMin(px: number): number {
  return (px / HOUR_HEIGHT) * 60;
}

function blockHeight(durationMin: number): number {
  return minToPx(Math.max(durationMin, FIXED_HEIGHT_DURATION));
}

const OVERLAP_OFFSET = 18; // px offset per overlap level

interface LayoutItem {
  task: Task;
  entry: TaskTimeEntry | null;
  startMin: number;
  endMin: number;
  renderEndMin: number; // where the block is drawn down to — may sit past endMin, see computeLayout
  zIndex: number;
  overlapLevel: number;
}

function computeLayout(tasks: Task[], entries: TaskTimeEntry[], date: string): LayoutItem[] {
  const items = tasks.map((task) => {
    const entry = entries.find((e) => e.task_id === task.id && e.date === date) ?? null;
    const startMin = entry ? timeToMin(entry.start_time) : 0;
    const rawEnd = entry ? timeToMin(entry.end_time) : startMin + DEFAULT_DURATION;
    return { task, entry, startMin, endMin: Math.min(rawEnd, 1440) };
  });

  if (items.length === 0) return [];

  // Sort by startMin; use task.id as stable tiebreaker
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || a.task.id - b.task.id);

  // Short tasks (< FIXED_HEIGHT_DURATION) are drawn taller than their real duration so the
  // title + chips stay readable — but only into free space: the block stops where the next
  // task that starts after its real end begins, and never shrinks below its real duration.
  // Back-to-back short tasks (07:40–07:55 then 08:00–09:10) therefore sit flush, full width,
  // instead of spilling into each other. Only a real schedule overlap reaches the cascade below.
  const renderEnds = sorted.map((item) => {
    let nextStart = 1440;
    for (const other of sorted) {
      if (other !== item && other.startMin >= item.endMin && other.startMin < nextStart) nextStart = other.startMin;
    }
    return Math.max(item.endMin, Math.min(item.startMin + FIXED_HEIGHT_DURATION, nextStart));
  });

  // Compute overlapLevel: each task gets level = max(level of overlapping predecessors) + 1
  const levels: number[] = new Array(sorted.length).fill(0);
  for (let i = 1; i < sorted.length; i++) {
    let maxPred = -1;
    for (let j = 0; j < i; j++) {
      if (sorted[j].startMin < renderEnds[i] && sorted[i].startMin < renderEnds[j]) {
        maxPred = Math.max(maxPred, levels[j]);
      }
    }
    levels[i] = maxPred >= 0 ? maxPred + 1 : 0;
  }

  return sorted.map((item, i) => ({
    ...item,
    renderEndMin: renderEnds[i],
    zIndex: i + 1,
    overlapLevel: levels[i],
  }));
}

interface DragCreate {
  startMin: number;
  endMin: number;
  startY: number;
}

interface DragMove {
  taskId: number;
  task: Task;
  offsetPx: number;
  origStartMin: number;
  origEndMin: number;
  newStartMin: number;
  newEndMin: number;
  startClientY: number;
  moved: boolean;
  overDeck: boolean; // cursor lifted above the grid — dragging back toward the deck to unschedule
  gridTopAtStart: number; // grid's viewport top captured at drag-start, used as a stable overDeck threshold
  cardWidth: number;
  grabOffsetX: number;
  grabOffsetY: number;
  cursorX: number;
  cursorY: number;
  duplicate: boolean; // Alt held — dragging creates a copy instead of moving the original
}

interface DragResize {
  taskId: number;
  task: Task;
  entry: TaskTimeEntry | null;
  direction: "top" | "bottom";
  origStartMin: number;
  origEndMin: number;
  newStartMin: number;
  newEndMin: number;
}

interface DragDeckTask {
  taskId: number;
  task: Task;
  startMin: number; // -1 = cursor not yet on timeline
  endMin: number;
  cursorX: number;
  cursorY: number;
  cardWidth: number;
  grabOffsetX: number;
  grabOffsetY: number;
  hoverIndex: number; // slot within the deck this card would land in if dropped now
  originalIndex: number; // slot it started at, to detect whether the order actually changed
}

export default function DayView({
  currentDate,
  onTaskClick,
}: {
  currentDate: Date;
  onTaskClick: (task: Task) => void;
}) {
  const t = useT();
  const {
    tasks,
    taskTimeEntries,
    saveTimeEntry,
    deleteTimeEntry,
    duplicateTask,
    softDeleteTask,
    updateTaskColor,
    reorderDeckTasks,
    categoryColors,
    tags,
    taskTags,
    goldenHours,
    loadGoldenHours,
  } = useAppStore();
  // Khung giờ vàng (Heatmap › Giờ vàng) tô nhạt trên dòng thời gian — gợi ý chỗ đặt việc quan trọng
  useEffect(() => {
    loadGoldenHours();
  }, [loadGoldenHours]);
  const goldenWindows = goldenHours?.enough ? goldenHours.windows : [];
  const [creating, setCreating] = useState<{ startTime: string; endTime: string } | null>(null);
  const [pendingCreate, setPendingCreate] = useState<{ startMin: number; endMin: number } | null>(null);
  const [dragCreate, setDragCreate] = useState<DragCreate | null>(null);
  const [dragMove, setDragMove] = useState<DragMove | null>(null);
  const [dragResize, setDragResize] = useState<DragResize | null>(null);
  const [dragDeckTask, setDragDeckTask] = useState<DragDeckTask | null>(null);
  const [contextMenu, setContextMenu] = useState<{ taskId: number; task: Task; x: number; y: number } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const deckCardsClipRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  useSmoothScroll(gridRef);
  useSmoothScroll(deckCardsClipRef);
  // Mutable refs so mousemove/mouseup callbacks are stable ([] deps) and listeners
  // are not removed+re-added on every state update, which was causing jitter.
  const dragCreateRef = useRef(dragCreate);
  dragCreateRef.current = dragCreate;
  const dragMoveRef = useRef(dragMove);
  dragMoveRef.current = dragMove;
  const dragResizeRef = useRef(dragResize);
  dragResizeRef.current = dragResize;
  const dragDeckTaskRef = useRef(dragDeckTask);
  dragDeckTaskRef.current = dragDeckTask;
  // Ordered ids of the whole deck, and of the cards the active category tab shows (both exclude
  // the card being dragged, if any) — synced every render below, read by the window-level
  // handlers to compute/apply reorder.
  const unscheduledIdsRef = useRef<number[]>([]);
  const deckVisibleIdsRef = useRef<number[]>([]);
  const [deckFilter, setDeckFilter] = useState<Category | "all">("all");
  // The deck starts folded: only its head (eyebrow + category tabs) shows. Picking a tab opens the
  // cards of that tab; the open tab clicked again folds them back up. The chevron, or a click
  // anywhere else on the deck (see handleDeckAreaMouseDown), does either.
  const [deckOpen, setDeckOpen] = useState(false);
  const deckTabsRef = useRef<HTMLDivElement>(null);
  const [deckTabsFade, setDeckTabsFade] = useState({ left: false, right: false });
  const deckFilterRef = useRef(deckFilter);
  deckFilterRef.current = deckFilter;
  // Direct DOM ref for the floating card — position updated without React re-render
  const floatingCardRef = useRef<HTMLDivElement | null>(null);
  // Same pattern, for a scheduled task being dragged back up toward the deck (unschedule)
  const floatingMoveCardRef = useRef<HTMLDivElement | null>(null);
  // Direct DOM ref for the task block currently being moved within the timeline — `top` is
  // owned entirely by direct DOM writes (see handleWindowMouseMove) so it follows the cursor
  // smoothly instead of stepping in 15-min/re-render increments.
  const movingBlockRef = useRef<HTMLDivElement | null>(null);
  const moveTopRef = useRef<number>(0);
  // Direct DOM ref for the timeline ghost — same approach, smooth follow + only state when time changes
  const ghostRef = useRef<HTMLDivElement | null>(null);
  // Stores cardTop at the moment startMin last changed — used to set initial ghost position via useLayoutEffect
  const ghostInitialTopRef = useRef<number>(0);
  // Current auto-scroll speed (px/frame, signed) — written by handleWindowMouseMove whenever the
  // cursor is near the grid's top/bottom edge during a timeline drag, consumed by the rAF loop below.
  const autoScrollSpeedRef = useRef(0);
  // Last known cursor position — the rAF loop replays it through handleWindowMouseMove after each
  // scroll step so the dragged card's position stays in sync even when the mouse itself isn't moving.
  const lastPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  // Whether the cursor has been seen safely clear of the grid's top/bottom edge zone during the
  // current pass over the timeline — each edge's auto-scroll only "arms" once this is true, so a
  // drag that enters the grid already inside the edge zone (e.g. a deck card dragged down across
  // the day-deck row, which sits flush against the grid's top) doesn't immediately yank the
  // scrollbar before the user has had a chance to move past the boundary.
  const topEdgeArmedRef = useRef(false);
  const bottomEdgeArmedRef = useRef(false);

  const [currentTimeMin, setCurrentTimeMin] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });

  const dateStr = format(currentDate, "yyyy-MM-dd");
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const isToday = dateStr === todayStr;

  const dateEntries = taskTimeEntries.filter((e) => e.date === dateStr);
  const scheduledTaskIds = new Set(dateEntries.map((e) => e.task_id));
  const scheduledTasks = tasks.filter((t) => scheduledTaskIds.has(t.id));
  const unscheduledTasks = tasks
    .filter((t) => !scheduledTaskIds.has(t.id) && t.is_done === 0 && t.id !== dragDeckTask?.taskId)
    .sort((a, b) => {
      const ap = a.deck_position ?? Number.MAX_SAFE_INTEGER;
      const bp = b.deck_position ?? Number.MAX_SAFE_INTEGER;
      return ap - bp || a.id - b.id;
    });
  // Snapshot for the window-level mouse handlers below, which read via refs so they
  // stay stable ([] deps) — see the dragCreateRef/dragMoveRef pattern above.
  unscheduledIdsRef.current = unscheduledTasks.map((t) => t.id);

  const layoutItems = computeLayout(scheduledTasks, taskTimeEntries, dateStr);

  // The card being dragged out of the deck still counts until it is dropped, so tab counts and the
  // deck's row count — and with it the grid's top edge, the drag's deck/timeline threshold — hold
  // still mid-drag.
  const deckTasks = dragDeckTask ? [...unscheduledTasks, dragDeckTask.task] : unscheduledTasks;
  const deckCatCounts = new Map<Category, number>();
  deckTasks.forEach((t) => deckCatCounts.set(t.category, (deckCatCounts.get(t.category) ?? 0) + 1));
  // One tab per category present in the deck, in the same order as the calendar's filter sidebar —
  // tabs appear and disappear with the deck's contents.
  const deckCats = (Object.keys(categoryColors) as Category[]).filter((c) => deckCatCounts.has(c));
  const activeDeckCat = deckFilter !== "all" && deckCatCounts.has(deckFilter) ? deckFilter : "all";
  const visibleDeckTasks =
    activeDeckCat === "all" ? unscheduledTasks : unscheduledTasks.filter((t) => t.category === activeDeckCat);
  deckVisibleIdsRef.current = visibleDeckTasks.map((t) => t.id);
  const deckCount = deckTasks.length;
  // Only visible cards can be dragged, so a dragged card always belongs to the active tab.
  const deckSlotCount = visibleDeckTasks.length + (dragDeckTask ? 1 : 0);
  const deckRows = Math.min(DECK_MAX_ROWS, Math.ceil(deckSlotCount / DECK_COLS));
  // The grid gets a scrollbar only when the active tab outgrows DECK_MAX_ROWS — decided from the
  // count, not left to `overflow: auto`. While its height animates (open/fold, tab switch) the cards
  // overflow anyway, so an auto scrollbar would flash in, or turn up only once the cards had
  // settled, and shove them sideways. This way it is there from the first frame, or never.
  const deckScrolls = deckSlotCount > DECK_COLS * DECK_MAX_ROWS;
  // While a deck card hovers over the deck, a placeholder (null) holds the slot it would drop into.
  const deckSlots: (Task | null)[] = [...visibleDeckTasks];
  if (dragDeckTask && dragDeckTask.startMin === -1) {
    deckSlots.splice(Math.min(dragDeckTask.hoverIndex, visibleDeckTasks.length), 0, null);
  }

  // The active tab's category left the deck (its last card got scheduled or deleted) — fall back
  // to "all" rather than silently re-selecting it when a card of that category shows up again.
  useEffect(() => {
    if (deckFilter !== "all" && activeDeckCat === "all") setDeckFilter("all");
  }, [deckFilter, activeDeckCat]);

  // Fade the tab row's edges only where tabs are clipped. Re-measured on scroll, when the row is
  // resized (window width), and when its tabs change (a category added/removed, counts, language).
  const deckShown = deckCount > 0 || !!dragMove?.overDeck;
  // Vertical wheel over the tab row scrolls it sideways, eased like the timeline. The row only
  // exists while the deck is shown, so re-attach whenever it (re)appears.
  useSmoothScrollX(deckTabsRef, deckTabsRef, deckShown);
  const deckTabsKey = `${deckCount}|${deckCats.map((c) => `${c}${deckCatCounts.get(c)}`).join(",")}`;
  const updateDeckTabsFade = useCallback(() => {
    const el = deckTabsRef.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setDeckTabsFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);
  useLayoutEffect(updateDeckTabsFade, [deckTabsKey, t, updateDeckTabsFade]);
  useEffect(() => {
    const el = deckTabsRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateDeckTabsFade);
    observer.observe(el);
    return () => observer.disconnect();
  }, [deckShown, updateDeckTabsFade]);

  // Update current-time indicator every minute, aligned to the real clock's minute
  // boundary — a plain setInterval(60_000) drifts from mount time and can lag up to
  // 59s behind the actual minute.
  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | undefined;
    function tick() {
      const now = new Date();
      setCurrentTimeMin(now.getHours() * 60 + now.getMinutes());
    }
    const msToNextMinute = 60_000 - (Date.now() % 60_000);
    const timeoutId = setTimeout(() => {
      tick();
      intervalId = setInterval(tick, 60_000);
    }, msToNextMinute);
    return () => {
      clearTimeout(timeoutId);
      if (intervalId) clearInterval(intervalId);
    };
  }, []);

  // Scroll to current time (−1h) or 08:00 when date changes
  useEffect(() => {
    if (!gridRef.current) return;
    const targetMin = isToday ? Math.max(0, currentTimeMin - 60) : 8 * 60;
    gridRef.current.scrollTop = minToPx(targetMin);
  }, [dateStr]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close context menu on outside click or Escape
  useEffect(() => {
    if (!contextMenu) return;
    function close() {
      setContextMenu(null);
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setContextMenu(null);
    }
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", handleKey);
    };
  }, [contextMenu]);

  // Clamp the context menu to the viewport using its real rendered size — a fixed
  // width/height estimate here would drift out of sync whenever the menu's content
  // changes (e.g. the conditional "Remove from calendar" item), which is exactly
  // what let the color grid get clipped when the app window is short.
  useLayoutEffect(() => {
    if (!contextMenu || !contextMenuRef.current) return;
    const PADDING = 8;
    const rect = contextMenuRef.current.getBoundingClientRect();
    let x = contextMenu.x;
    let y = contextMenu.y;
    let changed = false;
    if (x + rect.width > window.innerWidth - PADDING) {
      x = Math.max(PADDING, window.innerWidth - rect.width - PADDING);
      changed = true;
    }
    if (y + rect.height > window.innerHeight - PADDING) {
      y = Math.max(PADDING, window.innerHeight - rect.height - PADDING);
      changed = true;
    }
    if (changed) setContextMenu((prev) => (prev ? { ...prev, x, y } : prev));
  }, [contextMenu]);

  function handleDeckTabClick(cat: Category | "all") {
    if (deckOpen && activeDeckCat === cat) {
      setDeckOpen(false);
      return;
    }
    setDeckFilter(cat);
    setDeckOpen(true);
  }

  // A click anywhere on the deck opens/folds it; its buttons (tabs, chevron) keep their own action.
  // Decided on mouseup by distance rather than with onClick: pressing a card swaps it for the drag
  // placeholder, so a click event isn't reliable there — and a card that was dragged must not fold
  // the deck. Bound in the capture phase because cards stop mousedown from bubbling.
  function handleDeckAreaMouseDown(e: React.MouseEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    if (contextMenu) return; // this press only dismisses the menu
    const { clientX, clientY } = e;
    const clip = deckCardsClipRef.current;
    if (clip && e.target === clip && clientX >= clip.getBoundingClientRect().left + clip.clientWidth) return; // scrollbar
    window.addEventListener(
      "mouseup",
      (up) => {
        if (Math.hypot(up.clientX - clientX, up.clientY - clientY) > DRAG_MOVE_THRESHOLD) return;
        setDeckOpen((open) => !open);
      },
      { once: true },
    );
  }

  function handleTaskContextMenu(e: React.MouseEvent, task: Task) {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ taskId: task.id, task, x: e.clientX, y: e.clientY });
  }

  function getRelY(clientY: number): number {
    if (!gridRef.current) return 0;
    const rect = gridRef.current.getBoundingClientRect();
    return clientY - rect.top + gridRef.current.scrollTop;
  }

  // ── Drag-create: mousedown on the grid background ──
  function handleGridMouseDown(e: React.MouseEvent) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".day-task-block")) return;
    const y = getRelY(e.clientY);
    const startMin = Math.round(Math.max(0, Math.min(pxToMin(y), 1425)) / 15) * 15;
    setDragCreate({ startMin, endMin: startMin, startY: e.clientY });
    e.preventDefault();
  }

  // ── Drag-move: mousedown on a task block body ──
  function handleTaskMouseDown(e: React.MouseEvent, item: LayoutItem) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const y = getRelY(e.clientY);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setDragMove({
      taskId: item.task.id,
      task: item.task,
      offsetPx: y - minToPx(item.startMin),
      origStartMin: item.startMin,
      origEndMin: item.endMin,
      newStartMin: item.startMin,
      newEndMin: item.endMin,
      startClientY: e.clientY,
      moved: false,
      overDeck: false,
      gridTopAtStart: gridRef.current?.getBoundingClientRect().top ?? 0,
      cardWidth: rect.width,
      grabOffsetX: e.clientX - rect.left,
      grabOffsetY: e.clientY - rect.top,
      cursorX: e.clientX,
      cursorY: e.clientY,
      duplicate: e.altKey,
    });
    e.preventDefault();
  }

  // ── Drag-resize: mousedown on a resize handle ──
  function handleResizeMouseDown(e: React.MouseEvent, item: LayoutItem, direction: "top" | "bottom") {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setDragResize({
      taskId: item.task.id,
      task: item.task,
      entry: item.entry,
      direction,
      origStartMin: item.startMin,
      origEndMin: item.endMin,
      newStartMin: item.startMin,
      newEndMin: item.endMin,
    });
  }

  // ── Drag-deck: mousedown on an unscheduled card ──
  function handleDeckCardMouseDown(e: React.MouseEvent, task: Task) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // unscheduledTasks still includes this card at mousedown time (drag hasn't started
    // yet), so its index here is the card's actual slot in the deck.
    const originalIndex = visibleDeckTasks.findIndex((t) => t.id === task.id);
    setDragDeckTask({
      taskId: task.id,
      task,
      startMin: -1,
      endMin: -1,
      cursorX: e.clientX,
      cursorY: e.clientY,
      cardWidth: rect.width,
      grabOffsetX: e.clientX - rect.left,
      grabOffsetY: e.clientY - rect.top,
      hoverIndex: originalIndex,
      originalIndex,
    });
  }

  // ── Global mouse-move and mouse-up handlers (window-level) ──
  const handleWindowMouseMove = useCallback(
    (e: MouseEvent) => {
      // Read from refs so this callback is stable ([] deps) and the useEffect
      // never removes+re-adds the listener on every state update.
      const dragCreate = dragCreateRef.current;
      const dragMove = dragMoveRef.current;
      const dragResize = dragResizeRef.current;
      const dragDeckTask = dragDeckTaskRef.current;

      lastPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
      // Set true by whichever branch below is actively manipulating the timeline (not the
      // deck) — drives the edge auto-scroll speed computed at the end of this callback.
      let onTimelineActive = false;

      if (dragCreate) {
        onTimelineActive = true;
        const y = getRelY(e.clientY);
        const endMin = Math.round(Math.max(0, Math.min(pxToMin(y), 1440)) / 15) * 15;
        setDragCreate((prev) => (prev ? { ...prev, endMin: Math.max(endMin, prev.startMin + 15) } : null));
      }
      if (dragMove) {
        const dy = Math.abs(e.clientY - dragMove.startClientY);
        // Threshold is captured once at drag-start (not re-measured live) so the deck row
        // appearing/growing mid-drag can't shift the grid's top and re-trigger this check.
        const overDeck = e.clientY < dragMove.gridTopAtStart;
        if (overDeck) {
          if (floatingMoveCardRef.current) {
            floatingMoveCardRef.current.style.left = `${e.clientX - dragMove.grabOffsetX}px`;
            floatingMoveCardRef.current.style.top = `${e.clientY - dragMove.grabOffsetY}px`;
          }
          if (!dragMove.overDeck) {
            setDragMove((prev) =>
              prev ? { ...prev, overDeck: true, moved: true, cursorX: e.clientX, cursorY: e.clientY } : null,
            );
          }
        } else {
          onTimelineActive = true;
          const y = getRelY(e.clientY);
          const duration = dragMove.origEndMin - dragMove.origStartMin;
          // Raw, unsnapped px — written straight to the DOM every frame so the block
          // follows the cursor 1:1 (no setState/re-render in the hot path, no 15-min stepping).
          const rawTopPx = Math.max(0, Math.min(y - dragMove.offsetPx, minToPx(1440 - duration)));
          moveTopRef.current = rawTopPx;
          if (movingBlockRef.current) {
            movingBlockRef.current.style.top = `${rawTopPx}px`;
          }
          const newStartMin = Math.round(pxToMin(rawTopPx) / 15) * 15;
          const movedNow = dragMove.moved || dy > DRAG_MOVE_THRESHOLD;
          // Only touch React state when the snapped time (for the label) or moved/overDeck
          // flag actually changes — this is what keeps re-renders out of the drag hot path.
          if (newStartMin !== dragMove.newStartMin || movedNow !== dragMove.moved || dragMove.overDeck) {
            setDragMove((prev) =>
              prev
                ? {
                    ...prev,
                    newStartMin,
                    newEndMin: newStartMin + duration,
                    moved: movedNow,
                    overDeck: false,
                  }
                : null,
            );
          }
        }
      }
      if (dragResize) {
        onTimelineActive = true;
        const y = getRelY(e.clientY);
        const rawMin = Math.round(pxToMin(y) / 5) * 5; // snap to 5-min grid
        if (dragResize.direction === "bottom") {
          const newEndMin = Math.max(dragResize.newStartMin + MIN_RESIZE_DURATION, Math.min(rawMin, 1440));
          setDragResize((prev) => (prev ? { ...prev, newEndMin } : null));
        } else {
          const newStartMin = Math.min(dragResize.newEndMin - MIN_RESIZE_DURATION, Math.max(rawMin, 0));
          setDragResize((prev) => (prev ? { ...prev, newStartMin } : null));
        }
      }
      if (dragDeckTask) {
        const rect = gridRef.current?.getBoundingClientRect();
        if (!rect) return;
        const viewportY = e.clientY - rect.top;
        const cursorX = e.clientX;
        const cursorY = e.clientY;
        if (viewportY < 0) {
          // Cursor above grid — show floating card.
          // Update DOM directly to avoid a React re-render on every frame.
          if (floatingCardRef.current) {
            floatingCardRef.current.style.left = `${cursorX - dragDeckTask.grabOffsetX}px`;
            floatingCardRef.current.style.top = `${cursorY - dragDeckTask.grabOffsetY}px`;
          }
          // Which deck slot this card would land in if dropped now — the grid cell nearest the cursor.
          const clip = deckCardsClipRef.current;
          const hoverIndex = clip
            ? pickDeckSlot(clip, cursorX, cursorY, dragDeckTask.hoverIndex, deckVisibleIdsRef.current.length)
            : dragDeckTask.hoverIndex;
          // Only call setState when transitioning from timeline → deck (startMin changes)
          // or the hover slot actually changed — cursorX/cursorY are refreshed in the same
          // update so the floating card's React-rendered position stays in sync with the
          // direct DOM writes above (otherwise the next re-render would snap it back).
          if (dragDeckTask.startMin !== -1 || hoverIndex !== dragDeckTask.hoverIndex) {
            setDragDeckTask((prev) => prev ? { ...prev, cursorX, cursorY, startMin: -1, endMin: -1, hoverIndex } : null);
          }
        } else {
          // Cursor over timeline.
          onTimelineActive = true;
          const y = getRelY(e.clientY);
          // Ghost follows cursor with same grab offset as the floating card (smooth).
          const cardTop = Math.max(0, Math.min(y - dragDeckTask.grabOffsetY, minToPx(1440) - CARD_HEIGHT));
          if (ghostRef.current) {
            ghostRef.current.style.top = `${cardTop}px`;
          }
          // Snap time to 15-min grid based on card top, not raw cursor.
          const startMin = Math.max(0, Math.min(Math.round(pxToMin(cardTop) / 15) * 15, 1380));
          const endMin = Math.min(startMin + DEFAULT_DURATION, 1440);
          // Only update React state when snapped time actually changes (time text update).
          if (dragDeckTask.startMin !== startMin) {
            // Remember cardTop so useLayoutEffect can restore it after React overwrites nothing
            // (but also handles the first-mount case when ghostRef is still null here).
            ghostInitialTopRef.current = cardTop;
            setDragDeckTask((prev) => prev ? { ...prev, startMin, endMin } : null);
          }
        }
      }

      // Auto-scroll: only while a drag is actively manipulating the timeline (not hovering
      // the deck), and only based on where the cursor sits relative to the grid's visible
      // viewport — re-evaluated every mousemove, and replayed by the rAF loop below whenever
      // the cursor itself stays still but the timeline keeps scrolling under it.
      const gridEl = gridRef.current;
      if (onTimelineActive && gridEl) {
        const rect = gridEl.getBoundingClientRect();
        // Arm each edge once the cursor is seen safely clear of it — see topEdgeArmedRef comment.
        if (e.clientY - rect.top >= AUTO_SCROLL_EDGE) topEdgeArmedRef.current = true;
        if (rect.bottom - e.clientY >= AUTO_SCROLL_EDGE) bottomEdgeArmedRef.current = true;
        const speed = computeAutoScrollSpeed(rect, e.clientY);
        autoScrollSpeedRef.current =
          (speed < 0 && !topEdgeArmedRef.current) || (speed > 0 && !bottomEdgeArmedRef.current) ? 0 : speed;
      } else {
        autoScrollSpeedRef.current = 0;
        topEdgeArmedRef.current = false;
        bottomEdgeArmedRef.current = false;
      }
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const handleWindowMouseUp = useCallback(async () => {
    // Read from refs for the same reason as handleWindowMouseMove.
    const dragCreate = dragCreateRef.current;
    const dragMove = dragMoveRef.current;
    const dragResize = dragResizeRef.current;
    const dragDeckTask = dragDeckTaskRef.current;

    if (dragCreate) {
      const { startMin, endMin } = dragCreate;
      if (endMin - startMin >= MIN_DRAG_DURATION) {
        const clampedEnd = Math.min(endMin, 1440);
        setPendingCreate({ startMin, endMin: clampedEnd });
        setCreating({
          startTime: minToTime(startMin),
          endTime: minToTime(clampedEnd),
        });
      }
      setDragCreate(null);
    }
    if (dragMove) {
      // A task unscheduled into the deck while a different category tab is active would vanish
      // from view — switch back to "all" so it shows up where it was dropped.
      if (dragMove.overDeck && deckFilterRef.current !== "all" && deckFilterRef.current !== dragMove.task.category) {
        setDeckFilter("all");
      }
      if (dragMove.duplicate && dragMove.moved) {
        if (dragMove.overDeck) {
          await duplicateTask(dragMove.taskId, dateStr);
        } else {
          await duplicateTask(dragMove.taskId, dateStr, {
            startTime: minToTime(dragMove.newStartMin),
            endTime: minToTime(dragMove.newEndMin),
          });
        }
      } else if (dragMove.overDeck) {
        await deleteTimeEntry(dragMove.taskId, dateStr);
      } else if (dragMove.moved) {
        if (dragMove.newStartMin !== dragMove.origStartMin) {
          await saveTimeEntry(dragMove.taskId, dateStr, minToTime(dragMove.newStartMin), minToTime(dragMove.newEndMin));
        }
      } else {
        onTaskClick(dragMove.task);
      }
      setDragMove(null);
    }
    if (dragResize) {
      if (dragResize.newStartMin !== dragResize.origStartMin || dragResize.newEndMin !== dragResize.origEndMin) {
        await saveTimeEntry(
          dragResize.taskId,
          dateStr,
          minToTime(dragResize.newStartMin),
          minToTime(dragResize.newEndMin),
        );
      }
      setDragResize(null);
    }
    if (dragDeckTask) {
      if (dragDeckTask.startMin !== -1) {
        await saveTimeEntry(
          dragDeckTask.taskId,
          dateStr,
          minToTime(dragDeckTask.startMin),
          minToTime(dragDeckTask.endMin),
        );
      } else if (dragDeckTask.hoverIndex !== dragDeckTask.originalIndex) {
        // Dropped back into the deck at a different slot — persist the new manual order.
        const others = unscheduledIdsRef.current;
        const idx = fullDeckInsertIndex(others, deckVisibleIdsRef.current, dragDeckTask.hoverIndex);
        const newOrder = [...others.slice(0, idx), dragDeckTask.taskId, ...others.slice(idx)];
        await reorderDeckTasks(newOrder);
      }
      setDragDeckTask(null);
    }
  }, [dateStr, saveTimeEntry, deleteTimeEntry, duplicateTask, onTaskClick, reorderDeckTasks]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live Alt toggle while dragging a scheduled task — lets the user press/release
  // Alt mid-drag to switch between "move" and "duplicate" before releasing the mouse.
  const handleWindowKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key !== "Alt") return;
    if (dragMoveRef.current && !dragMoveRef.current.duplicate) {
      setDragMove((prev) => (prev ? { ...prev, duplicate: true } : null));
    }
  }, []);

  const handleWindowKeyUp = useCallback((e: KeyboardEvent) => {
    if (e.key !== "Alt") return;
    if (dragMoveRef.current && dragMoveRef.current.duplicate) {
      setDragMove((prev) => (prev ? { ...prev, duplicate: false } : null));
    }
  }, []);

  // Register listeners only when drag starts/stops — not on every state update.
  const isDragging = !!(dragCreate || dragMove || dragResize || dragDeckTask);
  useEffect(() => {
    if (!isDragging) return;
    topEdgeArmedRef.current = false;
    bottomEdgeArmedRef.current = false;
    window.addEventListener("mousemove", handleWindowMouseMove);
    window.addEventListener("mouseup", handleWindowMouseUp);
    window.addEventListener("keydown", handleWindowKeyDown);
    window.addEventListener("keyup", handleWindowKeyUp);
    return () => {
      window.removeEventListener("mousemove", handleWindowMouseMove);
      window.removeEventListener("mouseup", handleWindowMouseUp);
      window.removeEventListener("keydown", handleWindowKeyDown);
      window.removeEventListener("keyup", handleWindowKeyUp);
    };
  }, [isDragging, handleWindowMouseMove, handleWindowMouseUp, handleWindowKeyDown, handleWindowKeyUp]);

  // Auto-scroll the grid while a timeline drag holds the cursor near its top/bottom edge.
  // Runs on a rAF loop (not just on mousemove) so scrolling continues even if the cursor
  // stops moving but stays parked in the edge zone. After each scroll step it replays the
  // last known cursor position through handleWindowMouseMove so the dragged card's position
  // stays correct relative to the newly-scrolled content.
  useEffect(() => {
    if (!isDragging) {
      autoScrollSpeedRef.current = 0;
      return;
    }
    let rafId: number;
    const tick = () => {
      const speed = autoScrollSpeedRef.current;
      const grid = gridRef.current;
      if (speed !== 0 && grid) {
        const maxScrollTop = grid.scrollHeight - grid.clientHeight;
        const nextScrollTop = Math.max(0, Math.min(grid.scrollTop + speed, maxScrollTop));
        if (nextScrollTop !== grid.scrollTop) {
          grid.scrollTop = nextScrollTop;
          const pointer = lastPointerRef.current;
          if (pointer) {
            handleWindowMouseMove({ clientX: pointer.clientX, clientY: pointer.clientY } as MouseEvent);
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isDragging, handleWindowMouseMove]);

  // Runs synchronously after React commits the ghost element, before paint.
  // Restores the cursor-following `top` that direct DOM set — React would have
  // overwritten it via the style prop, so we removed `top` from the style prop
  // and own it exclusively here + in the mousemove handler.
  useLayoutEffect(() => {
    if (ghostRef.current) {
      ghostRef.current.style.top = `${ghostInitialTopRef.current}px`;
    }
  }, [dragDeckTask?.startMin]); // fires whenever startMin changes (boundary crossing or first mount)

  // Same restore trick for the task block being moved within the timeline: `top` is excluded
  // from its style prop while isMoving (see render below), so any re-render this causes
  // (moved flips true, snapped label changes, overDeck toggles) would otherwise reset/clear
  // the DOM `top` React never wrote — this puts the last direct-DOM value back before paint.
  useLayoutEffect(() => {
    if (movingBlockRef.current) {
      movingBlockRef.current.style.top = `${moveTopRef.current}px`;
    }
  }, [dragMove?.moved, dragMove?.newStartMin, dragMove?.overDeck, dragMove?.duplicate]);

  const tzOffset = -new Date().getTimezoneOffset() / 60;
  const tzLabel = `GMT${tzOffset >= 0 ? "+" : ""}${tzOffset}`;

  const HOURS = Array.from({ length: 24 }, (_, i) => i);
  const ghostTop = dragCreate ? minToPx(Math.min(dragCreate.startMin, dragCreate.endMin)) : 0;
  const ghostHeight = dragCreate ? Math.max(minToPx(Math.abs(dragCreate.endMin - dragCreate.startMin)), 4) : 0;
  // Same condition the grid uses below for its own grabbing cursor — kept in sync so the
  // hand stays "closed" whether the pointer is over the deck or the timeline mid-drag.
  const isCardDragActive = !!(dragMove?.moved || dragDeckTask);

  return (
    <div className="day-view">
      {/* Unscheduled task deck — fixed row above the scrollable grid */}
      {deckShown && (
        <div
          className={`day-deck-row${deckOpen ? "" : " is-collapsed"}${dragMove?.overDeck ? " day-deck-row-drag-target" : ""}`}
          style={{ cursor: isCardDragActive ? "var(--cursor-grabbing)" : undefined }}
        >
          <div className="day-deck-gutter">
            <span className="day-tz-label">{tzLabel}</span>
          </div>
          <div
            className="day-deck-events-area"
            style={{ cursor: isCardDragActive ? "inherit" : undefined }}
            onMouseDownCapture={handleDeckAreaMouseDown}
          >
            <div className="day-deck-head">
              <span className="day-deck-eyebrow">{t.calendar.deckTitle}</span>
              <div
                ref={deckTabsRef}
                className={`day-deck-tabs${deckTabsFade.left ? " fade-left" : ""}${deckTabsFade.right ? " fade-right" : ""}`}
                onScroll={updateDeckTabsFade}
              >
                <button
                  type="button"
                  className={`day-deck-tab${deckOpen && activeDeckCat === "all" ? " active" : ""}`}
                  aria-pressed={deckOpen && activeDeckCat === "all"}
                  onClick={() => handleDeckTabClick("all")}
                >
                  {t.calendar.deckAll}
                  <span className="day-deck-tab-count">{deckCount}</span>
                </button>
                {deckCats.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`day-deck-tab${deckOpen && activeDeckCat === cat ? " active" : ""}`}
                    aria-pressed={deckOpen && activeDeckCat === cat}
                    onClick={() => handleDeckTabClick(cat)}
                  >
                    <span className="day-deck-tab-dot" style={{ backgroundColor: categoryColors[cat] }} />
                    {t.cat[cat]}
                    <span className="day-deck-tab-count">{deckCatCounts.get(cat)}</span>
                  </button>
                ))}
              </div>
              <span className="day-deck-hint">
                {dragMove?.overDeck
                  ? dragMove.duplicate
                    ? t.calendar.dropToDuplicateUnscheduled
                    : t.calendar.dropToUnschedule
                  : t.calendar.deckHint}
              </span>
              <button
                type="button"
                className="day-deck-toggle"
                aria-expanded={deckOpen}
                aria-label={deckOpen ? t.calendar.deckCollapse : t.calendar.deckExpand}
                title={deckOpen ? t.calendar.deckCollapse : t.calendar.deckExpand}
                onClick={() => setDeckOpen((open) => !open)}
              >
                <IconChevronUp size={15} stroke={1.75} />
              </button>
            </div>
            {/* Folded: cards stay mounted (height animates to 0) but are inert and hidden. */}
            <div
              ref={deckCardsClipRef}
              className={`day-deck-cards-clip${dragDeckTask ? " is-sorting" : ""}${deckScrolls ? " is-scrollable" : ""}`}
              style={{ "--deck-rows": deckRows } as React.CSSProperties}
              inert={!deckOpen}
              aria-hidden={!deckOpen}
            >
              {deckSlots.map((task, i) => {
                if (!task) return <div key="placeholder" className="day-deck-slot" data-deck-slot={i} />;
                const color = task.color ?? categoryColors[task.category];
                return (
                  <div
                    key={task.id}
                    className="day-deck-card"
                    data-deck-slot={i}
                    title={task.title}
                    style={{
                      backgroundColor: color,
                      cursor: isCardDragActive ? "var(--cursor-grabbing)" : undefined,
                    }}
                    onMouseDown={(e) => handleDeckCardMouseDown(e, task)}
                    onContextMenu={(e) => handleTaskContextMenu(e, task)}
                  >
                    <div className="day-task-title">{task.title}</div>
                    <span className={`tag tag-${task.category}`}>{t.cat[task.category]}</span>
                    <span className="day-deck-card-num">{String(i + 1).padStart(2, "0")}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div
        className="day-grid"
        ref={gridRef}
        style={{
          cursor: dragCreate
            ? "ns-resize"
            : isCardDragActive
              ? "var(--cursor-grabbing)"
              : dragResize
                ? "ns-resize"
                : "default",
        }}
      >
        {/* Time gutter */}
        <div className="day-gutter">
          {HOURS.map((h) => (
            <div key={h} className="day-gutter-slot">
              {h > 0 && <span className="day-hour-label">{`${String(h).padStart(2, "0")}:00`}</span>}
            </div>
          ))}
        </div>

        {/* Events column */}
        <div
          className="day-events-col"
          onMouseDown={handleGridMouseDown}
          style={isCardDragActive ? { cursor: "var(--cursor-grabbing)" } : undefined}
        >
          {/* Golden hours — dưới mọi đường kẻ và task, không nhận chuột */}
          {goldenWindows.map((w) => (
            <div
              key={`golden-${w.start}`}
              className="day-golden-band"
              style={{ top: minToPx(w.start * 60), height: minToPx((w.end - w.start) * 60) }}
              aria-hidden="true"
            >
              <span className="day-golden-band-label">{t.calendar.goldenBand}</span>
            </div>
          ))}

          {/* Hour lines */}
          {HOURS.map((h) => (
            <div key={h} className="day-hour-line" style={{ top: minToPx(h * 60) }} />
          ))}
          {/* Half-hour lines */}
          {HOURS.map((h) => (
            <div key={`hh-${h}`} className="day-half-line" style={{ top: minToPx(h * 60 + 30) }} />
          ))}

          {/* Task blocks */}
          {layoutItems.map((item) => {
            // Being dragged back up toward the deck — hide here, the floating card takes over.
            // (Duplicate drags keep the original visible — only the copy is affected.)
            if (dragMove?.taskId === item.task.id && dragMove.overDeck && !dragMove.duplicate) return null;
            const isMoving = dragMove?.taskId === item.task.id && dragMove.moved && !dragMove.duplicate;
            const isResizing = dragResize?.taskId === item.task.id;
            const startMin = isMoving ? dragMove!.newStartMin : isResizing ? dragResize!.newStartMin : item.startMin;
            const endMin = isMoving ? dragMove!.newEndMin : isResizing ? dragResize!.newEndMin : item.endMin;
            const isDragging = isMoving || isResizing;
            const top = minToPx(startMin);
            // At rest the block fills only the free space computeLayout found; while it's being
            // moved/resized it floats above everything, so the plain fixed minimum is fine.
            const height = isDragging ? blockHeight(endMin - startMin) : minToPx(item.renderEndMin - startMin);
            const color = item.task.color ?? categoryColors[item.task.category];
            const tagIds = taskTags[item.task.id] ?? [];
            const taskTagObjects = tags.filter((t) => tagIds.includes(t.id));

            const level = isDragging ? 0 : item.overlapLevel;
            const leftPx = level * OVERLAP_OFFSET;

            return (
              <div
                key={item.task.id}
                ref={(el) => {
                  if (isMoving) movingBlockRef.current = el;
                }}
                className={`day-task-block${isMoving ? " dragging" : ""}${isResizing ? " resizing" : ""}${height < 22 ? " tight" : ""}`}
                style={{
                  // While isMoving, `top` is owned by direct DOM writes in handleWindowMouseMove
                  // (see the useLayoutEffect restore above) — omitted here so React never fights it.
                  ...(isMoving ? {} : { top }),
                  height,
                  left: `calc(0.5% + ${leftPx}px)`,
                  width: `calc(97% - ${leftPx}px)`,
                  backgroundColor: color,
                  borderLeft: `3px solid ${color}`,
                  zIndex: isMoving || isResizing ? 50 : item.zIndex,
                  // .day-task-block's own `cursor: pointer` would otherwise win over the
                  // grabbing cursor set on ancestors while a *different* card (deck card or
                  // another task) is being dragged across this block.
                  ...(!isMoving && !isResizing && isCardDragActive ? { cursor: "var(--cursor-grabbing)" } : {}),
                }}
                onMouseDown={(e) => handleTaskMouseDown(e, item)}
                onContextMenu={(e) => handleTaskContextMenu(e, item.task)}
              >
                {/* Top resize handle */}
                <div
                  className="day-resize-handle day-resize-handle-top"
                  onMouseDown={(e) => handleResizeMouseDown(e, item, "top")}
                  style={!isMoving && !isResizing && isCardDragActive ? { cursor: "var(--cursor-grabbing)" } : undefined}
                />
                {height < 48 ? (
                  <div className="day-task-compact-row">
                    <div className="day-task-title">
                      {item.task.title}
                      {item.task.description && (
                        <span className="day-task-desc-inline"> &gt; {item.task.description}</span>
                      )}
                    </div>
                    {item.entry && (
                      <span className="day-task-time">
                        {minToTime(startMin)} – {minToTime(endMin)}
                      </span>
                    )}
                    <span className={`tag tag-${item.task.category}`}>{t.cat[item.task.category]}</span>
                    {taskTagObjects.map((tag) => (
                      <span key={tag.id} className="task-tag-chip">
                        <IconTag size={10} style={{ flexShrink: 0 }} />
                        {tag.name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="day-task-title">
                      {item.task.title}
                      {item.task.description && (
                        <span className="day-task-desc-inline"> &gt; {item.task.description}</span>
                      )}
                    </div>
                    {height >= 34 && (
                      <div className="day-task-meta">
                        {item.entry && (
                          <span className="day-task-time">
                            {minToTime(startMin)} – {minToTime(endMin)}
                          </span>
                        )}
                        <span className={`tag tag-${item.task.category}`}>{t.cat[item.task.category]}</span>
                        {taskTagObjects.map((tag) => (
                          <span key={tag.id} className="task-tag-chip">
                            <IconTag size={10} style={{ flexShrink: 0 }} />
                            {tag.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                )}
                {/* Bottom resize handle */}
                <div
                  className="day-resize-handle day-resize-handle-bottom"
                  onMouseDown={(e) => handleResizeMouseDown(e, item, "bottom")}
                  style={!isMoving && !isResizing && isCardDragActive ? { cursor: "var(--cursor-grabbing)" } : undefined}
                />
              </div>
            );
          })}

          {/* Duplicate drag ghost — Alt+drag on a scheduled task: original stays put above,
              this follows the cursor and previews where the new copy will land. */}
          {dragMove && dragMove.moved && dragMove.duplicate && !dragMove.overDeck && (() => {
            const color = dragMove.task.color ?? categoryColors[dragMove.task.category];
            const height = blockHeight(dragMove.newEndMin - dragMove.newStartMin);
            return (
              <div
                ref={(el) => { movingBlockRef.current = el; }}
                className="day-task-block dragging day-task-block-duplicate"
                style={{
                  // `top` intentionally omitted — owned entirely by direct DOM (mousemove + useLayoutEffect).
                  height,
                  left: "0.5%",
                  width: "98%",
                  backgroundColor: color,
                  borderLeft: `3px solid ${color}`,
                  zIndex: 50,
                  pointerEvents: "none",
                }}
              >
                <div className="day-task-title">
                  <IconCopy size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                  {dragMove.task.title}
                </div>
                {height >= 34 && (
                  <div className="day-task-meta">
                    <span className="day-task-time">
                      {minToTime(dragMove.newStartMin)} – {minToTime(dragMove.newEndMin)}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Deck drag ghost — shows on timeline while dragging from deck */}
          {dragDeckTask && dragDeckTask.startMin !== -1 && (
            <div
              ref={ghostRef}
              className="day-task-block"
              style={{
                // `top` intentionally omitted — owned entirely by direct DOM (mousemove + useLayoutEffect).
                // If it were here, React would overwrite our cursor-following value on every re-render.
                height: blockHeight(dragDeckTask.endMin - dragDeckTask.startMin),
                left: "0.5%",
                width: "98%",
                backgroundColor: dragDeckTask.task.color ?? categoryColors[dragDeckTask.task.category],
                borderLeft: `3px solid ${dragDeckTask.task.color ?? categoryColors[dragDeckTask.task.category]}`,
                opacity: 0.8,
                zIndex: 100,
                cursor: "var(--cursor-grabbing)",
                pointerEvents: "none",
              }}
            >
              <div className="day-task-title">{dragDeckTask.task.title}</div>
              <div className="day-task-meta">
                <span className="day-task-time">
                  {minToTime(dragDeckTask.startMin)} – {minToTime(dragDeckTask.endMin)}
                </span>
              </div>
            </div>
          )}

          {/* Drag-create ghost */}
          {dragCreate &&
            dragCreate.endMin - dragCreate.startMin >= 2 &&
            (() => {
              const ghostColor = categoryColors["work"];
              const h = ghostHeight;
              return (
                <div
                  className="day-task-block"
                  style={{
                    top: ghostTop,
                    height: Math.max(h, 22),
                    left: "0.5%",
                    width: "98%",
                    backgroundColor: ghostColor,
                    borderLeft: `3px solid ${ghostColor}`,
                    opacity: 0.75,
                    zIndex: 5,
                    cursor: "ns-resize",
                    pointerEvents: "none",
                  }}
                >
                  <div className="day-task-title" style={{ fontStyle: "italic" }}>
                    {t.calendar.noTitle}
                  </div>
                  {h >= 34 && (
                    <div className="day-task-meta">
                      <span className="day-task-time">
                        {minToTime(dragCreate.startMin)} – {minToTime(dragCreate.endMin)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

          {/* Pending-create preview block (shown while modal is open) */}
          {pendingCreate &&
            (() => {
              const color = categoryColors["work"];
              const h = blockHeight(pendingCreate.endMin - pendingCreate.startMin);
              return (
                <div
                  className="day-task-block day-task-block-pending"
                  style={{
                    top: minToPx(pendingCreate.startMin),
                    height: h,
                    left: "0.5%",
                    width: "98%",
                    backgroundColor: color,
                    borderLeft: `3px solid ${color}`,
                    opacity: 0.85,
                    cursor: "default",
                    zIndex: 6,
                  }}
                >
                  <div className="day-task-title" style={{ fontStyle: "italic" }}>
                    {t.calendar.noTitle}
                  </div>
                  {h >= 34 && (
                    <div className="day-task-meta">
                      <span className="day-task-time">
                        {minToTime(pendingCreate.startMin)} – {minToTime(pendingCreate.endMin)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

          {/* Current-time indicator — rendered last so it always appears above task blocks */}
          {isToday && (
            <div className="day-now-line" style={{ top: minToPx(currentTimeMin) }}>
              <div className="day-now-badge">{minToTime(currentTimeMin)}</div>
            </div>
          )}
        </div>
      </div>

      {/* Floating cursor ghost — visible while dragging a deck card over the deck area */}
      {dragDeckTask && dragDeckTask.startMin === -1 && createPortal(
        <div
          ref={floatingCardRef}
          className="day-deck-card day-deck-card-floating"
          style={{
            left: dragDeckTask.cursorX - dragDeckTask.grabOffsetX,
            top: dragDeckTask.cursorY - dragDeckTask.grabOffsetY,
            width: dragDeckTask.cardWidth,
            backgroundColor: dragDeckTask.task.color ?? categoryColors[dragDeckTask.task.category],
          }}
        >
          <div className="day-task-title">{dragDeckTask.task.title}</div>
          <span className={`tag tag-${dragDeckTask.task.category}`}>{t.cat[dragDeckTask.task.category]}</span>
        </div>,
        document.body
      )}

      {/* Floating cursor ghost — visible while dragging a scheduled task up toward the deck */}
      {dragMove && dragMove.overDeck && createPortal(
        <div
          ref={floatingMoveCardRef}
          style={{
            position: "fixed",
            left: dragMove.cursorX - dragMove.grabOffsetX,
            top: dragMove.cursorY - dragMove.grabOffsetY,
            width: dragMove.cardWidth,
            height: CARD_HEIGHT,
            borderRadius: 4,
            padding: "3px 6px",
            fontSize: "0.88rem",
            overflow: "hidden",
            boxSizing: "border-box",
            userSelect: "none",
            boxShadow: "0 6px 20px rgba(0,0,0,0.32)",
            backgroundColor: dragMove.task.color ?? categoryColors[dragMove.task.category],
            borderLeft: `3px solid ${dragMove.task.color ?? categoryColors[dragMove.task.category]}`,
            opacity: 0.92,
            pointerEvents: "none",
            zIndex: 9999,
            transform: "rotate(-2deg) scale(1.03)",
          }}
        >
          <div className="day-task-title">
            {dragMove.duplicate && <IconCopy size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />}
            {dragMove.task.title}
          </div>
        </div>,
        document.body
      )}

      {contextMenu && createPortal(
        <div
          ref={contextMenuRef}
          className="task-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {taskTimeEntries.some((e) => e.date === dateStr && e.task_id === contextMenu.taskId) && (
            <button
              className="day-context-item"
              onClick={() => {
                deleteTimeEntry(contextMenu.taskId, dateStr);
                setContextMenu(null);
              }}
            >
              <IconCalendarMinus size={16} />
              {t.calendar.removeFromCalendar}
            </button>
          )}
          <button
            className="day-context-item day-context-item-danger"
            onClick={() => {
              softDeleteTask(contextMenu.taskId);
              setContextMenu(null);
            }}
          >
            <IconTrash size={16} />
            {t.taskCard.delete}
          </button>
          <div className="task-context-divider" />
          <div className="task-context-colors">
            {COLOR_PALETTE.map((color) => (
              <button
                key={color}
                className="task-context-color-btn"
                style={{ backgroundColor: color }}
                onClick={() => {
                  if ((contextMenu.task.color ?? categoryColors[contextMenu.task.category]) !== color) {
                    updateTaskColor(contextMenu.task.category, color);
                  }
                  setContextMenu(null);
                }}
                title={color}
              >
                {(contextMenu.task.color ?? categoryColors[contextMenu.task.category]) === color && (
                  <IconCheck size={12} color="white" strokeWidth={3} />
                )}
              </button>
            ))}
          </div>
        </div>,
        document.body
      )}

      {creating && (
        <AddTaskModal
          onClose={() => {
            setCreating(null);
            setPendingCreate(null);
          }}
          initialStartTime={creating.startTime}
          initialEndTime={creating.endTime}
        />
      )}
    </div>
  );
}
