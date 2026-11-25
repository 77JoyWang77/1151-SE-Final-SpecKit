import { describe, expect, it } from 'vitest';
import { axisStep, showAxisLabel, tipSide } from '../src/components/chart-axis';

// 直條圖軸標籤：依寬度與條數決定間隔，放得下就每根都標（使用者要求）。

const labelled = (last: number, step: number) =>
  Array.from({ length: last }, (_, i) => i + 1).filter((n) => showAxisLabel(n, last, step));

describe('axisStep', () => {
  it('寬度足夠時每根都標', () => {
    expect(axisStep(800, 10)).toBe(1);
    expect(axisStep(800, 30)).toBe(1); // 每根約 26px，兩位數標籤放得下
  });

  it('變窄或條數變多時拉大間隔', () => {
    expect(axisStep(340, 30)).toBe(2);
    expect(axisStep(340, 100)).toBe(10);
  });

  it('量不到寬度時沿用每 5 根標一次', () => {
    expect(axisStep(0, 30)).toBe(5);
  });
});

describe('showAxisLabel', () => {
  it('間隔 1：全部標示', () => {
    expect(labelled(6, 1)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('間隔 5：第 1 根、5 的倍數；最後一根離上一個標籤太近時不標', () => {
    expect(labelled(12, 5)).toEqual([1, 5, 10]);
    expect(labelled(13, 5)).toEqual([1, 5, 10, 13]);
  });

  it('間隔 2：第 1 根緊鄰第 2 根，不另外標', () => {
    expect(labelled(7, 2)).toEqual([2, 4, 6]);
  });
});

describe('tipSide（提示位置）', () => {
  it('一般柱子置中；只有靠近邊緣、置中會被裁切的柱子貼齊該側（PR #70 審查）', () => {
    // 50 根、寬 1000px：每根 20px，中心離邊緣不到 56px 的是前 3 根與後 3 根。
    const sides = Array.from({ length: 50 }, (_, i) => tipSide(i, 50, 1000));
    expect(sides.slice(0, 3)).toEqual(['start', 'start', 'start']);
    expect(sides.slice(3, 47).every((s) => s === undefined)).toBe(true);
    expect(sides.slice(47)).toEqual(['end', 'end', 'end']);
  });

  it('柱子夠寬時全部置中；量不到寬度時也置中', () => {
    expect(Array.from({ length: 5 }, (_, i) => tipSide(i, 5, 1000))).toEqual(
      Array(5).fill(undefined),
    );
    expect(tipSide(0, 50, 0)).toBeUndefined();
  });
});
