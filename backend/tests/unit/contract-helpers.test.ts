import fs from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { assertMatchesContract, COVERAGE_FILE, matchPathTemplate } from '../contract/helpers.js';

function records(): Array<{ method: string; path: string; status: number }> {
  if (!fs.existsSync(COVERAGE_FILE)) return [];
  return fs
    .readFileSync(COVERAGE_FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

describe('契約測試工具 (T015)', () => {
  beforeEach(() => {
    fs.rmSync(COVERAGE_FILE, { force: true });
  });

  it('把實際路徑還原成契約樣板', () => {
    expect(matchPathTemplate('/api/sessions')).toBe('/api/sessions');
    expect(matchPathTemplate('/api/sessions/ABC123/join')).toBe('/api/sessions/{code}/join');
    expect(matchPathTemplate('/api/sessions/ABC123/state?x=1')).toBe('/api/sessions/{code}/state');
    expect(matchPathTemplate('/nope')).toBeUndefined();
  });

  it('符合 schema 的回應通過，並以 append 方式留下一行紀錄', () => {
    assertMatchesContract('POST', '/api/sessions', 201, { code: 'ABC123', teacherToken: 't' });
    assertMatchesContract('POST', '/api/sessions', 201, { code: 'ZZZ999', teacherToken: 'u' });
    expect(records()).toEqual([
      { method: 'POST', path: '/api/sessions', status: 201 },
      { method: 'POST', path: '/api/sessions', status: 201 },
    ]);
  });

  it('缺少必要欄位或型別錯誤時失敗，且不留下覆蓋紀錄', () => {
    expect(() => assertMatchesContract('POST', '/api/sessions', 201, { code: 'ABC123' })).toThrow(
      /不符合契約/,
    );
    expect(() =>
      assertMatchesContract('POST', '/api/sessions', 201, { code: 1, teacherToken: 't' }),
    ).toThrow(/不符合契約/);
    expect(records()).toEqual([]);
  });

  it('可驗證以 $ref 共用的錯誤回應（422 → Error schema）', () => {
    assertMatchesContract('POST', '/api/sessions', 422, {
      error: 'VALIDATION_ERROR',
      message: 'x',
    });
    expect(() => assertMatchesContract('POST', '/api/sessions', 422, { error: 'X' })).toThrow(
      /不符合契約/,
    );
  });

  it('契約未宣告的狀態碼或不存在的路徑會失敗', () => {
    expect(() => assertMatchesContract('POST', '/api/sessions', 500, {})).toThrow(/未宣告/);
    expect(() => assertMatchesContract('GET', '/api/sessions', 200, {})).toThrow(/沒有/);
  });
});
