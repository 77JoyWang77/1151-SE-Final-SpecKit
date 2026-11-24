import type { ReactNode } from 'react';

// 空狀態（002 FR-005）：虛線框與較淡的文字色（用 token 色，不用 opacity）。
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="my-2 rounded-ui border border-dashed border-line px-3 py-4 text-center text-ink-muted">
      {children}
    </p>
  );
}
