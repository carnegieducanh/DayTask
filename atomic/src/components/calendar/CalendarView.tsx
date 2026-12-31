import { useEffect, useMemo, useRef, useState } from "react";
import "./calendar.css";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addMonths,
  subMonths,
  addWeeks,
  subWeeks,
  addDays,
  subDays,
  addYears,
  subYears,
} from "date-fns";
import AddTaskModal from "../today/AddTaskModal";
import { useAppStore } from "../../store/appStore";
import { useT } from "../../i18n";
import type { Category, Task } from "../../types";
import WeekView from "./WeekView";
import MonthView from "./MonthView";
import DayView from "./DayView";
import YearView from "./YearView";
import CalendarFilterSidebar from "./CalendarFilterSidebar";
import { useSmoothScroll } from "../../hooks/useSmoothScroll";
import { useTagColor } from "../../hooks/useTagColor";
import { calendarLoadRange } from "../../utils/calendarRange";
import MiniCalendar from "../today/MiniCalendar";
import VocabWidget from "../today/VocabWidget";
import DayStatsSection from "./DayStatsSection";
import OtherStatsSection from "./OtherStatsSection";
import {
  calcRangeCategoryStats,
  calcOtherDayMins,
  calcDayDoneMins,
  calcWeekTotalMins,
} from "./calendarUtils";

type CalViewType = "day" | "week" | "month" | "year";

const VI_DAY_NAMES = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

function CalToolbar({
  view,
  setView,
  currentDate,
  setCurrentDate,
  onToday,
}: {
  view: CalViewType;
  setView: (v: CalViewType) => void;
  currentDate: Date;
  setCurrentDate: (d: Date) => void;
  onToday: () => void;
}) {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const weekStart = startOfWeek(currentDate, { weekStartsOn: 0 });
  const weekEnd = endOfWeek(currentDate, { weekStartsOn: 0 });

  const label =
    view === "day"
      ? language === "vi"
        ? `${VI_DAY_NAMES[currentDate.getDay()]}, ${format(currentDate, "d/MM/yyyy")}`
        : format(currentDate, "EEEE, MMMM d, yyyy")
      : view === "month"
      ? language === "vi"
        ? format(currentDate, "'Tháng' M, yyyy")
        : format(currentDate, "MMMM yyyy")
      : view === "year"
      ? language === "vi"
        ? format(currentDate, "'Năm' yyyy")
        : format(currentDate, "yyyy")
      : `${format(weekStart, "d/MM")} – ${format(weekEnd, "d/MM, yyyy")}`;

  function handlePrev() {
    if (view === "day") setCurrentDate(subDays(currentDate, 1));
    else if (view === "month") setCurrentDate(subMonths(currentDate, 1));
    else if (view === "year") setCurrentDate(subYears(currentDate, 1));
    else setCurrentDate(subWeeks(currentDate, 1));
  }

  function handleNext() {
    if (view === "day") setCurrentDate(addDays(currentDate, 1));
    else if (view === "month") setCurrentDate(addMonths(currentDate, 1));
    else if (view === "year") setCurrentDate(addYears(currentDate, 1));
    else setCurrentDate(addWeeks(currentDate, 1));
  }

  // Nav buttons sit before the title so they don't shift when the label's
  // length changes (clicking › repeatedly keeps hitting the same spot).
  return (
    <header className="cal-head">
      <div className="cal-head-main">
        <span className="cal-eyebrow">{t.nav.calendar}</span>
        <div className="cal-title-row">
          <button className="cal-today-btn" onClick={onToday}>
            {t.calendar.today}
          </button>
          <button className="cal-round-btn" onClick={handlePrev}>
            <IconChevronLeft size={16} />
          </button>
          <button className="cal-round-btn" onClick={handleNext}>
            <IconChevronRight size={16} />
          </button>
          <h1 className="cal-title">{label}</h1>
        </div>
      </div>
      <div className="cal-tabs">
        {(["day", "week", "month", "year"] as const).map((v) => (
          <button
            key={v}
            className={`cal-tab${view === v ? " active" : ""}`}
            onClick={() => setView(v)}
          >
            {t.calendar[v]}
          </button>
        ))}
      </div>
    </header>
  );
}

export default function CalendarView() {
  const language = useAppStore((s) => s.language);
  const {
    calendarTasks,
    calendarTimeEntries,
    calendarTaskTags,
    loadCalendarTasks,
    categoryColors,
    tags,
    selectedDate,
    setSelectedDate,
  } = useAppStore();

  const daySidebarRef = useRef<HTMLDivElement>(null);
  useSmoothScroll(daySidebarRef);

  // Tag tô theo màu category chính của nó (bộ lọc tag + thống kê theo tag ở sidebar)
  const tagColorOf = useTagColor();
  const displayTags = useMemo(
    () => tags.map((tag) => ({ ...tag, color: tagColorOf(tag.id) })),
    [tags, tagColorOf],
  );

  const [view, setView] = useState<CalViewType>("day");
  // Mở từ nút "Lịch" ở Today → view Ngày của ngày đang xem bên đó; còn lại là hôm nay.
  const [currentDate, setCurrentDate] = useState(() => {
    const openDate = useAppStore.getState().calendarOpenDate;
    return openDate ? new Date(openDate + "T00:00:00") : new Date();
  });
  const [loadedYear, setLoadedYear] = useState<number | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [highlightDate, setHighlightDate] = useState<string | null>(null);
  const [activeCategories, setActiveCategories] = useState<Set<Category>>(new Set());
  const [activeTags, setActiveTags] = useState<Set<number>>(new Set());
  useEffect(() => {
    const year = currentDate.getFullYear();
    if (year !== loadedYear) {
      const { startDate, endDate } = calendarLoadRange(year);
      loadCalendarTasks(startDate, endDate);
      setLoadedYear(year);
    }
  }, [currentDate, loadedYear, loadCalendarTasks]);

  // On mount: if day view and store's selectedDate differs from currentDate, reload tasks
  useEffect(() => {
    if (useAppStore.getState().calendarOpenDate) useAppStore.getState().setCalendarOpenDate(null);
    if (view === "day") {
      const dateStr = format(currentDate, "yyyy-MM-dd");
      if (dateStr !== selectedDate) {
        setSelectedDate(dateStr);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync selectedDate → currentDate when MiniCalendar is clicked in Day view
  useEffect(() => {
    if (view !== "day") return;
    const d = new Date(selectedDate + "T00:00:00");
    if (format(d, "yyyy-MM-dd") !== format(currentDate, "yyyy-MM-dd")) {
      setCurrentDate(d);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  // When switching to Day view, sync currentDate → selectedDate so tasks are loaded
  function handleSetView(v: CalViewType) {
    setView(v);
    if (v === "day") {
      const dateStr = format(currentDate, "yyyy-MM-dd");
      if (dateStr !== selectedDate) {
        setSelectedDate(dateStr);
      }
    }
  }

  // When navigating in Day view, also update selectedDate to load tasks for that day
  function handleSetCurrentDate(d: Date) {
    setCurrentDate(d);
    if (view === "day") {
      setSelectedDate(format(d, "yyyy-MM-dd"));
    }
  }

  // Năm (bấm ô ngày) / Tuần (bấm đầu cột ngày) → sang xem Ngày của ngày đó
  // (đồng bộ selectedDate để DayView nạp task)
  function openDay(dateStr: string) {
    setCurrentDate(new Date(dateStr + "T00:00:00"));
    setView("day");
    if (dateStr !== selectedDate) setSelectedDate(dateStr);
  }

  // Nút "Hôm nay": ở Năm thì mở luôn view Ngày của hôm nay; view khác chỉ nhảy về kỳ chứa hôm nay
  function goToday() {
    if (view === "year") openDay(format(new Date(), "yyyy-MM-dd"));
    else handleSetCurrentDate(new Date());
  }

  const visibleRange = useMemo(() => {
    if (view === "year") {
      const y = currentDate.getFullYear();
      return { startDate: `${y}-01-01`, endDate: `${y}-12-31` };
    }
    if (view === "month") {
      return {
        startDate: format(startOfMonth(currentDate), "yyyy-MM-dd"),
        endDate: format(endOfMonth(currentDate), "yyyy-MM-dd"),
      };
    }
    if (view === "week") {
      return {
        startDate: format(startOfWeek(currentDate, { weekStartsOn: 0 }), "yyyy-MM-dd"),
        endDate: format(endOfWeek(currentDate, { weekStartsOn: 0 }), "yyyy-MM-dd"),
      };
    }
    // day
    const d = format(currentDate, "yyyy-MM-dd");
    return { startDate: d, endDate: d };
  }, [view, currentDate]);

  const filteredTasks = useMemo(() => {
    if (activeCategories.size === 0 && activeTags.size === 0) return calendarTasks;
    return calendarTasks.filter((task) => {
      const matchCat = activeCategories.size === 0 || activeCategories.has(task.category);
      const tagIds = calendarTaskTags[task.id] ?? [];
      const matchTag = activeTags.size === 0 || [...activeTags].every((id) => tagIds.includes(id));
      return matchCat && matchTag;
    });
  }, [calendarTasks, calendarTaskTags, activeCategories, activeTags]);

  const toggleCategory = (cat: Category) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      next.has(cat) ? next.delete(cat) : next.add(cat);
      return next;
    });
  };

  const toggleTag = (tagId: number) => {
    setActiveTags((prev) => {
      const next = new Set(prev);
      next.has(tagId) ? next.delete(tagId) : next.add(tagId);
      return next;
    });
  };

  const resetFilter = () => {
    setActiveCategories(new Set());
    setActiveTags(new Set());
  };

  const habitCalendarTasks = calendarTasks.filter((task) => task.category !== 'other');
  const otherCalendarTasks = calendarTasks.filter((task) => task.category === 'other');
  const dayStats = calcRangeCategoryStats(calendarTasks, calendarTimeEntries, selectedDate, selectedDate, categoryColors).filter(
    (s) => s.totalMins > 0 && s.category !== 'other',
  );
  const otherDayMins = calcOtherDayMins(calendarTasks, calendarTimeEntries, selectedDate);
  const otherDoneMins = calcDayDoneMins(otherCalendarTasks, calendarTimeEntries, selectedDate);
  const dayDoneMins = calcDayDoneMins(habitCalendarTasks, calendarTimeEntries, selectedDate);
  const dayTotalMins = calcWeekTotalMins(habitCalendarTasks, calendarTimeEntries, selectedDate, selectedDate);

  return (
    <div className="cal-wrap">
      <CalToolbar
        view={view}
        setView={handleSetView}
        currentDate={currentDate}
        setCurrentDate={handleSetCurrentDate}
        onToday={goToday}
      />
      <div className="cal-body">
        {view === "day" ? (
          <div className="cal-day-sidebar" ref={daySidebarRef}>
            <MiniCalendar />
            <div className="cal-day-sidebar-extras">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                <div>
                  {dayStats.length > 0 && (
                    <DayStatsSection stats={dayStats} doneMins={dayDoneMins} totalMins={dayTotalMins} showCatDone />
                  )}
                  {otherDayMins > 0 && (
                    <OtherStatsSection totalMins={otherDayMins} doneMins={otherDoneMins} hasBorderTop={dayStats.length > 0} />
                  )}
                </div>
              </div>
              <VocabWidget variant="side" />
            </div>
          </div>
        ) : (
          <CalendarFilterSidebar
            tasks={calendarTasks}
            filteredTasks={filteredTasks}
            timeEntries={calendarTimeEntries}
            taskTags={calendarTaskTags}
            tags={displayTags}
            categoryColors={categoryColors}
            startDate={visibleRange.startDate}
            endDate={visibleRange.endDate}
            activeCategories={activeCategories}
            activeTags={activeTags}
            onToggleCategory={toggleCategory}
            onToggleTag={toggleTag}
            onReset={resetFilter}
            view={view}
          />
        )}
        <div className="cal-main">
          {view === "month" && (
            <MonthView
              tasks={filteredTasks}
              currentDate={currentDate}
              categoryColors={categoryColors}
              onTaskClick={(task) => setEditingTask(task)}
              onDayClick={(dateStr) => {
                setCurrentDate(new Date(dateStr + 'T00:00:00'));
                setHighlightDate(dateStr);
                setView('week');
              }}
              timeEntries={calendarTimeEntries}
              language={language}
            />
          )}
          {view === "week" && (
            <WeekView
              tasks={filteredTasks}
              currentDate={currentDate}
              categoryColors={categoryColors}
              onTaskClick={(task) => setEditingTask(task)}
              onDayClick={openDay}
              timeEntries={calendarTimeEntries}
              highlightDate={highlightDate ?? undefined}
            />
          )}
          {view === "year" && (
            <YearView
              tasks={filteredTasks}
              timeEntries={calendarTimeEntries}
              year={currentDate.getFullYear()}
              categoryColors={categoryColors}
              language={language}
              onMonthClick={(m) => {
                setCurrentDate(new Date(currentDate.getFullYear(), m, 1));
                setView("month");
              }}
              onDayClick={openDay}
            />
          )}
          {view === "day" && (
            <DayView
              currentDate={currentDate}
              onTaskClick={(task) => setEditingTask(task)}
            />
          )}
        </div>
      </div>
      {editingTask && (
        <AddTaskModal
          editTask={editingTask}
          onClose={() => setEditingTask(null)}
        />
      )}
    </div>
  );
}
