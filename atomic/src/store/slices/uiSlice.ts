import type { StateCreator } from 'zustand';
import { format } from 'date-fns';
import { invoke } from '@tauri-apps/api/core';
import type { Task, Tab, NavTab, Theme, Language, AccentColor } from '../../types';
import { firstVisibleTab, loadHiddenTabs, saveHiddenTabs } from '../../utils/navTabs';
import { isTauri } from '../mockDb';
import type { AppState } from '../appStore';

export interface UiSlice {
  activeTab: Tab;
  /** Tab ẩn khỏi thanh điều hướng (chọn trong Cài đặt); lối tắt từ tab khác vẫn mở được. */
  hiddenTabs: NavTab[];
  theme: Theme;
  /** Ngày hôm nay theo đồng hồ máy; đổi khi qua nửa đêm (syncToday). */
  today: string;
  selectedDate: string;
  selectedYear: number;
  loading: boolean;

  reminderPopup: Task | null;
  snoozedUntil: Record<number, number>;
  openAddGoalModal: boolean;
  uiScale: number;
  openSettingsModal: boolean;
  kanbanDragActiveId: number | null;
  language: Language;
  autostart: boolean;
  accentColor: AccentColor;
  customAccentColor: string;
  savedAccentColors: string[];
  birthDate: string | null; // 'YYYY-MM-DD' — tab Tầm nhìn dùng để tính tuổi
  /** Đích cuộn một lần khi HeatmapView mount (HeatmapView tự xóa sau khi cuộn). */
  heatmapScrollTarget: 'weekTop' | null;
  /** Ngày 'YYYY-MM-DD' CalendarView mở ở view Ngày khi mount (CalendarView tự xóa). */
  calendarOpenDate: string | null;

  setActiveTab: (tab: Tab) => void;
  /** Ẩn/hiện một tab trên thanh điều hướng; luôn giữ lại ít nhất một tab. */
  setTabHidden: (tab: NavTab, hidden: boolean) => void;
  showAllTabs: () => void;
  /** Mở chế độ tập trung (FocusView) ở hôm nay — bấm logo hoặc phím Space. */
  openFocusView: () => void;
  /** Mở tab Heatmap và cuộn tới top danh mục/tag của tuần hiện tại. */
  openHeatmapWeekTop: () => void;
  setHeatmapScrollTarget: (target: 'weekTop' | null) => void;
  /** Mở tab Lịch ở view Ngày của `date`. */
  openCalendarDay: (date: string) => void;
  setCalendarOpenDate: (date: string | null) => void;
  toggleTheme: () => void;
  setUiScale: (scale: number) => void;
  setLanguage: (lang: Language) => void;
  setAccentColor: (color: AccentColor) => void;
  setCustomAccentColor: (hex: string) => void;
  saveAccentColor: (hex: string) => void;
  removeAccentColor: (hex: string) => void;
  setBirthDate: (date: string | null) => void;
  setOpenSettingsModal: (val: boolean) => void;
  setSelectedDate: (date: string) => void;
  /** Sang ngày mới: cập nhật `today`, đang xem hôm nay thì ngày đang xem đi theo. */
  syncToday: () => void;
  setSelectedYear: (year: number) => void;
  setReminderPopup: (task: Task | null) => void;
  snoozeReminder: (taskId: number, minutes: number) => void;
  dismissReminder: () => void;
  setOpenAddGoalModal: (val: boolean) => void;
  setKanbanDragActiveId: (id: number | null) => void;
  initAutostart: () => Promise<void>;
  setAutostart: (v: boolean) => Promise<void>;
}

export const createUiSlice: StateCreator<AppState, [], [], UiSlice> = (set, get) => ({
  activeTab: firstVisibleTab(loadHiddenTabs()) ?? 'today',
  hiddenTabs: loadHiddenTabs(),
  theme: (localStorage.getItem('theme') as Theme) ?? 'light',
  today: format(new Date(), 'yyyy-MM-dd'),
  selectedDate: format(new Date(), 'yyyy-MM-dd'),
  selectedYear: new Date().getFullYear(),
  loading: false,

  reminderPopup: null,
  snoozedUntil: {},
  openAddGoalModal: false,
  uiScale: parseFloat(localStorage.getItem('uiScale') ?? '1.1'),
  openSettingsModal: false,
  kanbanDragActiveId: null,
  language: (localStorage.getItem('language') as Language) ?? 'vi',
  autostart: true,
  accentColor: (localStorage.getItem('accentColor') as AccentColor) ?? 'blue',
  customAccentColor: localStorage.getItem('customAccentColor') ?? '#185FA5',
  savedAccentColors: JSON.parse(localStorage.getItem('savedAccentColors') ?? '[]'),
  birthDate: localStorage.getItem('birthDate') || null,
  heatmapScrollTarget: null,
  calendarOpenDate: null,

  setActiveTab: (tab) => set({ activeTab: tab }),

  setTabHidden: (tab, hidden) => {
    const others = get().hiddenTabs.filter((id) => id !== tab);
    const next = hidden ? [...others, tab] : others;
    const fallback = firstVisibleTab(next);
    if (!fallback) return;
    saveHiddenTabs(next);
    set({ hiddenTabs: next });
    // Ẩn đúng tab đang mở → sang tab đầu tiên còn hiện
    if (hidden && get().activeTab === tab) {
      if (fallback === 'today') get().setSelectedDate(format(new Date(), 'yyyy-MM-dd'));
      set({ activeTab: fallback });
    }
  },

  showAllTabs: () => {
    saveHiddenTabs([]);
    set({ hiddenTabs: [] });
  },

  openFocusView: () => {
    get().setSelectedDate(format(new Date(), 'yyyy-MM-dd'));
    set({ activeTab: 'focus' });
  },

  openCalendarDay: (date) => set({ calendarOpenDate: date, activeTab: 'calendar' }),
  setCalendarOpenDate: (date) => set({ calendarOpenDate: date }),

  openHeatmapWeekTop: () => {
    // Tuần này chỉ có ở năm hiện tại (năm cũ mở ở tuần cuối năm).
    const year = new Date().getFullYear();
    if (get().selectedYear !== year) get().setSelectedYear(year);
    set({ heatmapScrollTarget: 'weekTop', activeTab: 'heatmap' });
  },

  setHeatmapScrollTarget: (target) => set({ heatmapScrollTarget: target }),

  setUiScale: (scale) => {
    localStorage.setItem('uiScale', String(scale));
    set({ uiScale: scale });
  },

  setLanguage: (lang) => {
    localStorage.setItem('language', lang);
    set({ language: lang });
  },

  setAccentColor: (color) => {
    localStorage.setItem('accentColor', color);
    set({ accentColor: color });
  },

  setCustomAccentColor: (hex) => {
    localStorage.setItem('customAccentColor', hex);
    set({ customAccentColor: hex });
  },

  saveAccentColor: (hex) => {
    const prev: string[] = JSON.parse(localStorage.getItem('savedAccentColors') ?? '[]');
    const deduped = [hex, ...prev.filter(c => c !== hex)].slice(0, 8);
    localStorage.setItem('savedAccentColors', JSON.stringify(deduped));
    set({ savedAccentColors: deduped });
  },

  removeAccentColor: (hex) => {
    const prev: string[] = JSON.parse(localStorage.getItem('savedAccentColors') ?? '[]');
    const updated = prev.filter(c => c !== hex);
    localStorage.setItem('savedAccentColors', JSON.stringify(updated));
    set({ savedAccentColors: updated });
  },

  setBirthDate: (date) => {
    if (date) localStorage.setItem('birthDate', date);
    else localStorage.removeItem('birthDate');
    set({ birthDate: date });
  },

  setOpenSettingsModal: (val) => set({ openSettingsModal: val }),

  toggleTheme: () => {
    const next: Theme = get().theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('theme', next);
    set({ theme: next });
  },

  setSelectedDate: (date) => {
    set({ selectedDate: date });
    get().loadTasks(date);
  },

  syncToday: () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    const prev = get().today;
    if (today === prev) return;
    set({ today });
    // Đang xem lại một ngày khác thì giữ nguyên ngày đó
    if (get().selectedDate === prev) get().setSelectedDate(today);
  },

  setSelectedYear: (year) => {
    set({ selectedYear: year });
    get().loadGoals(year);
  },

  setReminderPopup: (task) => set({ reminderPopup: task }),

  snoozeReminder: (taskId, minutes) => {
    const until = Date.now() + minutes * 60 * 1000;
    set((state) => ({
      snoozedUntil: { ...state.snoozedUntil, [taskId]: until },
      reminderPopup: null,
    }));
  },

  dismissReminder: () => set({ reminderPopup: null }),
  setOpenAddGoalModal: (val) => set({ openAddGoalModal: val }),
  setKanbanDragActiveId: (id) => set({ kanbanDragActiveId: id }),

  initAutostart: async () => {
    if (!isTauri()) return;
    const firstRun = !localStorage.getItem('autostartInitialized');
    // Bản dev (`tauri dev`) không được ghi registry Run — nếu không, mục khởi động
    // sẽ trỏ sang target\debug\atomic.exe (có console) và bật PowerShell khi mở máy.
    if (firstRun && !import.meta.env.DEV) {
      await invoke('plugin:autostart|enable');
      localStorage.setItem('autostartInitialized', '1');
      set({ autostart: true });
    } else {
      const enabled = await invoke<boolean>('plugin:autostart|is_enabled');
      set({ autostart: enabled });
    }
  },

  setAutostart: async (v) => {
    set({ autostart: v });
    if (!isTauri() || import.meta.env.DEV) return;
    if (v) {
      await invoke('plugin:autostart|enable');
    } else {
      await invoke('plugin:autostart|disable');
    }
  },
});
