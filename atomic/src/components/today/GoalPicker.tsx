import { useEffect, useRef, useState } from "react";
import type React from "react";
import { createPortal } from "react-dom";
import { IconCheck, IconChevronDown, IconTarget } from "@tabler/icons-react";
import { useAppStore } from "../../store/appStore";
import { useT } from "../../i18n";
import type { Goal, GoalStatus } from "../../types";

// Ô "Mục tiêu năm" trong form task: gắn task với một mục tiêu của Kế hoạch năm để giờ của
// task (khi xong) được tính cho mục tiêu đó. Dùng lại giao diện dropdown danh mục (.cat-dropdown-*).

const STATUS_ORDER: Record<GoalStatus, number> = { doing: 0, todo: 1, done: 2 };
const PANEL_MAX_H = 300;

interface Props {
  year: number;
  value: number | null;
  onChange: (goalId: number | null) => void;
}

export default function GoalPicker({ year, value, onChange }: Props) {
  const t = useT();
  const { getGoalsForYear, categoryColors } = useAppStore();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [open, setOpen] = useState(false);
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Chỉ nạp lại khi đổi năm — value đổi do chính ô này chọn thì danh sách vẫn như cũ
  const initialValue = useRef(value);
  useEffect(() => {
    let alive = true;
    getGoalsForYear(year, initialValue.current).then((list) => {
      if (!alive) return;
      setGoals(
        [...list].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.position - b.position),
      );
    });
    return () => {
      alive = false;
    };
  }, [year, getGoalsForYear]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function toggle() {
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      setPanelStyle(
        spaceBelow >= 160 || spaceBelow >= spaceAbove
          ? { position: "fixed", top: rect.bottom + 4, left: rect.left, width: rect.width, right: "auto", maxHeight: Math.min(PANEL_MAX_H, spaceBelow) }
          : { position: "fixed", bottom: window.innerHeight - rect.top + 4, top: "auto", left: rect.left, width: rect.width, right: "auto", maxHeight: Math.min(PANEL_MAX_H, spaceAbove) },
      );
    }
    setOpen((v) => !v);
  }

  function pick(id: number | null) {
    onChange(id);
    setOpen(false);
  }

  const selected = value != null ? goals.find((g) => g.id === value) : undefined;

  return (
    <div className="form-group">
      <label className="form-label" title={t.taskModal.goalHint}>
        <IconTarget size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
        {t.taskModal.goalLabel}
      </label>
      <div className="cat-dropdown" ref={wrapRef}>
        <button
          ref={triggerRef}
          type="button"
          className="cat-dropdown-trigger goal-picker-trigger"
          onClick={toggle}
          aria-expanded={open}
        >
          {selected ? (
            <>
              <span className="cat-color-dot" style={{ background: categoryColors[selected.category] }} />
              <span className="cat-dropdown-label goal-picker-label">{selected.title}</span>
            </>
          ) : (
            <span className="cat-dropdown-label goal-picker-label goal-picker-placeholder">{t.taskModal.noGoal}</span>
          )}
          <IconChevronDown size={13} className={`cat-dropdown-chevron${open ? " open" : ""}`} />
        </button>
        {open &&
          createPortal(
            <div
              className="cat-dropdown-panel goal-picker-panel"
              style={panelStyle}
              ref={panelRef}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className={`cat-dropdown-item${value == null ? " selected" : ""}`}>
                <button type="button" className="cat-dropdown-item-btn" onClick={() => pick(null)}>
                  <span className="goal-picker-check">{value == null && <IconCheck size={13} strokeWidth={3} />}</span>
                  <span className="goal-picker-label goal-picker-placeholder">{t.taskModal.noGoal}</span>
                </button>
              </div>
              {goals.length === 0 && <div className="goal-picker-empty">{t.taskModal.goalEmpty(year)}</div>}
              {goals.map((g) => (
                <div
                  key={g.id}
                  className={`cat-dropdown-item${g.id === value ? " selected" : ""}${g.status === "done" ? " goal-picker-done" : ""}`}
                >
                  <button type="button" className="cat-dropdown-item-btn" onClick={() => pick(g.id)} title={g.title}>
                    <span className="goal-picker-check">{g.id === value && <IconCheck size={13} strokeWidth={3} />}</span>
                    <span className="cat-color-dot" style={{ background: categoryColors[g.category] }} />
                    <span className="goal-picker-label">{g.title}</span>
                    <span className="goal-picker-status">
                      {g.year !== year ? g.year : t.kanban.status[g.status]}
                    </span>
                  </button>
                </div>
              ))}
            </div>,
            document.body,
          )}
      </div>
    </div>
  );
}
