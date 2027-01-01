import {
  IconBooks,
  IconCalendar,
  IconCalendarStats,
  IconChartDots,
  IconFolderCode,
  IconNotebook,
  IconQuote,
  IconSun,
  IconTelescope,
  type Icon,
} from '@tabler/icons-react';
import type { NavTab } from '../types';

/** Các tab trên thanh điều hướng, đúng thứ tự hiển thị. Tên lấy từ `t.nav[labelKey]`. */
export const NAV_ITEMS: { id: NavTab; labelKey: Exclude<NavTab, 'kanban'> | 'yearPlan'; Icon: Icon }[] = [
  { id: 'today', labelKey: 'today', Icon: IconSun },
  { id: 'calendar', labelKey: 'calendar', Icon: IconCalendar },
  { id: 'kanban', labelKey: 'yearPlan', Icon: IconCalendarStats },
  { id: 'vision', labelKey: 'vision', Icon: IconTelescope },
  { id: 'projects', labelKey: 'projects', Icon: IconFolderCode },
  { id: 'books', labelKey: 'books', Icon: IconBooks },
  { id: 'journal', labelKey: 'journal', Icon: IconNotebook },
  { id: 'quotes', labelKey: 'quotes', Icon: IconQuote },
  { id: 'heatmap', labelKey: 'heatmap', Icon: IconChartDots },
];

const HIDDEN_TABS_KEY = 'hiddenTabs';

export function firstVisibleTab(hidden: NavTab[]): NavTab | undefined {
  return NAV_ITEMS.find((item) => !hidden.includes(item.id))?.id;
}

/** Các tab người dùng đã ẩn. Dữ liệu hỏng hoặc ẩn hết thì coi như không ẩn tab nào. */
export function loadHiddenTabs(): NavTab[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(HIDDEN_TABS_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    const hidden = NAV_ITEMS.map((item) => item.id).filter((id) => stored.includes(id));
    return firstVisibleTab(hidden) ? hidden : [];
  } catch {
    return [];
  }
}

export function saveHiddenTabs(hidden: NavTab[]) {
  localStorage.setItem(HIDDEN_TABS_KEY, JSON.stringify(hidden));
}
