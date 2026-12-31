import { endOfWeek, format, startOfWeek } from 'date-fns';

/**
 * Khoảng ngày cần nạp cho tab Lịch khi xem một năm: trọn năm, cộng phần tuần vắt sang năm trước
 * và năm sau. Chỉ nạp 1/1 → 31/12 thì tuần 27/12 – 2/1 bị trống mất các ngày của năm kia.
 */
export function calendarLoadRange(year: number): { startDate: string; endDate: string } {
  return {
    startDate: format(startOfWeek(new Date(year, 0, 1), { weekStartsOn: 0 }), 'yyyy-MM-dd'),
    endDate: format(endOfWeek(new Date(year, 11, 31), { weekStartsOn: 0 }), 'yyyy-MM-dd'),
  };
}
