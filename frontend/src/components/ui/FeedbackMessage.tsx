import type { ReactNode } from 'react';

// 訊息（002 FR-003；data-model §5）。
// kind 只決定樣式；角色沿用呼叫端既有的標記：原本是 alert／status 的傳入 role，
// 原本沒有 role 的提示不傳（不輸出 role 屬性），以免改變 001 測試與螢幕閱讀器的行為。
// 淡色底＋深色字＋左側色條；不使用 opacity，避免削弱對比（ui-contract §2.4）。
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
      className="my-2 rounded-ui border-l-4 border-current px-3 py-2 data-[kind=busy]:bg-msg-busy-bg data-[kind=busy]:text-msg-busy-fg data-[kind=error]:bg-msg-error-bg data-[kind=error]:text-msg-error-fg data-[kind=notice]:bg-msg-notice-bg data-[kind=notice]:text-msg-notice-fg data-[kind=success]:bg-msg-success-bg data-[kind=success]:text-msg-success-fg"
    >
      {children}
    </p>
  );
}
