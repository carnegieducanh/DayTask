import { useState, useEffect, useMemo, useRef, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { IconCalendarPlus, IconCheck, IconPlus, IconTrash } from '@tabler/icons-react';
import { addDays, format } from 'date-fns';
import { vi as viLocale } from 'date-fns/locale';
import { useAppStore } from '../../store/appStore';
import { useT } from '../../i18n';
import type { Task } from '../../types';
import AddTaskModal, { type ScheduleFromChecklist } from './AddTaskModal';
import {
  WeeklyItem,
  dbLoadWeekItems,
  dbGetWeeklyItems,
  dbAddWeeklyItem,
  dbToggleWeeklyItem,
  dbUpdateWeeklyItem,
  dbDeleteWeeklyItem,
  dbLinkWeeklyItemTask,
  getWeekKey,
  formatWeekRange,
} from '../../store/weeklyChecklistDb';

const UNDO_DURATION = 4000;

export function WeeklyChecklist({ selectedDate }: { selectedDate: string }) {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const tasks = useAppStore((s) => s.tasks);
  const calendarTasks = useAppStore((s) => s.calendarTasks);
  const taskTimeEntries = useAppStore((s) => s.taskTimeEntries);
  const calendarTimeEntries = useAppStore((s) => s.calendarTimeEntries);
  const checklistVersion = useAppStore((s) => s.checklistVersion);
  const [items, setItems] = useState<WeeklyItem[]>([]);
  const [scheduling, setScheduling] = useState<WeeklyItem | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [transitioningIds, setTransitioningIds] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [newText, setNewText] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [pendingDelete, setPendingDelete] = useState<WeeklyItem | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDeleteRef = useRef<WeeklyItem | null>(null);
  pendingDeleteRef.current = pendingDelete;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const today = new Date();
  const todayStr = format(today, 'yyyy-MM-dd');
  const tomorrowStr = format(addDays(today, 1), 'yyyy-MM-dd');
  const selectedDay = new Date(selectedDate + 'T00:00:00');
  const weekKey = getWeekKey(selectedDay);
  const todayWeekKey = getWeekKey(today);
  const weekRange = formatWeekRange(selectedDay, language === 'vi' ? viLocale : undefined);

  useEffect(() => {
    // An item deleted in this week moments ago is still in the DB until the
    // undo window ends — keep it hidden when coming back to the week.
    dbLoadWeekItems(weekKey, todayWeekKey).then(loaded =>
      setItems(loaded.filter(i => i.id !== pendingDeleteRef.current?.id))
    );
  }, [weekKey]);

  // Tích/bỏ tích task đã lên lịch từ đây (dải tuần, khối Hôm nay, tab Lịch) → mục checklist
  // đã được đổi trong DB; tải lại tuần đang xem, mục vừa xong chạy hiệu ứng tích như bấm tay.
  const seenVersionRef = useRef(checklistVersion);
  useEffect(() => {
    if (checklistVersion === seenVersionRef.current) return;
    seenVersionRef.current = checklistVersion;
    let cancelled = false;
    dbGetWeeklyItems(weekKey).then((loaded) => {
      if (cancelled) return;
      const fresh = loaded.filter(i => i.id !== pendingDeleteRef.current?.id);
      const before = new Map(itemsRef.current.map(i => [i.id, i.is_done]));
      const newlyDone = fresh.filter(i => i.is_done && before.get(i.id) === false).map(i => i.id);
      if (newlyDone.length === 0) {
        setItems(fresh);
        return;
      }
      setTransitioningIds(prev => new Set([...prev, ...newlyDone]));
      setTimeout(() => {
        setItems(fresh);
        setTransitioningIds(prev => new Set([...prev].filter(id => !newlyDone.includes(id))));
      }, 350);
    });
    return () => { cancelled = true; };
  }, [checklistVersion, weekKey]);

  useEffect(() => {
    if (adding) addInputRef.current?.focus();
  }, [adding]);

  useEffect(() => {
    if (editingId !== null) editInputRef.current?.focus();
  }, [editingId]);

  // Auto-confirm delete after UNDO_DURATION
  useEffect(() => {
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    if (!pendingDelete) return;
    deleteTimerRef.current = setTimeout(async () => {
      await dbDeleteWeeklyItem(pendingDelete.id);
      setPendingDelete(null);
    }, UNDO_DURATION);
    return () => { if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current); };
  }, [pendingDelete]);

  // Leaving Today (another tab) unmounts this before the undo window ends:
  // finish the delete instead of dropping it, or the item is back next time.
  useEffect(() => () => {
    if (pendingDeleteRef.current) dbDeleteWeeklyItem(pendingDeleteRef.current.id);
  }, []);

  async function handleToggle(item: WeeklyItem) {
    if (!item.is_done) {
      setTransitioningIds(prev => new Set(prev).add(item.id));
      setTimeout(async () => {
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, is_done: true } : i));
        setTransitioningIds(prev => { const next = new Set(prev); next.delete(item.id); return next; });
        await dbToggleWeeklyItem(item.id, true);
      }, 350);
    } else {
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, is_done: false } : i));
      await dbToggleWeeklyItem(item.id, false);
    }
  }

  async function handleAdd(keepAdding = false) {
    const text = newText.trim();
    setNewText('');
    if (!text) {
      setAdding(false);
      return;
    }
    if (!keepAdding) setAdding(false);
    const position = items.length;
    const id = await dbAddWeeklyItem(weekKey, text, position);
    if (id > 0) {
      setItems(prev => [...prev, { id, week_key: weekKey, text, is_done: false, position, task_id: null }]);
    }
    if (keepAdding) setTimeout(() => addInputRef.current?.focus(), 0);
  }

  function handleStartEdit(item: WeeklyItem) {
    setEditingId(item.id);
    setEditText(item.text);
  }

  async function handleSaveEdit() {
    if (editingId === null) return;
    const text = editText.trim();
    if (text) {
      setItems(prev => prev.map(i => (i.id === editingId ? { ...i, text } : i)));
      await dbUpdateWeeklyItem(editingId, text);
    }
    setEditingId(null);
    setEditText('');
  }

  function handleEditKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') handleSaveEdit();
    else if (e.key === 'Escape') {
      setEditingId(null);
      setEditText('');
    }
  }

  function handleDelete(item: WeeklyItem) {
    // If there's already a pending delete, confirm it immediately
    if (pendingDelete) {
      dbDeleteWeeklyItem(pendingDelete.id);
      if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    }
    setItems(prev => prev.filter(i => i.id !== item.id));
    setPendingDelete(item);
  }

  function handleUndoDelete() {
    if (!pendingDelete) return;
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    // Undone after switching to another week: it's still in the DB, so it
    // shows again when its own week loads — don't drop it into this one.
    if (pendingDelete.week_key === weekKey) {
      setItems(prev => {
        const restored = [...prev, pendingDelete];
        return restored.sort((a, b) => a.position - b.position || a.id - b.id);
      });
    }
    setPendingDelete(null);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') handleAdd(true);
    else if (e.key === 'Escape') {
      setAdding(false);
      setNewText('');
    }
  }

  const pending = items.filter(i => !i.is_done);
  const done = items.filter(i => i.is_done);
  const sorted = [...pending, ...done];

  // Task đã lên lịch: tasks (ngày đang chọn, mới nhất) đè lên cache lịch cả năm
  const taskById = useMemo(
    () => new Map([...calendarTasks, ...tasks].map(task => [task.id, task])),
    [calendarTasks, tasks]
  );
  const entryOf = (task: Task) =>
    taskTimeEntries.find(e => e.task_id === task.id && e.date === task.date) ??
    calendarTimeEntries.find(e => e.task_id === task.id && e.date === task.date);

  /** Task còn hiệu lực của mục: đã xong, hoặc hôm nay / sắp tới. Task đã qua mà chưa xong
   *  thì coi như chưa lên lịch — hiện lại nút để xếp sang ngày khác. */
  function liveTaskOf(item: WeeklyItem): Task | null {
    const task = item.task_id != null ? taskById.get(item.task_id) : undefined;
    if (!task) return null;
    return task.is_done || task.date >= todayStr ? task : null;
  }

  function whenLabel(task: Task): string {
    const d = new Date(task.date + 'T00:00:00');
    const day =
      task.date === todayStr ? t.weeklyChecklist.whenToday
      : task.date === tomorrowStr ? t.weeklyChecklist.whenTomorrow
      : `${t.taskModal.repeatDowShort[d.getDay()]} ${format(d, 'dd/MM')}`;
    const entry = entryOf(task);
    return `${day} · ${entry ? entry.start_time : t.weeklyChecklist.whenInTray}`;
  }

  // Lên lịch được từ tuần hiện tại trở đi; ngày đã qua trong tuần thì không chọn được
  const canSchedule = weekKey >= todayWeekKey;
  const scheduleProps: ScheduleFromChecklist | null = scheduling && {
    title: scheduling.text,
    days: Array.from({ length: 7 }, (_, i) => {
      const date = format(addDays(new Date(weekKey + 'T00:00:00'), i), 'yyyy-MM-dd');
      return { date, disabled: date < todayStr };
    }),
    initialDate: selectedDate >= todayStr ? selectedDate : todayStr,
    onCreated: (taskId) => {
      const itemId = scheduling.id;
      setItems(prev => prev.map(i => (i.id === itemId ? { ...i, task_id: taskId } : i)));
      dbLinkWeeklyItemTask(itemId, taskId);
    },
  };

  return (
    <div className="today-todo">
      <div className="today-todo-header">
        <span className="today-todo-title">{t.weeklyChecklist.title}</span>
        <span className="today-todo-range">{weekRange}</span>
        {items.length > 0 && (
          <span className="today-todo-stats">{done.length}/{items.length}</span>
        )}
        <button
          className="today-todo-add"
          onClick={() => setAdding(true)}
          title={t.weeklyChecklist.addLabel}
          aria-label={t.weeklyChecklist.addLabel}
        >
          <IconPlus size={14} />
        </button>
      </div>

      <div className="today-todo-items">
        {sorted.map(item => (
          <div
            key={item.id}
            className={`today-todo-item${item.is_done ? ' done' : ''}${transitioningIds.has(item.id) ? ' completing' : ''}`}
          >
            <button className="today-todo-check" onClick={() => handleToggle(item)}>
              <IconCheck size={12} strokeWidth={3} />
            </button>

            {editingId === item.id ? (
              <input
                ref={editInputRef}
                className="today-todo-input"
                value={editText}
                onChange={e => setEditText(e.target.value)}
                onKeyDown={handleEditKeyDown}
                onBlur={handleSaveEdit}
                spellCheck={false}
              />
            ) : (
              <span className="today-todo-text" onClick={() => handleStartEdit(item)}>
                {item.text}
              </span>
            )}

            {editingId !== item.id && !item.is_done && (() => {
              // Mục đã tích: bỏ chú thích để tên không bị cắt
              const live = liveTaskOf(item);
              if (live) {
                const when = whenLabel(live);
                return (
                  <button
                    className="today-todo-when"
                    onClick={() => setEditingTask(live)}
                    title={t.weeklyChecklist.scheduledTip(when)}
                  >
                    {when}
                  </button>
                );
              }
              if (!canSchedule) return null;
              return (
                <button
                  className="today-todo-schedule"
                  onClick={() => setScheduling(item)}
                  title={t.weeklyChecklist.scheduleTip}
                  aria-label={t.weeklyChecklist.schedule}
                >
                  <IconCalendarPlus size={13} />
                  <span>{t.weeklyChecklist.schedule}</span>
                </button>
              );
            })()}

            {editingId !== item.id && (
              <button className="today-todo-del" onClick={() => handleDelete(item)}>
                <IconTrash size={13} />
              </button>
            )}
          </div>
        ))}

        {adding && (
          <div className="today-todo-item">
            <span className="today-todo-check" aria-hidden="true" />
            <input
              ref={addInputRef}
              className="today-todo-input"
              value={newText}
              onChange={e => setNewText(e.target.value)}
              onKeyDown={handleKeyDown}
              onBlur={() => handleAdd()}
              placeholder={t.weeklyChecklist.addPlaceholder}
              spellCheck={false}
            />
          </div>
        )}

        {items.length === 0 && !adding && (
          <div className="today-panel-empty today-todo-empty" onClick={() => setAdding(true)}>
            {t.weeklyChecklist.hintEmpty}
          </div>
        )}
      </div>

      {scheduleProps && <AddTaskModal schedule={scheduleProps} onClose={() => setScheduling(null)} />}
      {editingTask && <AddTaskModal editTask={editingTask} onClose={() => setEditingTask(null)} />}

      {pendingDelete && createPortal(
        <div className="delete-toast" role="status">
          <span className="delete-toast-msg">{t.toast.deleted(pendingDelete.text)}</span>
          <button className="delete-toast-undo" onClick={handleUndoDelete}>
            {t.toast.undo}
          </button>
        </div>,
        document.querySelector('.main-wrap') ?? document.body
      )}
    </div>
  );
}
