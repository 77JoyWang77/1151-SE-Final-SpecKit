import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertMatchesContract, matchPathTemplate } from '../contract/helpers.js';

// 本檔只測工具本身，因此一律寫入「獨立的暫存紀錄檔」，絕不碰正式的 .contract-coverage/records.jsonl：
// Vitest 會平行執行各測試檔，正式紀錄檔由 globalSetup 在整輪測試開始前清空，
// 在這裡刪除或精確比對它，會清掉其他測試檔已寫入的覆蓋紀錄，或因並行追加而隨機失敗。
let dir: string;
let file: string;

function records(): Array<{ method: string; path: string; status: number }> {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

describe('契約測試工具 (T015)', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-helpers-'));
    file = path.join(dir, 'records.jsonl');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('把實際路徑還原成契約樣板', () => {
    expect(matchPathTemplate('/api/sessions')).toBe('/api/sessions');
    expect(matchPathTemplate('/api/sessions/ABC123/join')).toBe('/api/sessions/{code}/join');
    expect(matchPathTemplate('/api/sessions/ABC123/state?x=1')).toBe('/api/sessions/{code}/state');
    expect(matchPathTemplate('/nope')).toBeUndefined();
  });

  it('符合 schema 的回應通過，並以 append 方式留下一行紀錄', () => {
    const body = { code: 'ABC123', teacherToken: 't' };
    assertMatchesContract('POST', '/api/sessions', 201, body, { coverageFile: file });
    assertMatchesContract('POST', '/api/sessions', 201, body, { coverageFile: file });
    expect(records()).toEqual([
      { method: 'POST', path: '/api/sessions', status: 201 },
      { method: 'POST', path: '/api/sessions', status: 201 },
    ]);
  });

  it('缺少必要欄位或型別錯誤時失敗，且不留下覆蓋紀錄', () => {
    const opts = { coverageFile: file };
    expect(() =>
      assertMatchesContract('POST', '/api/sessions', 201, { code: 'ABC123' }, opts),
    ).toThrow(/不符合契約/);
    expect(() =>
      assertMatchesContract('POST', '/api/sessions', 201, { code: 1, teacherToken: 't' }, opts),
    ).toThrow(/不符合契約/);
    expect(records()).toEqual([]);
  });

  it('可驗證以 $ref 共用的錯誤回應（422 → Error schema）', () => {
    const opts = { coverageFile: file };
    assertMatchesContract(
      'POST',
      '/api/sessions',
      422,
      { error: 'VALIDATION_ERROR', message: 'x' },
      opts,
    );
    expect(() => assertMatchesContract('POST', '/api/sessions', 422, { error: 'X' }, opts)).toThrow(
      /不符合契約/,
    );
  });

  it('契約未宣告的狀態碼或不存在的路徑會失敗', () => {
    const opts = { coverageFile: file };
    expect(() => assertMatchesContract('POST', '/api/sessions', 500, {}, opts)).toThrow(/未宣告/);
    expect(() => assertMatchesContract('GET', '/api/sessions', 200, {}, opts)).toThrow(/沒有/);
    expect(records()).toEqual([]);
  });

  it('record: false 時不寫任何紀錄', () => {
    assertMatchesContract(
      'POST',
      '/api/sessions',
      201,
      { code: 'ABC123', teacherToken: 't' },
      { record: false, coverageFile: file },
    );
    expect(records()).toEqual([]);
  });
});
