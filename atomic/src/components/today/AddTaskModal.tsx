import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { attachSmoothScroll } from "../../hooks/useSmoothScroll";
import { useModalClose } from "../../hooks/useModalClose";
import ResizableTextarea from "../ResizableTextarea";
import {
  IconChevronDown,
  IconDotsVertical,
  IconCheck,
  IconClock,
  IconClockOff,
  IconTag,
  IconX,
  IconPencil,
  IconTrash,
} from "@tabler/icons-react";

const TIME_OPTIONS: string[] = [];
for (let h = 0; h < 24; h++) {
  for (let m = 0; m < 60; m += 15) {
    TIME_OPTIONS.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  }
}
import { useAppStore } from "../../store/appStore";
import GoalPicker from "./GoalPicker";
import { COLOR_PALETTE } from "../../utils/colorPalette";
import { useT } from "../../i18n";
import type { Task, Category } from "../../types";
import { editorRepeatSlots, serializeRepeatDays, timedDays, type RepeatSlot } from "../../utils/repeatSchedule";

// Thứ tự chip thứ trong tuần: CN → T7, giống dải tuần Today và Week view tab Lịch.
const WEEK_DAYS = [0, 1, 2, 3, 4, 5, 6];

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const fromMinutes = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;

// Chiều cao (xấp xỉ) panel thả xuống: list giờ max-height 196px + padding + viền;
// panel tag = ô tìm + list 180px + chân "Tạo thẻ mới"
const TIME_PANEL_HEIGHT = 210;
const TAG_PANEL_HEIGHT = 280;

// Panel thả xuống mở lên trên khi phía dưới không đủ chỗ mà phía trên rộng hơn — ô giờ lặp
// theo thứ nằm sát đáy modal, mở xuống thì list bị mép cửa sổ cắt mất.
function dropdownVerticalStyle(rect: DOMRect, panelHeight: number): React.CSSProperties {
  const spaceBelow = window.innerHeight - rect.bottom - 8;
  const spaceAbove = rect.top - 8;
  return spaceBelow < panelHeight && spaceAbove > spaceBelow
    ? { top: "auto", bottom: window.innerHeight - rect.top + 4 }
    : { top: rect.bottom + 4 };
}

function TimeDropdown({
  label,
  compact,
  noTimeOutside,
  value,
  open,
  setOpen,
  onChange,
  dropRef,
  listRef,
}: {
  label?: string;
  // Bản gọn không nhãn, dùng cho từng dòng thứ trong lịch lặp
  compact?: boolean;
  // "Không đặt giờ" là nút riêng bên ngoài (hàng Bắt đầu/Kết thúc) → bỏ khỏi đầu danh sách,
  // ô trống hiện "--:--" như bản gọn
  noTimeOutside?: boolean;
  value: string;
  open: boolean;
  setOpen: (v: boolean) => void;
  onChange: (v: string) => void;
  dropRef: React.RefObject<HTMLDivElement | null>;
  listRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useT();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  const [customInput, setCustomInput] = useState(value);
  const customInputLatest = useRef(customInput);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    customInputLatest.current = customInput;
  }, [customInput]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    return attachSmoothScroll(listRef.current);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync input value and position panel when opening
  useEffect(() => {
    if (open) {
      setCustomInput(value);
      customInputLatest.current = value;
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Apply typed value whenever dropdown closes (any reason)
  useEffect(() => {
    if (prevOpenRef.current && !open) {
      const trimmed = customInputLatest.current.trim();
      const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
      if (match) {
        const h = parseInt(match[1], 10);
        const m = parseInt(match[2], 10);
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          const formatted = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
          if (formatted !== value) onChange(formatted);
        }
      }
    }
    prevOpenRef.current = open;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleTriggerClick() {
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setPanelStyle({
        position: "fixed",
        ...dropdownVerticalStyle(rect, TIME_PANEL_HEIGHT),
        left: rect.left,
        // Ô gọn hẹp hơn chữ "Không đặt giờ" → panel không co theo
        width: Math.max(rect.width, 150),
        right: "auto",
      });
    }
    setOpen(!open);
  }

  function applyInput(inputVal: string) {
    const trimmed = inputVal.trim();
    if (!trimmed) {
      onChange("");
      setOpen(false);
      return;
    }
    const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      const h = parseInt(match[1], 10);
      const m = parseInt(match[2], 10);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        onChange(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
        setOpen(false);
        return;
      }
    }
    setCustomInput(value);
  }

  return (
    <div className={compact ? "repeat-slot-time" : "form-group"} style={compact ? undefined : { flex: 1 }}>
      {label && <label className="form-label">{label}</label>}
      <div className="time-dropdown" ref={dropRef}>
        <button
          ref={triggerRef}
          type="button"
          className="time-dropdown-trigger"
          onClick={handleTriggerClick}
          style={open ? { visibility: "hidden" } : undefined}
        >
          {value ? (
            <IconClock size={14} className="time-dropdown-icon" />
          ) : (
            <IconClockOff size={14} className="time-dropdown-icon muted" />
          )}
          <span className={`time-dropdown-value${!value ? " placeholder" : ""}`}>
            {value || (compact || noTimeOutside ? "--:--" : t.taskModal.noTime)}
          </span>
          <IconChevronDown size={13} className="cat-dropdown-chevron" />
        </button>
        {open && (
          <div className="time-dropdown-trigger-editing">
            <IconClock size={14} className="time-dropdown-icon" />
            <input
              autoFocus
              type="text"
              className="time-inline-input"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              spellCheck={false}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyInput(customInput);
                }
                if (e.key === "Escape") setOpen(false);
              }}
              placeholder="HH:MM"
            />
          </div>
        )}
        {open &&
          createPortal(
            <div className="time-dropdown-panel" style={panelStyle} onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}>
              <div className="time-dropdown-list" ref={listRef}>
                {!noTimeOutside && (
                  <>
                    <button
                      type="button"
                      className={`time-option${!value ? " selected" : ""}`}
                      onClick={() => {
                        customInputLatest.current = "";
                        onChange("");
                        setOpen(false);
                      }}
                    >
                      <IconClockOff size={13} className="time-option-icon" />
                      {t.taskModal.noTime}
                    </button>
                    <div className="time-option-divider" />
                  </>
                )}
                {TIME_OPTIONS.map((time) => (
                  <button
                    key={time}
                    type="button"
                    className={`time-option${value === time ? " selected" : ""}`}
                    onClick={() => {
                      customInputLatest.current = time;
                      onChange(time);
                      setOpen(false);
                    }}
                  >
                    {time}
                  </button>
                ))}
              </div>
            </div>,
            document.body,
          )}
      </div>
    </div>
  );
}

// Ô giờ của 1 dòng thứ trong lịch lặp: tự giữ trạng thái mở + tự đóng khi bấm ra ngoài,
// để modal không phải quản lý thêm 14 cặp state/ref cho 7 ngày.
function SlotTimeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const dropRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (dropRef.current && !dropRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    const selected = listRef.current?.querySelector(".time-option.selected") as HTMLElement | null;
    selected?.scrollIntoView({ block: "center", behavior: "smooth" });
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <TimeDropdown
      compact
      value={value}
      open={open}
      setOpen={setOpen}
      onChange={onChange}
      dropRef={dropRef}
      listRef={listRef}
    />
  );
}

// Chiều cao .cat-color-popup (4 hàng × 20px + 3 gap × 5px + padding 2×10px + viền) — để kẹp popup trong màn hình
const COLOR_POPUP_HEIGHT = 117;

function getDefaultStartTime(): string {
  const now = new Date();
  const totalMin = now.getHours() * 60 + now.getMinutes();
  const rounded = Math.ceil(totalMin / 15) * 15;
  const h = Math.floor(rounded / 60) % 24;
  const m = rounded % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// Kết thúc mặc định = bắt đầu + 30 phút, chặn ở 23:45 vì task không được qua nửa đêm
function getDefaultEndTime(start: string): string {
  if (!start) return "";
  const [h, m] = start.split(":").map(Number);
  const total = Math.min(h * 60 + m + 30, 23 * 60 + 45);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Lên lịch 1 mục checklist tuần: điền sẵn tên, chọn ngày trong tuần, không có lặp lại. */
export interface ScheduleFromChecklist {
  title: string;
  days: { date: string; disabled: boolean }[];
  initialDate: string;
  onCreated: (taskId: number) => void;
}

interface Props {
  editTask?: Task | null;
  onClose: () => void;
  initialStartTime?: string;
  initialEndTime?: string;
  schedule?: ScheduleFromChecklist;
}

export default function AddTaskModal({ editTask, onClose, initialStartTime, initialEndTime, schedule }: Props) {
  const t = useT();
  const overlayHandlers = useModalClose(onClose);
  const {
    selectedDate,
    addTask,
    updateTask,
    categoryColors,
    updateTaskColor,
    taskTimeEntries,
    calendarTimeEntries,
    saveTimeEntry,
    deleteTimeEntry,
    tags,
    taskTags,
    calendarTaskTags,
    addTag,
    updateTag,
    softDeleteTag,
    setTaskTags,
    tasks,
    calendarTasks,
  } = useAppStore();

  const CATEGORIES: { value: Category; label: string; separator?: boolean }[] = [
    { value: "work", label: t.cat.work },
    { value: "personal", label: t.cat.personal },
    { value: "health", label: t.cat.health },
    { value: "learn", label: t.cat.learn },
    { value: "creative", label: t.cat.creative },
    { value: "mindfulness", label: t.cat.mindfulness },
    { value: "finance", label: t.cat.finance },
    { value: "other", label: t.cat.other, separator: true },
  ];

  // editTask là bản chụp lúc mở modal (CalendarView giữ trong state) — đổi màu category trong
  // dropdown sẽ ghi màu mới vào task trong store, nên phải đọc lại task từ store, không thì
  // chấm màu + dấu ✓ cứ đứng yên ở màu cũ.
  const liveTask = editTask
    ? (tasks.find((x) => x.id === editTask.id) ?? calendarTasks.find((x) => x.id === editTask.id) ?? editTask)
    : null;
  const taskColor = liveTask?.color ?? null;

  const [title, setTitle] = useState(schedule?.title ?? "");
  const [pickedDate, setPickedDate] = useState(schedule?.initialDate ?? "");
  const taskDate = editTask ? editTask.date : schedule ? pickedDate : selectedDate;
  const [description, setDesc] = useState("");
  const [category, setCategory] = useState<Category>("work");
  // Màu đang hiển thị của 1 category trong dropdown: category đang chọn ưu tiên màu riêng của task
  const effectiveCatColor = (c: Category) => (c === category ? (taskColor ?? categoryColors[c]) : categoryColors[c]);
  const [startTime, setStartTime] = useState(() => (editTask ? "" : (initialStartTime ?? getDefaultStartTime())));
  const [endTime, setEndTime] = useState(() => (editTask ? "" : (initialEndTime ?? getDefaultEndTime(startTime))));
  // Giờ kết thúc còn là giá trị tự điền → chạy theo giờ bắt đầu cho tới khi user tự chọn
  const endAutoRef = useRef(!editTask && !initialEndTime);
  const [repeatDaily, setRepeatDaily] = useState(false);
  // Lịch lặp: các thứ được chọn + giờ riêng từng thứ (rỗng = không đặt giờ)
  const [repeatSlots, setRepeatSlots] = useState<RepeatSlot[]>([]);
  const [scheduleError, setScheduleError] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [catPanelStyle, setCatPanelStyle] = useState<React.CSSProperties>({});
  const [colorPickerFor, setColorPickerFor] = useState<Category | null>(null);
  const [colorPickerPos, setColorPickerPos] = useState<{ top: number; left: number } | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [timeError, setTimeError] = useState("");
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const [goalId, setGoalId] = useState<number | null>(editTask?.goal_id ?? null);
  const [newTagInput, setNewTagInput] = useState("");
  const [showNewTagInput, setShowNewTagInput] = useState(false);
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false);
  const [renamingTagId, setRenamingTagId] = useState<number | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [tagPanelStyle, setTagPanelStyle] = useState<React.CSSProperties>({});
  const [tagSearch, setTagSearch] = useState("");
  const newTagInputRef = useRef<HTMLInputElement>(null);
  const tagSearchInputRef = useRef<HTMLInputElement>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const catTriggerRef = useRef<HTMLButtonElement>(null);
  const tagDropRef = useRef<HTMLDivElement>(null);
  const tagTriggerRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const startListRef = useRef<HTMLDivElement>(null);
  const endListRef = useRef<HTMLDivElement>(null);
  const catPanelRef = useRef<HTMLDivElement>(null);
  const tagListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dropdownOpen || !catPanelRef.current) return;
    return attachSmoothScroll(catPanelRef.current);
  }, [dropdownOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tagDropdownOpen || !tagListRef.current) return;
    return attachSmoothScroll(tagListRef.current);
  }, [tagDropdownOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Only lock the toggle for instances (series_id != null); templates can still turn off repeat
  const isSeriesInstance = !!(editTask && editTask.series_id != null);
  // Chuỗi đã có sẵn trước khi mở modal (template hoặc instance). Khi đó ô Bắt đầu/Kết thúc
  // chỉ là giờ của riêng ngày này, nên lịch lặp không chạy theo nó nữa.
  const isExistingSeries = !!(editTask && (editTask.repeat_daily === 1 || editTask.series_id != null));

  // Có ngày đặt giờ thì chuỗi xuất hiện mỗi ngày (ngày còn lại nằm ở khay); chỉ chọn thứ
  // mà không đặt giờ thì chuỗi chỉ xuất hiện đúng các thứ đó — xem repeatSlotOn.
  const repeatTimedDays = timedDays(repeatSlots);
  const dowList = (days: number[]) => days.map((d) => t.taskModal.repeatDowShort[d]).join(", ");
  function repeatHintText(): string {
    if (isSeriesInstance) return t.taskModal.repeatSeriesHint;
    if (!repeatDaily || repeatSlots.length === 0) return t.taskModal.repeatHint;
    if (repeatTimedDays.length > 0) {
      return repeatTimedDays.length < 7 ? t.taskModal.repeatHintTimed(dowList(repeatTimedDays)) : t.taskModal.repeatHint;
    }
    return repeatSlots.length < 7 ? t.taskModal.repeatHintDays(dowList(repeatSlots.map((s) => s.day))) : t.taskModal.repeatHint;
  }

  useEffect(() => {
    if (editTask) {
      setTitle(editTask.title);
      setDesc(editTask.description ?? "");
      setCategory(editTask.category);
      setRepeatDaily(editTask.repeat_daily === 1 || editTask.series_id != null);
      if (editTask.repeat_daily === 1 || editTask.series_id != null) {
        setRepeatSlots(editorRepeatSlots(editTask.repeat_days));
      }
      setSelectedTagIds(taskTags[editTask.id] ?? calendarTaskTags[editTask.id] ?? []);
      setGoalId(editTask.goal_id ?? null);
      const entry =
        taskTimeEntries.find((e) => e.task_id === editTask.id && e.date === editTask.date) ??
        calendarTimeEntries.find((e) => e.task_id === editTask.id && e.date === editTask.date);
      if (entry) {
        setStartTime(entry.start_time);
        setEndTime(entry.end_time);
      }
    }
  }, [editTask]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
        setColorPickerFor(null);
        setColorPickerPos(null);
      }
      if (tagDropRef.current && !tagDropRef.current.contains(e.target as Node)) {
        setTagDropdownOpen(false);
        setShowNewTagInput(false);
        setNewTagInput("");
      }
      if (startRef.current && !startRef.current.contains(e.target as Node)) {
        setStartOpen(false);
      }
      if (endRef.current && !endRef.current.contains(e.target as Node)) {
        setEndOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!startOpen || !startListRef.current) return;
    const selected = startListRef.current.querySelector(".time-option.selected") as HTMLElement | null;
    if (selected) selected.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [startOpen]);

  useEffect(() => {
    if (!endOpen || !endListRef.current) return;
    const selected = endListRef.current.querySelector(".time-option.selected") as HTMLElement | null;
    if (selected) selected.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [endOpen]);

  function validateTimes(): boolean {
    if (!startTime && !endTime) return true;
    if (startTime && !endTime) {
      setTimeError(t.taskModal.endTimeLabel + " ?");
      return false;
    }
    if (!startTime && endTime) {
      setTimeError(t.taskModal.startTimeLabel + " ?");
      return false;
    }
    const [sh, sm] = startTime.split(":").map(Number);
    const [eh, em] = endTime.split(":").map(Number);
    if (eh * 60 + em <= sh * 60 + sm) {
      setTimeError(t.taskCard.timeEndBeforeStart);
      return false;
    }
    setTimeError("");
    return true;
  }

  // Không chọn thứ nào vẫn hợp lệ: lặp mỗi ngày, không đặt giờ
  function validateSchedule(): boolean {
    if (!repeatDaily) return true;
    const bad = repeatSlots.find((s) => s.start && s.end && toMinutes(s.end) <= toMinutes(s.start));
    if (bad) {
      setScheduleError(`${t.taskModal.repeatDowFull[bad.day]} · ${t.taskCard.timeEndBeforeStart}`);
      return false;
    }
    setScheduleError("");
    return true;
  }

  // Bật lặp: mặc định chưa chọn thứ nào = mỗi ngày, không đặt giờ (như "Lặp lại hàng ngày"
  // trước đây). Muốn cố định thứ/giờ thì chọn chip — ngày mới chọn mang giờ của task.
  function handleToggleRepeat() {
    if (isSeriesInstance) return;
    setScheduleError("");
    setRepeatDaily(!repeatDaily);
  }

  function toggleRepeatDay(day: number) {
    setScheduleError("");
    setRepeatSlots((slots) => {
      if (slots.some((s) => s.day === day)) return slots.filter((s) => s.day !== day);
      // Ngày mới thêm lấy giờ của chuỗi (ngày đầu tiên có giờ), chưa có thì lấy giờ của task
      const ref = slots.find((s) => s.start && s.end);
      const start = ref?.start ?? (startTime || null);
      const end = ref?.end ?? (endTime || null);
      return [...slots, { day, start: start && end ? start : null, end: start && end ? end : null }].sort(
        (a, b) => a.day - b.day,
      );
    });
  }

  function updateSlotTime(day: number, field: "start" | "end", value: string) {
    setScheduleError("");
    setRepeatSlots((slots) =>
      slots.map((s) => {
        if (s.day !== day) return s;
        // Chọn "Không đặt giờ" ở ô nào cũng bỏ giờ của cả ngày → không bao giờ còn nửa vời
        if (!value) return { ...s, start: null, end: null };
        if (field === "end") return { ...s, end: value, start: s.start ?? fromMinutes(Math.max(toMinutes(value) - 30, 0)) };
        // Dời giờ bắt đầu thì giữ nguyên thời lượng cũ (chặn 23:45 — task không qua nửa đêm)
        const duration = s.start && s.end ? toMinutes(s.end) - toMinutes(s.start) : 0;
        const shifted = Math.min(toMinutes(value) + duration, 23 * 60 + 45);
        const end = duration > 0 && shifted > toMinutes(value) ? fromMinutes(shifted) : getDefaultEndTime(value);
        return { ...s, start: value, end };
      }),
    );
  }

  // Chuỗi mới (đang thiết lập trong modal này): ngày nào còn giữ đúng giờ cũ của task
  // thì đổi theo khi user đổi ô Bắt đầu/Kết thúc — đặt giờ sau khi bật lặp vẫn khớp.
  function followMainTime(prevStart: string, prevEnd: string, nextStart: string, nextEnd: string) {
    if (isExistingSeries) return;
    const timed = !!(nextStart && nextEnd);
    setRepeatSlots((slots) =>
      slots.map((s) =>
        (s.start ?? "") === prevStart && (s.end ?? "") === prevEnd
          ? { ...s, start: timed ? nextStart : null, end: timed ? nextEnd : null }
          : s,
      ),
    );
  }

  // Nút "Không đặt giờ" cạnh 2 ô giờ: xóa cả Bắt đầu lẫn Kết thúc trong 1 lần bấm.
  // Giờ kết thúc lại thành "tự điền" → chọn lại giờ bắt đầu thì kết thúc tự theo +30 phút.
  function clearTimes() {
    setStartOpen(false);
    setEndOpen(false);
    setTimeError("");
    if (!startTime && !endTime) return;
    followMainTime(startTime, endTime, "", "");
    setStartTime("");
    setEndTime("");
    endAutoRef.current = true;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (!validateTimes()) return;
    if (!validateSchedule()) return;

    const date = taskDate;
    const timeEntry = startTime && endTime ? { startTime, endTime } : undefined;
    const scheduleJson = repeatDaily ? serializeRepeatDays(repeatSlots) : null;

    if (editTask) {
      // Chỉ gửi lịch khi thực sự đổi — đổi lịch sẽ làm lại các buổi tương lai của chuỗi
      const scheduleChanged = repeatDaily && scheduleJson !== (editTask.repeat_days ?? null);
      await updateTask(editTask.id, {
        title: title.trim(),
        description: description.trim() || null,
        category,
        repeat_daily: repeatDaily ? 1 : 0,
        ...(scheduleChanged ? { repeat_days: scheduleJson } : {}),
        // Chỉ gửi khi đổi: với task lặp, goal_id ghi cho cả chuỗi từ ngày này
        ...(goalId !== (editTask.goal_id ?? null) ? { goal_id: goalId } : {}),
      });
      await setTaskTags(editTask.id, selectedTagIds);
      if (timeEntry) {
        await saveTimeEntry(editTask.id, editTask.date, timeEntry.startTime, timeEntry.endTime);
      } else {
        await deleteTimeEntry(editTask.id, editTask.date);
      }
    } else {
      const newId = await addTask(
        {
          title: title.trim(),
          description: description.trim() || undefined,
          category,
          date,
          repeat_daily: repeatDaily ? 1 : 0,
          repeat_days: scheduleJson,
          goal_id: goalId,
        },
        timeEntry,
        selectedTagIds.length ? selectedTagIds : undefined,
      );
      if (newId && schedule) schedule.onCreated(newId);
    }
    onClose();
  }

  function handleTagDropdownClick() {
    if (!tagDropdownOpen && tagTriggerRef.current) {
      const rect = tagTriggerRef.current.getBoundingClientRect();
      setTagPanelStyle({
        position: "fixed",
        ...dropdownVerticalStyle(rect, TAG_PANEL_HEIGHT),
        left: rect.left,
        width: Math.max(rect.width, 200),
        right: "auto",
      });
      setTagSearch("");
      setTimeout(() => tagSearchInputRef.current?.focus(), 0);
    }
    setTagDropdownOpen((v) => !v);
  }

  function toggleTag(id: number) {
    setSelectedTagIds((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
  }

  async function handleCreateTag() {
    const name = newTagInput.trim();
    if (!name) return;
    const newId = await addTag(name);
    setSelectedTagIds((prev) => [...prev, newId]);
    setNewTagInput("");
    setShowNewTagInput(false);
  }

  function handleNewTagKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      handleCreateTag();
    }
    if (e.key === "Escape") {
      setShowNewTagInput(false);
      setNewTagInput("");
    }
  }

  return createPortal(
    <div className="modal-overlay" {...overlayHandlers}>
      <div className="modal task-modal">
        <div className="modal-title">
          {editTask ? t.taskModal.editTitle : schedule ? t.taskModal.scheduleTitle : t.taskModal.addTitle}
        </div>

        <form onSubmit={handleSubmit} className="task-form">
          <div className="task-form-body">
            <div className="task-form-col task-form-what">
              <div className="form-group">
                <label className="form-label">{t.taskModal.taskNameLabel}</label>
                <input
                  className="form-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t.taskModal.taskNamePlaceholder}
                  autoFocus
                  spellCheck={false}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t.taskModal.descLabel}</label>
                <ResizableTextarea
                  className="form-input"
                  value={description}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder={t.taskModal.descPlaceholder}
                  rows={2}
                  spellCheck={false}
                />
              </div>

              <div className="form-row" style={{ marginBottom: 14 }}>
                {/* Category */}
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">{t.taskModal.categoryLabel}</label>
                  <div className="cat-dropdown" ref={dropdownRef}>
                    <button
                      ref={catTriggerRef}
                      type="button"
                      className="cat-dropdown-trigger"
                      onClick={() => {
                        if (!dropdownOpen && catTriggerRef.current) {
                          const rect = catTriggerRef.current.getBoundingClientRect();
                          const spaceBelow = window.innerHeight - rect.bottom - 8;
                          const spaceAbove = rect.top - 8;
                          const panelMaxH = 320;
                          if (spaceBelow >= 150) {
                            setCatPanelStyle({
                              position: "fixed",
                              top: rect.bottom + 4,
                              left: rect.left,
                              width: rect.width,
                              maxHeight: `${Math.min(panelMaxH, spaceBelow)}px`,
                              right: "auto",
                            });
                          } else {
                            setCatPanelStyle({
                              position: "fixed",
                              bottom: window.innerHeight - rect.top + 4,
                              top: "auto",
                              left: rect.left,
                              width: rect.width,
                              maxHeight: `${Math.min(panelMaxH, spaceAbove)}px`,
                              right: "auto",
                            });
                          }
                        }
                        setDropdownOpen((v) => !v);
                        setColorPickerFor(null);
                      }}
                    >
                      <span className="cat-color-dot" style={{ background: effectiveCatColor(category) }} />
                      <span className="cat-dropdown-label">{CATEGORIES.find((c) => c.value === category)?.label}</span>
                      <IconChevronDown size={13} className={`cat-dropdown-chevron${dropdownOpen ? " open" : ""}`} />
                    </button>
                    {dropdownOpen &&
                      createPortal(
                        <>
                        <div className="cat-dropdown-panel" style={catPanelStyle} ref={catPanelRef} onMouseDown={(e) => e.stopPropagation()}>
                          {CATEGORIES.map((cat) => (
                            <React.Fragment key={cat.value}>
                              {cat.separator && <div className="cat-dropdown-divider" />}
                            <div
                              className={`cat-dropdown-item${category === cat.value ? " selected" : ""}`}
                            >
                              <button
                                type="button"
                                className="cat-dropdown-item-btn"
                                onClick={() => {
                                  setCategory(cat.value);
                                  setDropdownOpen(false);
                                  setColorPickerFor(null);
                                }}
                              >
                                <span className="cat-color-dot" style={{ background: effectiveCatColor(cat.value) }} />
                                <span>{cat.label}</span>
                              </button>
                              <button
                                type="button"
                                className={`cat-item-dots${colorPickerFor === cat.value ? " active" : ""}`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const isOpening = colorPickerFor !== cat.value;
                                  if (isOpening) {
                                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                    setColorPickerPos({
                                      top: Math.max(8, Math.min(rect.top, window.innerHeight - COLOR_POPUP_HEIGHT - 8)),
                                      left: rect.right + 8,
                                    });
                                  } else {
                                    setColorPickerPos(null);
                                  }
                                  setColorPickerFor((prev) => (prev === cat.value ? null : cat.value));
                                }}
                                title={t.taskModal.changeColor}
                              >
                                <IconDotsVertical size={16} />
                              </button>
                            </div>
                            </React.Fragment>
                          ))}
                        </div>
                        {/* Popup màu PHẢI là sibling của panel, không lồng bên trong: .cat-dropdown-panel có
                            backdrop-filter → tạo containing block cho position:fixed, popup sẽ bị định vị
                            theo panel và bị overflow của panel cắt mất (không bấm được màu nào). */}
                        {colorPickerFor && colorPickerPos && (
                          <div
                            className="cat-color-popup"
                            style={{ position: "fixed", top: colorPickerPos.top, left: colorPickerPos.left }}
                            onMouseDown={(e) => e.stopPropagation()}
                          >
                            {COLOR_PALETTE.map((color) => {
                              const active = effectiveCatColor(colorPickerFor) === color;
                              return (
                                <button
                                  key={color}
                                  type="button"
                                  className={`color-swatch${active ? " color-swatch-active" : ""}`}
                                  style={{ background: color }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateTaskColor(colorPickerFor, color);
                                  }}
                                  title={color}
                                >
                                  {active && <IconCheck size={10} strokeWidth={3} color="#fff" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        </>,
                        document.body,
                      )}
                  </div>
                </div>

                {/* Tag dropdown */}
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">
                    <IconTag size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
                    {t.taskModal.tagLabel}
                  </label>
                  <div className="tag-dropdown" ref={tagDropRef}>
                    <button
                      ref={tagTriggerRef}
                      type="button"
                      className={`tag-dropdown-trigger${tagDropdownOpen ? " open" : ""}`}
                      onClick={handleTagDropdownClick}
                    >
                      {selectedTagIds.length === 0 ? (
                        <>
                          <IconTag size={13} className="time-dropdown-icon muted" />
                          <span className="tag-dropdown-label placeholder">{t.taskModal.noTag}</span>
                        </>
                      ) : (
                        <span className="tag-dropdown-label">
                          {(() => {
                            const sel = tags.filter((tg) => selectedTagIds.includes(tg.id));
                            return sel.length === 1 ? sel[0].name : `${sel[0]?.name ?? ""} +${sel.length - 1}`;
                          })()}
                        </span>
                      )}
                      <IconChevronDown size={13} className={`cat-dropdown-chevron${tagDropdownOpen ? " open" : ""}`} />
                    </button>
                    {tagDropdownOpen &&
                      createPortal(
                        <div className="tag-dropdown-panel" style={tagPanelStyle} onMouseDown={(e) => e.stopPropagation()}>
                          {tags.length > 0 && (
                            <div className="tag-dropdown-search-wrap">
                              <input
                                ref={tagSearchInputRef}
                                className="tag-dropdown-search"
                                type="text"
                                placeholder={t.calendar.filterTagSearch}
                                value={tagSearch}
                                onChange={(e) => setTagSearch(e.target.value)}
                                spellCheck={false}
                                onClick={(e) => e.stopPropagation()}
                              />
                            </div>
                          )}
                          <div className="tag-dropdown-list" ref={tagListRef}>
                            {tags.length === 0 && <div className="tag-dropdown-empty">{t.tags.noTags}</div>}
                            {tags.length > 0 &&
                              tagSearch &&
                              !tags.some((tag) => tag.name.toLowerCase().includes(tagSearch.toLowerCase())) && (
                                <div className="tag-dropdown-empty">{t.tags.noTags}</div>
                              )}
                            {tags
                              .filter((tag) => !tagSearch || tag.name.toLowerCase().includes(tagSearch.toLowerCase()))
                              .map((tag) => {
                                const selected = selectedTagIds.includes(tag.id);
                                return (
                                  <div key={tag.id} className={`tag-dropdown-item${selected ? " selected" : ""}`}>
                                    {renamingTagId === tag.id ? (
                                      <>
                                        <input
                                          className="tag-dropdown-rename-input"
                                          value={renameInput}
                                          onChange={(e) => setRenameInput(e.target.value)}
                                          spellCheck={false}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                              if (renameInput.trim()) updateTag(tag.id, renameInput.trim());
                                              setRenamingTagId(null);
                                            }
                                            if (e.key === "Escape") setRenamingTagId(null);
                                          }}
                                          onClick={(e) => e.stopPropagation()}
                                          autoFocus
                                        />
                                        <button
                                          type="button"
                                          className="tag-dropdown-action-btn"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            if (renameInput.trim()) updateTag(tag.id, renameInput.trim());
                                            setRenamingTagId(null);
                                          }}
                                        >
                                          <IconCheck size={12} />
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          className="tag-dropdown-item-select"
                                          onClick={() => toggleTag(tag.id)}
                                        >
                                          <span className="tag-dropdown-check">
                                            {selected && <IconCheck size={13} strokeWidth={3} />}
                                          </span>
                                          <span>{tag.name}</span>
                                        </button>
                                        <div className="tag-dropdown-item-actions">
                                          <button
                                            type="button"
                                            className="tag-dropdown-action-btn"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setRenamingTagId(tag.id);
                                              setRenameInput(tag.name);
                                            }}
                                          >
                                            <IconPencil size={12} />
                                          </button>
                                          <button
                                            type="button"
                                            className="tag-dropdown-action-btn tag-dropdown-action-delete"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              softDeleteTag(tag.id);
                                              setSelectedTagIds((prev) => prev.filter((id) => id !== tag.id));
                                            }}
                                          >
                                            <IconTrash size={12} />
                                          </button>
                                        </div>
                                      </>
                                    )}
                                  </div>
                                );
                              })}
                          </div>
                          <div className="tag-dropdown-footer">
                            {showNewTagInput ? (
                              <div className="tag-picker-new-input">
                                <input
                                  ref={newTagInputRef}
                                  className="tag-picker-input"
                                  value={newTagInput}
                                  onChange={(e) => setNewTagInput(e.target.value)}
                                  spellCheck={false}
                                  onKeyDown={handleNewTagKeyDown}
                                  placeholder={t.tags.addPlaceholder}
                                  autoFocus
                                />
                                <button type="button" className="tag-picker-confirm" onClick={handleCreateTag}>
                                  <IconCheck size={12} strokeWidth={3} />
                                </button>
                                <button
                                  type="button"
                                  className="tag-picker-cancel"
                                  onClick={() => {
                                    setShowNewTagInput(false);
                                    setNewTagInput("");
                                  }}
                                >
                                  <IconX size={12} />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="tag-dropdown-add-btn"
                                onClick={() => {
                                  setShowNewTagInput(true);
                                  setTimeout(() => newTagInputRef.current?.focus(), 0);
                                }}
                              >
                                {t.tags.createNew}
                              </button>
                            )}
                          </div>
                        </div>,
                        document.body,
                      )}
                  </div>
                </div>
              </div>

              <GoalPicker year={Number(taskDate.slice(0, 4))} value={goalId} onChange={setGoalId} />
            </div>

            <div className="task-form-col task-form-when">
              {schedule && (
                <div className="form-group">
                  <label className="form-label">{t.taskModal.dayLabel}</label>
                  <div className="repeat-days" role="radiogroup" aria-label={t.taskModal.dayLabel}>
                    {schedule.days.map(({ date, disabled }) => {
                      const d = new Date(date + "T00:00:00");
                      const on = date === pickedDate;
                      return (
                        <button
                          key={date}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          disabled={disabled}
                          className={`repeat-day-chip schedule-day-chip${on ? " on" : ""}`}
                          title={t.taskModal.repeatDowFull[d.getDay()]}
                          onClick={() => setPickedDate(date)}
                        >
                          <span className="schedule-day-dow">{t.taskModal.repeatDowShort[d.getDay()]}</span>
                          <span className="schedule-day-num">{d.getDate()}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="form-row time-row">
                <TimeDropdown
                  label={t.taskModal.startTimeLabel}
                  noTimeOutside
                  value={startTime}
                  open={startOpen}
                  setOpen={setStartOpen}
                  onChange={(v) => {
                    let nextEnd = endTime;
                    if (endAutoRef.current) nextEnd = getDefaultEndTime(v);
                    else if (!editTask && endTime === startTime) nextEnd = v;
                    followMainTime(startTime, endTime, v, nextEnd);
                    setEndTime(nextEnd);
                    setStartTime(v);
                    setTimeError("");
                  }}
                  dropRef={startRef}
                  listRef={startListRef}
                />
                <TimeDropdown
                  label={t.taskModal.endTimeLabel}
                  noTimeOutside
                  value={endTime}
                  open={endOpen}
                  setOpen={setEndOpen}
                  onChange={(v) => {
                    endAutoRef.current = false;
                    followMainTime(startTime, endTime, startTime, v);
                    setEndTime(v);
                    setTimeError("");
                  }}
                  dropRef={endRef}
                  listRef={endListRef}
                />
                <button
                  type="button"
                  className={`time-clear-btn${!startTime && !endTime ? " on" : ""}`}
                  aria-pressed={!startTime && !endTime}
                  onClick={clearTimes}
                >
                  <IconClockOff size={14} />
                  {t.taskModal.noTime}
                </button>
              </div>
              {timeError && <div className="time-error">{timeError}</div>}
              {schedule && !timeError && <div className="schedule-time-hint">{t.taskModal.scheduleHint}</div>}

              {!schedule && (
                <div className="form-group">
                  <div className="repeat-row">
                    <div>
                      <div className="form-label" style={{ marginBottom: 2 }}>
                        {t.taskModal.repeatLabel}
                      </div>
                      <div className="repeat-hint">{repeatHintText()}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch${repeatDaily ? " on" : ""}`}
                      onClick={handleToggleRepeat}
                      aria-pressed={repeatDaily}
                      style={isSeriesInstance ? { opacity: 0.5, cursor: "default" } : undefined}
                    />
                  </div>

                  {repeatDaily && (
                    <div className="repeat-schedule">
                      <div className="repeat-days" role="group" aria-label={t.taskModal.repeatDaysLabel}>
                        {WEEK_DAYS.map((day) => {
                          const on = repeatSlots.some((s) => s.day === day);
                          return (
                            <button
                              key={day}
                              type="button"
                              className={`repeat-day-chip${on ? " on" : ""}`}
                              aria-pressed={on}
                              title={t.taskModal.repeatDowFull[day]}
                              onClick={() => toggleRepeatDay(day)}
                            >
                              {t.taskModal.repeatDowShort[day]}
                            </button>
                          );
                        })}
                      </div>

                      {repeatSlots.length > 0 && (
                        <div className="repeat-slots">
                          {repeatSlots.map((slot) => (
                            <div key={slot.day} className="repeat-slot">
                              <span className="repeat-slot-day">{t.taskModal.repeatDowFull[slot.day]}</span>
                              <SlotTimeField value={slot.start ?? ""} onChange={(v) => updateSlotTime(slot.day, "start", v)} />
                              <span className="repeat-slot-sep">–</span>
                              <SlotTimeField value={slot.end ?? ""} onChange={(v) => updateSlotTime(slot.day, "end", v)} />
                            </div>
                          ))}
                        </div>
                      )}

                      {scheduleError && <div className="time-error repeat-schedule-error">{scheduleError}</div>}
                      <div className="repeat-note">
                        {repeatSlots.length === 0
                          ? t.taskModal.repeatEveryDayNote
                          : repeatTimedDays.length > 0
                            ? t.taskModal.repeatOtherDaysNote
                            : t.taskModal.repeatNoTimeNote}
                        {isExistingSeries && ` · ${t.taskModal.repeatApplyNote}`}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t.taskModal.cancel}
            </button>
            <button type="submit" className="btn btn-primary">
              {editTask ? t.taskModal.save : schedule ? t.taskModal.scheduleSubmit : t.taskModal.add}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
