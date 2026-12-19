import type { Task, TaskTimeEntry } from "../../types";

/** Task đã xếp giờ của ngày đang xem, theo thứ tự khối "Hôm nay": chưa xong
 *  trước, đã xong sau — mỗi nhóm theo giờ bắt đầu. Task còn trong khay
 *  (chưa có time entry) không tính. Dùng chung TodayView + FocusView. */
export function agendaTasks(tasks: Task[], entries: TaskTimeEntry[]): Task[] {
  return tasks
    .filter((task) => entries.some((e) => e.task_id === task.id))
    .sort((a, b) => {
      if (a.is_done !== b.is_done) return a.is_done ? 1 : -1;
      const ea = entries.find((e) => e.task_id === a.id);
      const eb = entries.find((e) => e.task_id === b.id);
      return (ea?.start_time ?? "").localeCompare(eb?.start_time ?? "");
    });
}
