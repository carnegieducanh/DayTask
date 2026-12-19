import { useRef } from "react";
import { format } from "date-fns";
import "../today/today.css";
import "./focus.css";
import { useAppStore } from "../../store/appStore";
import { useSmoothScroll } from "../../hooks/useSmoothScroll";
import { useT } from "../../i18n";
import TodayAgenda from "../today/TodayAgenda";
import { agendaTasks } from "../today/agendaTasks";

// Chế độ tập trung (bấm logo trên thanh điều hướng): chỉ khối "Hôm nay" của tab
// Today, một cột hẹp giữa trang, không khung — không măng-sét, đồng hồ, thống kê
// hay dải tuần. Dữ liệu là tasks/taskTimeEntries của selectedDate (logo đặt về
// hôm nay).
export default function FocusView() {
  const t = useT();
  const tasks = useAppStore((s) => s.tasks);
  const taskTimeEntries = useAppStore((s) => s.taskTimeEntries);
  const selectedDate = useAppStore((s) => s.selectedDate);
  const openCalendarDay = useAppStore((s) => s.openCalendarDay);

  // Cả trang cuộn (danh sách không tự cuộn, xem focus.css), mượt như .today-wrap
  // ở TodayView — lăn chuột ở đâu trên trang cũng cuộn.
  const wrapRef = useRef<HTMLDivElement>(null);
  useSmoothScroll(wrapRef);

  const isToday = selectedDate === format(new Date(), "yyyy-MM-dd");
  const day = new Date(selectedDate + "T00:00:00");
  const label = isToday
    ? t.today.title
    : t.today.heroDate(t.journal.dowShort[day.getDay()], day.getDate(), day.getMonth() + 1);

  return (
    <div className="today-wrap focus-wrap" ref={wrapRef}>
      <div className="focus-sheet">
        <TodayAgenda
          label={label}
          isToday={isToday}
          tasks={agendaTasks(tasks, taskTimeEntries)}
          entries={taskTimeEntries}
          onOpenCalendar={() => openCalendarDay(selectedDate)}
        />
      </div>
    </div>
  );
}
