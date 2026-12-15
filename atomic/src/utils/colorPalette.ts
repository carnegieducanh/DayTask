// Bảng màu chọn cho danh mục / task — 24 màu sự kiện của Google Calendar (bộ "Modern"),
// đúng thứ tự trong bảng chọn màu sự kiện của calendar.google.com (lấy mẫu từ ảnh chụp 2026-12-15).
// Lưới 6 cột: mỗi hàng tự thành một dải sắc độ (đỏ/cam → vàng/lục → lục/lam → tím/trung tính).
export const COLOR_PALETTE: string[] = [
  '#AD1457', // Radicchio
  '#D81B60', // Cherry blossom
  '#E67C73', // Flamingo
  '#D50000', // Tomato
  '#F4511E', // Tangerine
  '#EF6C00', // Pumpkin
  '#F09300', // Mango
  '#F6BF26', // Banana
  '#E4C441', // Citron
  '#C0CA33', // Avocado
  '#7CB342', // Pistachio
  '#0B8043', // Basil
  '#33B679', // Sage
  '#009688', // Eucalyptus
  '#039BE5', // Peacock
  '#4285F4', // Cobalt
  '#7986CB', // Lavender
  '#3F51B5', // Blueberry
  '#B39DDB', // Wisteria
  '#9E69AF', // Amethyst
  '#8E24AA', // Grape
  '#795548', // Cocoa
  '#616161', // Graphite
  '#A79B8E', // Birch
];

// Bảng màu cũ (bản dịu của chính 24 màu trên, dùng tới v0.3.64) → màu mới cùng tên.
// Ghép theo tên màu chứ không theo ô lưới, để task cam vẫn cam, xanh vẫn xanh.
// Cùng bảng ghép nằm trong migration v33 (src-tauri/src/lib.rs). v33 đã chạy trên DB thật
// nên KHÔNG sửa SQL của nó (sqlx báo lệch checksum) — đổi bảng màu lần sau thì thêm migration mới.
export const LEGACY_COLOR_MAP: Record<string, string> = {
  '#C05476': '#AD1457', // Radicchio
  '#D85675': '#D81B60', // Cherry blossom
  '#D38179': '#E67C73', // Flamingo
  '#DA5234': '#D50000', // Tomato
  '#E3683E': '#F4511E', // Tangerine
  '#DD7835': '#EF6C00', // Pumpkin
  '#E0963C': '#F09300', // Mango
  '#E4B751': '#F6BF26', // Banana
  '#D8BE5E': '#E4C441', // Citron
  '#BCC256': '#C0CA33', // Avocado
  '#82AA57': '#7CB342', // Pistachio
  '#489160': '#0B8043', // Basil
  '#54AD7F': '#33B679', // Sage
  '#429A8E': '#009688', // Eucalyptus
  '#4B99D2': '#039BE5', // Peacock
  '#6489DF': '#4285F4', // Cobalt
  '#828BC2': '#7986CB', // Lavender
  '#6E72C3': '#3F51B5', // Blueberry
  '#AE9CCE': '#B39DDB', // Wisteria
  '#A277AF': '#9E69AF', // Amethyst
  '#A75ABA': '#8E24AA', // Grape
  '#957367': '#795548', // Cocoa
  '#7C7C7C': '#616161', // Graphite
  '#A3978B': '#A79B8E', // Birch
};

/** Đổi màu của bảng cũ sang màu mới cùng tên; màu khác giữ nguyên. Dùng khi nhập backup cũ. */
export function upgradeLegacyColor<T extends string | null | undefined>(color: T): T {
  if (!color) return color;
  return (LEGACY_COLOR_MAP[color.toUpperCase()] ?? color) as T;
}
