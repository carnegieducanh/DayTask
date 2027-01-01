import { useEffect } from 'react';
import { useAppStore } from '../store/appStore';
import { isEditableTarget } from '../utils/isEditableTarget';

// Đang có modal, hoặc đang viết dở bài Nhật ký → Space không chuyển trang.
const BLOCKERS =
  '.modal-overlay, .books-modal-overlay, .quotes-modal-overlay, .update-overlay, [data-unsaved]';

// Space ở bất kỳ tab nào → chế độ tập trung (FocusView), giống bấm logo; đang ở đó rồi thì sang
// tab Lịch. Nhấn liên tiếp là qua lại giữa hai trang (Lịch mở được cả khi bị ẩn khỏi thanh).
// Nghe ở pha capture để chạy trước onKeyDown riêng của các hàng role="button" (Tầm nhìn).
export function useFocusShortcut() {
  const openFocusView = useAppStore((s) => s.openFocusView);
  const setActiveTab = useAppStore((s) => s.setActiveTab);

  useEffect(() => {
    // Nút vừa bấm chuột vẫn giữ focus. data-pointer-nav = chưa đi bằng phím Tab kể từ lần bấm
    // hoặc lăn chuột gần nhất (lăn cũng tính, vì Shift + lăn chuyển tab mà không bấm gì):
    // Space không "bấm" lại nút đó, và App.css ẩn viền focus mà Chromium vẽ lên nó khi nhấn
    // phím bất kỳ (Space, Shift…). Đi bằng Tab thì cả hai trở lại như thường.
    const root = document.documentElement;
    root.setAttribute('data-pointer-nav', '');

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) root.removeAttribute('data-pointer-nav');
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.isComposing || isEditableTarget(e.target)) return;
      if (!root.hasAttribute('data-pointer-nav') && document.activeElement !== document.body) return;
      if (document.querySelector(BLOCKERS)) return;
      if (document.querySelector(':active')) return; // đang giữ chuột (kéo thả)
      e.preventDefault(); // không cuộn trang, không bấm lại nút đang focus
      e.stopPropagation();
      if (e.repeat) return;
      if (useAppStore.getState().activeTab === 'focus') setActiveTab('calendar');
      else openFocusView();
    }
    function handlePointer() {
      root.setAttribute('data-pointer-nav', '');
    }

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointer, true);
    window.addEventListener('wheel', handlePointer, { capture: true, passive: true });
    return () => {
      root.removeAttribute('data-pointer-nav');
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointer, true);
      window.removeEventListener('wheel', handlePointer, true);
    };
  }, [openFocusView, setActiveTab]);
}
