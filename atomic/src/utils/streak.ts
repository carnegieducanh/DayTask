/**
 * Chuỗi ngày liên tiếp dài nhất đạt được trong khoảng từ `from` trở đi.
 * `dates`: các ngày có task xong ('yyyy-MM-dd', không trùng, tăng dần), kể cả trước `from` —
 * chuỗi bắt đầu từ năm trước và kéo sang năm nay vẫn được đếm đủ, không bị cắt ở 1/1.
 */
export function longestStreakSince(dates: string[], from: string): number {
  let longest = 0;
  let current = 0;
  let prev: number | null = null;
  for (const date of dates) {
    const time = new Date(date + 'T00:00:00').getTime();
    current = prev !== null && Math.round((time - prev) / 86400000) === 1 ? current + 1 : 1;
    prev = time;
    if (date >= from && current > longest) longest = current;
  }
  return longest;
}
