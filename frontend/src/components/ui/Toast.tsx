import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { FeedbackKind } from './FeedbackMessage';

// 浮動訊息（002 FR-024）：「匯入中」「已匯入 N 題」這類操作進度與完成訊息，
// 浮現在畫面右下角，可按 × 提前關閉；完成訊息幾秒後自動消失，進行中的訊息留到操作結束。
// 錯誤（kind="error"、role="alert"）也用這個元件，但不自動消失，要按 × 才關閉（FR-024）。
// role 沿用 FeedbackMessage 的規則：原本是 status 的才傳入，文字放在帶 role 的元素內，
// 讓螢幕閱讀器與 001 測試讀到的內容不變。

/**
 * 所有浮動訊息共用的容器（右下角，由上而下排列）：同時有多則訊息時依序疊放、不互相遮住；
 * 放在 <body> 下，也不受頁面中 sticky 區塊的堆疊層級影響。
 */
function stackRoot(): HTMLElement {
  let el = document.getElementById('toast-stack');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast-stack';
    el.className = 'toast-stack';
    document.body.append(el);
  }
  return el;
}

/** 完成訊息自動消失前的停留時間。 */
export const TOAST_HIDE_MS = 5000;

export function Toast({
  kind,
  role,
  autoHide = false,
  onClose,
  children,
}: {
  kind: Extract<FeedbackKind, 'success' | 'busy' | 'error'>;
  role?: 'status' | 'alert';
  /** true：停留 TOAST_HIDE_MS 後自動呼叫 onClose。 */
  autoHide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!autoHide) return;
    const timer = setTimeout(onClose, TOAST_HIDE_MS);
    return () => clearTimeout(timer);
  }, [autoHide, onClose]);

  return createPortal(
    <div className="toast" data-kind={kind}>
      <p role={role} data-kind={kind}>
        {children}
      </p>
      <button type="button" className="toast-close" aria-label="關閉訊息" onClick={onClose}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </button>
    </div>,
    stackRoot(),
  );
}

/**
 * 以物件識別判斷「這一次」的訊息是否已被關閉：每次失敗產生新的物件，關閉舊的不影響下一次。
 * 回傳 [是否顯示, 關閉]。
 */
export function useDismissible<T extends object>(value: T | null): [boolean, () => void] {
  const [closed, setClosed] = useState<T | null>(null);
  // 關閉函式只在 value 改變時更新，autoHide 的計時不會因為其他重新渲染而重來。
  const close = useCallback(() => setClosed(value), [value]);
  return [value !== null && value !== closed, close];
}
