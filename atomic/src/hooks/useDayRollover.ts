import { useEffect } from 'react';
import { useAppStore } from '../store/appStore';

// App nằm ở khay hệ thống nhiều ngày liền → qua nửa đêm phải tự sang ngày mới.
// Kiểm tra mỗi đầu phút (cùng nhịp với đồng hồ ở Today) và khi cửa sổ hiện lại / được focus.
export function useDayRollover() {
  const syncToday = useAppStore((s) => s.syncToday);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    function check() {
      // Đang mở modal (thêm/sửa task của ngày cũ) hay đang kéo thả: đợi lần kiểm tra sau
      if (document.querySelector('.modal-overlay') || document.querySelector(':active')) return;
      syncToday();
    }
    function schedule() {
      const now = new Date();
      timer = setTimeout(() => {
        check();
        schedule();
      }, 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 20);
    }

    schedule();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [syncToday]);
}
