import type { ReactNode } from 'react';

// 訊息（002 FR-003；data-model §5）。
// kind 只決定樣式；角色沿用呼叫端既有的標記：原本是 alert／status 的傳入 role，
// 原本沒有 role 的提示不傳（不輸出 role 屬性），以免改變 001 測試與螢幕閱讀器的行為。
// 一行小字，不加底色與色條（使用者要求）；顏色只是輔助，文字本身即說明。不使用 opacity，避免削弱對比（ui-contract §2.4）。
// 錯誤與操作進度改用浮動訊息 Toast（FR-024）；這裡只剩狀態說明與載入中。
export type FeedbackKind = 'success' | 'error' | 'notice' | 'busy';

export function FeedbackMessage({
  kind,
  role,
  children,
}: {
  kind: FeedbackKind;
  role?: 'alert' | 'status';
  children: ReactNode;
}) {
  return (
    <p
      data-kind={kind}
      role={role}
      className="my-2 text-sm data-[kind=busy]:text-ink-muted data-[kind=error]:text-msg-error-fg data-[kind=notice]:text-ink-muted data-[kind=success]:text-msg-success-fg"
    >
      {children}
    </p>
  );
}
