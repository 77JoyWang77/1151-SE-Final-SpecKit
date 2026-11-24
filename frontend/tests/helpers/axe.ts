import axe from 'axe-core';
import { expect } from 'vitest';

// T005：結構性無障礙檢查（002 research U-D9、SC-005）。
// jsdom 無法計算顏色，對比由 design-tokens.test.ts 負責，這裡關閉 color-contrast。
export async function expectNoSeriousA11yIssues(container: Element): Promise<void> {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.html) }));
  expect(serious).toEqual([]);
}
