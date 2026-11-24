import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

// 002（使用者要求）：分頁（WAI-ARIA tabs）。用於首頁的身分切換與老師的兩種登入方式。
// 未選取的面板設為 inert 並以 visibility 隱藏（仍佔位，使容器大小固定）：不能聚焦、螢幕閱讀器讀不到，
// 但仍留在 DOM，表單的狀態（已輸入的內容）在切換間保留。左右方向鍵、Home、End 切換分頁。

export interface TabItem<T extends string> {
  value: T;
  label: string;
  content: ReactNode;
}

interface Props<T extends string> {
  /** 分頁列的可存取名稱（例如「身分」）。 */
  label: string;
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  /** 分頁列的外觀：segmented（整列等寬，用於主要切換）或 underline（用於次要切換）。 */
  variant?: 'segmented' | 'underline';
}

export function Tabs<T extends string>({
  label,
  items,
  value,
  onChange,
  variant = 'segmented',
}: Props<T>) {
  const base = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const index = Math.max(
    0,
    items.findIndex((item) => item.value === value),
  );

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const last = items.length - 1;
    const next =
      e.key === 'ArrowRight'
        ? (index + 1) % items.length
        : e.key === 'ArrowLeft'
          ? (index - 1 + items.length) % items.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    onChange(items[next]!.value);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        className={`tab-list tab-list-${variant}`}
        onKeyDown={onKeyDown}
      >
        {items.map((item, i) => (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${item.value}`}
            aria-selected={i === index}
            aria-controls={`${base}-panel-${item.value}`}
            tabIndex={i === index ? 0 : -1}
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {/* 面板疊在同一格（.tab-panels）：容器高度取最高的面板，切換時大小與按鈕位置不變。 */}
      <div className="tab-panels">
        {items.map((item, i) => (
          <div
            key={item.value}
            role="tabpanel"
            id={`${base}-panel-${item.value}`}
            aria-labelledby={`${base}-tab-${item.value}`}
            className="tab-panel"
            data-active={i === index ? '' : undefined}
            inert={i !== index}
          >
            {item.content}
          </div>
        ))}
      </div>
    </div>
  );
}
