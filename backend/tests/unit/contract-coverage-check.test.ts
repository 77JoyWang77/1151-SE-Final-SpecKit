import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findMissing,
  formatReport,
  listDeclared,
  readRecords,
  run,
} from '../../scripts/check-contract-coverage.js';

// T071：契約覆蓋檢查器本身的單元測試（缺漏時失敗、齊全時通過）。只使用暫存檔案，
// 不讀寫真正的 .contract-coverage/records.jsonl（其他測試可能同時在寫）。

const DOC = {
  paths: {
    '/api/sessions': {
      post: {
        responses: {
          '201': { content: { 'application/json': { schema: { type: 'object' } } } },
          '422': { $ref: '#/components/responses/ValidationError' },
        },
      },
    },
    '/api/sessions/{code}/state': {
      get: { responses: { '200': {}, '401': { $ref: '#/components/responses/Unauthorized' } } },
    },
    '/api/sessions/{code}/events': {
      get: {
        responses: {
          '200': { content: { 'text/event-stream': { schema: { type: 'string' } } } },
          '401': {},
        },
      },
    },
    '/api/sessions/{code}/export.csv': {
      parameters: [{ name: 'code' }], // 路徑層級的參數不是方法
      get: { responses: { '200': { $ref: '#/components/responses/Csv' }, default: {} } },
    },
  },
  components: {
    responses: {
      ValidationError: { content: { 'application/json': {} } },
      Unauthorized: { content: { 'application/json': {} } },
      Csv: { content: { 'text/csv': {} } },
    },
  },
};

const ALL = [
  { method: 'GET', path: '/api/sessions/{code}/events', status: 401 },
  { method: 'GET', path: '/api/sessions/{code}/export.csv', status: 200 },
  { method: 'GET', path: '/api/sessions/{code}/state', status: 200 },
  { method: 'GET', path: '/api/sessions/{code}/state', status: 401 },
  { method: 'POST', path: '/api/sessions', status: 201 },
  { method: 'POST', path: '/api/sessions', status: 422 },
];

const jsonl = (ops: object[]) => ops.map((o) => JSON.stringify(o)).join('\n') + '\n';

describe('listDeclared', () => {
  it('列出每個路徑 × 方法 × 狀態碼（含 $ref 回應），依序排列', () => {
    expect(listDeclared(DOC)).toEqual(ALL);
  });

  it('略過 SSE（text/event-stream）回應、非三位數的狀態（default）與路徑層級的欄位', () => {
    const declared = listDeclared(DOC);
    expect(declared).not.toContainEqual({
      method: 'GET',
      path: '/api/sessions/{code}/events',
      status: 200,
    });
    expect(declared.every((op) => Number.isInteger(op.status))).toBe(true);
    expect(declared.some((op) => op.method === 'PARAMETERS')).toBe(false);
  });

  it('沒有 paths 的文件得到空清單', () => {
    expect(listDeclared({})).toEqual([]);
  });
});

describe('readRecords', () => {
  it('讀取每行一筆的紀錄，略過空行、不完整與欄位型別錯誤的行；方法轉大寫', () => {
    const text = [
      JSON.stringify({ method: 'post', path: '/api/sessions', status: 201 }),
      '',
      '{"method":"GET","path":"/api/sessions/{code}/state"', // 寫入中斷
      JSON.stringify({ method: 'GET', path: '/x', status: '200' }),
      JSON.stringify({ method: 'GET', path: '/api/sessions/{code}/state', status: 401 }),
    ].join('\r\n');
    expect(readRecords(text)).toEqual([
      { method: 'POST', path: '/api/sessions', status: 201 },
      { method: 'GET', path: '/api/sessions/{code}/state', status: 401 },
    ]);
  });
});

describe('findMissing / formatReport', () => {
  it('全部都有紀錄（含重複紀錄）：沒有缺漏，報告為通過', () => {
    const missing = findMissing(ALL, [...ALL, ...ALL]);
    expect(missing).toEqual([]);
    expect(formatReport(ALL, missing)).toContain('通過：6 項');
  });

  it('缺少的項目逐一列出；方法、路徑或狀態碼任何一項不同都不算覆蓋', () => {
    const records = ALL.filter((op) => op.status !== 422).concat([
      { method: 'GET', path: '/api/sessions', status: 422 },
      { method: 'POST', path: '/api/sessions/{code}', status: 422 },
      { method: 'POST', path: '/api/sessions', status: 400 },
    ]);
    const missing = findMissing(ALL, records);
    expect(missing).toEqual([{ method: 'POST', path: '/api/sessions', status: 422 }]);
    const report = formatReport(ALL, missing);
    expect(report).toContain('5/6 項已驗證，缺少 1 項');
    expect(report).toContain('POST /api/sessions → 422');
  });
});

describe('run（結束碼）', () => {
  let dir: string;
  let openapi: string;
  let records: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-check-'));
    openapi = path.join(dir, 'openapi.yaml');
    records = path.join(dir, 'records.jsonl');
    fs.writeFileSync(openapi, JSON.stringify(DOC)); // JSON 也是合法的 YAML
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('齊全時回 0', () => {
    fs.writeFileSync(records, jsonl(ALL));
    expect(run(openapi, records)).toBe(0);
  });

  it('有缺漏時回 1，並把缺漏項目寫到標準錯誤', () => {
    fs.writeFileSync(records, jsonl(ALL.slice(1)));
    expect(run(openapi, records)).toBe(1);
    expect(String(vi.mocked(console.error).mock.calls[0]?.[0])).toContain(
      'GET /api/sessions/{code}/events → 401',
    );
  });

  it('紀錄檔不存在（沒有先跑完整測試）時回 1', () => {
    expect(run(openapi, records)).toBe(1);
  });

  it('紀錄檔是空的時回 1', () => {
    fs.writeFileSync(records, '');
    expect(run(openapi, records)).toBe(1);
  });
});
