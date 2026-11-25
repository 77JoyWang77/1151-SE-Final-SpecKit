import { useLayoutEffect, useState, type KeyboardEvent } from 'react';

// 直條圖的軸標籤間隔（使用者要求）：依圖表目前的寬度與條數決定每幾根標一次；
// 放得下就每一根都標，放不下才改成每 2、5、10… 根標一次。

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100];

/** 每個標籤需要的寬度（px）：11px 等寬數字約 7px 一位，左右各留 4px。 */
function labelWidth(maxNumber: number): number {
  return String(maxNumber).length * 7 + 8;
}

/** 依每根條可用的寬度挑最小、但標籤不會互相重疊的間隔；量不到寬度（例如測試環境）時用 5。 */
export function axisStep(chartWidth: number, count: number, maxNumber = count): number {
  if (chartWidth <= 0 || count <= 0) return 5;
  const perBar = chartWidth / count;
  const need = labelWidth(maxNumber);
  return STEPS.find((s) => perBar * s >= need) ?? 100;
}

/**
 * 第 n 根（1 起算，共 last 根）是否標示。間隔為 1 時全部標示；否則標示間隔的倍數，
 * 第 1 根與最後一根只在離最近的標籤夠遠（至少 0.6 個間隔）時才加上。
 */
export function showAxisLabel(n: number, last: number, step: number): boolean {
  if (step === 1 || n % step === 0) return true;
  const room = Math.ceil(step * 0.6);
  if (n === 1) return step - 1 >= room;
  if (n === last) return last % step >= room;
  return false;
}

/**
 * 量測圖表寬度並在大小改變時更新間隔。回傳的 ref 以 callback 形式掛在 <ul> 上，
 * 圖表晚一點才出現（例如展開作答狀況後）也量得到。
 */
export function useAxisStep(count: number, maxNumber = count) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    // ResizeObserver 在開始觀察時會先回報一次目前大小，不必另外量。
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, axisStep(width, count, maxNumber), width] as const;
}

/** 提示框預估的半寬（px）：「第 50 題：30 組」約 100px 寬。 */
const TIP_HALF = 56;

/**
 * 提示位置（使用者要求統一）：一律置中在柱子正上方；只有柱子中心離圖表邊緣不到半個提示寬、
 * 置中會被外層裁切時，才改為貼齊該側（start：由柱子左緣往右；end：由右緣往左）。
 * 量不到寬度時一律置中。
 */
export function tipSide(i: number, count: number, chartWidth: number): 'start' | 'end' | undefined {
  if (chartWidth <= 0 || count <= 0) return undefined;
  const perBar = chartWidth / count;
  if ((i + 0.5) * perBar < TIP_HALF) return 'start';
  if ((count - i - 0.5) * perBar < TIP_HALF) return 'end';
  return undefined;
}

/**
 * 圖表的鍵盤操作（002 SC-005）：整張圖只佔一個 Tab 停留點，焦點進入後以方向鍵（←→↑↓）、
 * Home、End 在各根之間移動；取得焦點的那根顯示與滑鼠提示相同的精確數值。
 */
export function useChartFocus(count: number) {
  const [active, setActive] = useState(0);
  const current = Math.min(active, Math.max(count - 1, 0));
  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    const items = Array.from(e.currentTarget.children) as HTMLElement[];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const last = items.length - 1;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? Math.min(at + 1, last)
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? Math.max(at - 1, 0)
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    items[next]?.focus();
  }
  return { onKeyDown, tabIndexOf: (i: number) => (i === current ? 0 : -1) };
}
