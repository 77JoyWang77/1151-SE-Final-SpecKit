import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parse } from 'yaml';
import type { FastifyInstance, InjectOptions } from 'fastify';

// 契約測試工具（T015）：載入 contracts/openapi.yaml，以 inject() 發請求並驗證回應符合契約 schema。
// 每一次「路徑＋方法＋狀態碼」的驗證結果以 append 方式寫成一行 JSON 到 records.jsonl，
// 供 T071 的契約覆蓋檢查彙整（Vitest 各測試檔在隔離 worker 平行執行，記憶體狀態無法跨檔共用）。

const here = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(here, '..', '..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');
export const OPENAPI_PATH = path.join(
  REPO_ROOT,
  'specs',
  '001-classroom-buzz-in',
  'contracts',
  'openapi.yaml',
);
export const COVERAGE_DIR = path.join(BACKEND_ROOT, '.contract-coverage');
export const COVERAGE_FILE = path.join(COVERAGE_DIR, 'records.jsonl');

type Json = Record<string, unknown>;

interface Doc extends Json {
  paths: Record<string, Record<string, { responses: Record<string, Json> }>>;
}

let cached: { doc: Doc; ajv: Ajv2020 } | undefined;

function load(): { doc: Doc; ajv: Ajv2020 } {
  if (cached) return cached;
  const doc = parse(fs.readFileSync(OPENAPI_PATH, 'utf8')) as Doc;
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  ajv.addSchema({ $id: 'openapi', ...doc } as object);
  cached = { doc, ajv };
  return cached;
}

function escapePointer(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

function resolvePointer(doc: Json, pointer: string): unknown {
  return pointer
    .replace(/^#\//, '')
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce<unknown>((acc, key) => (acc as Json | undefined)?.[key], doc);
}

/** 把路徑樣板（/api/sessions/{code}/join）以實際請求路徑比對還原；回傳符合的樣板。 */
export function matchPathTemplate(actualPath: string): string | undefined {
  const { doc } = load();
  const clean = actualPath.split('?')[0]!;
  return Object.keys(doc.paths).find((tpl) => {
    const re = new RegExp('^' + tpl.replace(/\{[^}]+\}/g, '[^/]+') + '$');
    return re.test(clean);
  });
}

export interface ContractResult {
  statusCode: number;
  body: unknown;
  headers: Record<string, unknown>;
  raw: string;
}

function appendRecord(rec: { method: string; path: string; status: number }, file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(rec) + '\n');
}

/**
 * 驗證回應符合契約：狀態碼須在該路徑＋方法中宣告；若宣告有 JSON schema，body 須通過驗證。
 * 通過後才記錄覆蓋；不符合時拋出含錯誤明細的 Error。
 */
export function assertMatchesContract(
  method: string,
  pathTemplate: string,
  status: number,
  body: unknown,
  {
    record = true,
    coverageFile = COVERAGE_FILE,
  }: {
    record?: boolean;
    /** 覆蓋紀錄檔位置；預設為正式紀錄檔，只有工具本身的單元測試會改用暫存檔。 */
    coverageFile?: string;
  } = {},
): void {
  const { doc, ajv } = load();
  const m = method.toLowerCase();
  const op = doc.paths[pathTemplate]?.[m];
  if (!op) throw new Error(`契約中沒有 ${method.toUpperCase()} ${pathTemplate}`);
  const declared = op.responses[String(status)];
  if (!declared) {
    throw new Error(
      `契約未宣告 ${method.toUpperCase()} ${pathTemplate} 的狀態碼 ${status}（已宣告：${Object.keys(op.responses).join(', ')}）`,
    );
  }

  let responsePointer = `#/paths/${escapePointer(pathTemplate)}/${m}/responses/${status}`;
  let resolved = declared as Json;
  if (typeof resolved.$ref === 'string') {
    responsePointer = resolved.$ref;
    resolved = resolvePointer(doc, resolved.$ref) as Json;
  }
  const content = resolved.content as Record<string, { schema?: unknown }> | undefined;
  const jsonSchema = content?.['application/json']?.schema;
  if (jsonSchema) {
    const validate = ajv.compile({
      $ref: `openapi${responsePointer}/content/${escapePointer('application/json')}/schema`,
    });
    if (!validate(body)) {
      throw new Error(
        `回應不符合契約 ${method.toUpperCase()} ${pathTemplate} ${status}：${ajv.errorsText(validate.errors)}\nbody=${JSON.stringify(body)}`,
      );
    }
  }
  if (record) appendRecord({ method: m.toUpperCase(), path: pathTemplate, status }, coverageFile);
}

/** 以 inject() 發請求，並驗證回應符合契約（含紀錄覆蓋）。 */
export async function injectAndValidate(
  app: FastifyInstance,
  opts: InjectOptions & { method: string; url: string },
): Promise<ContractResult> {
  const res = await app.inject(opts);
  const template = matchPathTemplate(opts.url);
  if (!template) throw new Error(`契約中沒有符合 ${opts.url} 的路徑`);
  let body: unknown = undefined;
  const type = String(res.headers['content-type'] ?? '');
  if (type.includes('application/json')) body = res.json();
  assertMatchesContract(String(opts.method), template, res.statusCode, body);
  return { statusCode: res.statusCode, body, headers: res.headers, raw: res.body };
}
