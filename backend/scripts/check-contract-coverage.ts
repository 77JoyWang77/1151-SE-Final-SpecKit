// 契約覆蓋檢查（T071；contracts/openapi.yaml、T015）。
//
// 列出契約中每個「路徑 × 方法 × 宣告的狀態碼」，與契約測試工具（tests/contract/helpers.ts）
// 寫入的 .contract-coverage/records.jsonl 比對：每一項都須至少被一個契約測試以符合 schema 的方式
// 驗證過（工具只在驗證通過後才寫入紀錄）。有任何缺漏即以非零結束碼失敗並列出缺漏項目。
// SSE（text/event-stream）由 events-ticket.test.ts（T023）另行驗證，不列入。
//
// 由 `npm --prefix backend test` 在 vitest 全部跑完後執行；只跑部分測試時不執行。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

export interface Operation {
  method: string; // 大寫，例：POST
  path: string; // 契約中的路徑樣板，例：/api/sessions/{code}/import
  status: number;
}

type Json = Record<string, unknown>;

const key = (op: Operation) => `${op.method} ${op.path} ${op.status}`;

/** 解析 $ref（僅支援文件內的 #/ 指標）。 */
function resolve(doc: Json, value: unknown): Json {
  const ref = (value as Json | undefined)?.$ref;
  if (typeof ref !== 'string') return (value ?? {}) as Json;
  return ref
    .replace(/^#\//, '')
    .split('/')
    .reduce<unknown>((acc, k) => (acc as Json | undefined)?.[k], doc) as Json;
}

/** 契約中宣告的每個「路徑 × 方法 × 狀態碼」（略過 SSE 回應），依路徑、方法、狀態碼排序。 */
export function listDeclared(doc: Json): Operation[] {
  const ops: Operation[] = [];
  const paths = (doc.paths ?? {}) as Record<string, Json>;
  for (const [p, item] of Object.entries(paths)) {
    for (const m of HTTP_METHODS) {
      const op = item[m] as Json | undefined;
      if (!op) continue;
      for (const [status, response] of Object.entries((op.responses ?? {}) as Json)) {
        if (!/^\d{3}$/.test(status)) continue;
        const content = (resolve(doc, response).content ?? {}) as Json;
        if ('text/event-stream' in content) continue;
        ops.push({ method: m.toUpperCase(), path: p, status: Number(status) });
      }
    }
  }
  return ops.sort((a, b) => key(a).localeCompare(key(b)));
}

/** 讀取 records.jsonl（每行一筆 { method, path, status }）；空行與無法解析的行略過。 */
export function readRecords(text: string): Operation[] {
  const records: Operation[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as Partial<Operation>;
      if (
        typeof r.method === 'string' &&
        typeof r.path === 'string' &&
        typeof r.status === 'number'
      ) {
        records.push({ method: r.method.toUpperCase(), path: r.path, status: r.status });
      }
    } catch {
      // 寫入中斷造成的不完整行：略過
    }
  }
  return records;
}

/** 宣告了但沒有任何契約測試驗證過的項目。 */
export function findMissing(declared: Operation[], records: Operation[]): Operation[] {
  const seen = new Set(records.map(key));
  return declared.filter((op) => !seen.has(key(op)));
}

export function formatReport(declared: Operation[], missing: Operation[]): string {
  const covered = declared.length - missing.length;
  if (missing.length === 0) {
    return `契約覆蓋檢查通過：${declared.length} 項皆已由契約測試驗證。`;
  }
  return [
    `契約覆蓋檢查失敗：${covered}/${declared.length} 項已驗證，缺少 ${missing.length} 項：`,
    ...missing.map((op) => `  - ${op.method} ${op.path} → ${op.status}`),
    '請在 tests/ 中以 injectAndValidate（tests/contract/helpers.ts）補上對應的測試。',
  ].join('\n');
}

const here = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(here, '..');
const OPENAPI_PATH = path.resolve(
  BACKEND_ROOT,
  '..',
  'specs',
  '001-classroom-buzz-in',
  'contracts',
  'openapi.yaml',
);
const RECORDS_PATH = path.join(BACKEND_ROOT, '.contract-coverage', 'records.jsonl');

/** 執行檢查並回傳結束碼（0 通過、1 有缺漏或沒有紀錄）。 */
export function run(openapiPath = OPENAPI_PATH, recordsPath = RECORDS_PATH): number {
  const declared = listDeclared(parse(fs.readFileSync(openapiPath, 'utf8')) as Json);
  if (!fs.existsSync(recordsPath)) {
    console.error(
      `找不到契約測試紀錄 ${path.relative(BACKEND_ROOT, recordsPath)}：請先執行完整的 vitest。`,
    );
    return 1;
  }
  const missing = findMissing(declared, readRecords(fs.readFileSync(recordsPath, 'utf8')));
  const report = formatReport(declared, missing);
  if (missing.length > 0) console.error(report);
  else console.log(report);
  return missing.length > 0 ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exit(run());
}
