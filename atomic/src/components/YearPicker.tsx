import { useMemo } from 'react';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useT } from '../i18n';
import './YearPicker.css';

interface Props {
  label: string;
  /** Các năm có dữ liệu — ‹ › chỉ đi qua những năm này (và năm hiện tại) */
  years: { year: number }[];
  /** Năm đang lọc; null = xem mọi năm */
  value: number | null;
  onChange: (year: number | null) => void;
}

/** Bộ chọn năm ở góc trái dải trên cùng của tab Dự án và Sách: ‹ › + năm đang xem. */
export default function YearPicker({ label, years, value, onChange }: Props) {
  const t = useT();
  const currentYear = new Date().getFullYear();

  // Năm hiện tại (mặc định khi mở tab) và năm đang lọc luôn có mặt dù chưa có mục nào,
  // để đầu năm mới vẫn quay lại được năm nay sau khi xem năm cũ.
  const stops = useMemo(() => {
    const set = new Set(years.map((item) => item.year));
    set.add(currentYear);
    if (value !== null) set.add(value);
    return [...set].sort((a, b) => a - b);
  }, [years, value, currentYear]);

  // Đang xem mọi năm: coi như đứng sau năm mới nhất, nên ‹ vào năm mới nhất
  const index = value === null ? stops.length : stops.indexOf(value);
  const prev = stops[index - 1];
  const next = stops[index + 1];

  return (
    <div className="year-picker" role="group" aria-label={label}>
      <span className="year-picker-label">{label}</span>
      {/* Nút đứng trước năm để không xê dịch khi chữ đổi độ dài */}
      <div className="year-picker-nav">
        <button
          type="button"
          className="year-picker-btn"
          onClick={() => onChange(prev)}
          disabled={prev === undefined}
          title={t.nav.prevYear}
          aria-label={t.nav.prevYear}
        >
          <IconChevronLeft size={16} />
        </button>
        <button
          type="button"
          className="year-picker-btn"
          onClick={() => onChange(next)}
          disabled={next === undefined}
          title={t.nav.nextYear}
          aria-label={t.nav.nextYear}
        >
          <IconChevronRight size={16} />
        </button>
      </div>
      {/* Bấm vào năm = xem mọi năm; bấm lại = về năm mới nhất */}
      <button
        type="button"
        className="year-picker-value"
        onClick={() => onChange(value === null ? prev : null)}
        title={value === null ? String(prev) : t.nav.allYears}
      >
        {value ?? t.nav.allYears}
      </button>
    </div>
  );
}
