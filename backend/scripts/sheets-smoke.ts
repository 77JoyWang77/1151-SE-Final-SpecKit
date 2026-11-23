// 真實 Google Sheets 冒煙測試（T039；issue #9；SC-001、SC-005、FR-001、FR-002、FR-006）。
//
// 本機手動執行，不進自動化測試：npm --prefix backend run smoke
// 首次準備 50 題試算表：npm --prefix backend run smoke -- --prepare-fifty
// T070：每份試算表另走完整匯出流程（POST /export），50 題須在 15 秒內（SC-008），結束後還原。
// 需要：.env 的 GOOGLE_APPLICATION_CREDENTIALS（service account 金鑰檔，不 commit），
//       以及 SMOKE_SINGLE_URL／SMOKE_GROUP_URL／SMOKE_FIFTY_URL（範本副本連結，只放 .env，不 commit）。
//
// 每份試算表：
//   1. 走完整匯入流程（buildApp + 真實 gateway → POST /import），量測耗時；50 題須在 10 秒內（SC-001）。
//   2. 對每題的每個填空寫入測試答案（含 `=1+1` 等公式開頭字元），以 RAW 寫入後讀回顯示值，
//      確認是純文字而非公式結果（FR-006），且第 i 個答案落在第 i 個填空（題組，SC-005）。
//   3. 確認填空以外的儲存格與合併範圍完全沒有變動；重複寫入同樣內容結果相同（FR-007）。
//   4. 最後一律把填空還原為原本的內容（finally）。
// 輸出不含金鑰、token 或試算表連結。

import { Writable } from 'node:stream';
import type { sheets_v4 } from 'googleapis';
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/server.js';
import type { SheetData } from '../src/guided-notes/gateway.js';
import { parseA1 } from '../src/guided-notes/fake-gateway.js';
import {
  createSheetsClient,
  GoogleSheetsGateway,
  loadServiceAccount,
  spreadsheetIdFromUrl,
} from '../src/guided-notes/google-sheets-gateway.js';
import { parseGuidedNotes } from '../src/guided-notes/select-sheet.js';
import { toA1 } from '../src/guided-notes/parser.js';

const IMPORT_LIMIT_MS = 10_000;
const FIFTY = 50;
const EXPORT_LIMIT_MS = 15_000;
/** 依序用於每個填空的測試答案；前幾個以公式字元開頭，必須以純文字保存。 */
const PROBES = ['=1+1', '+886', '-5', '@user', '=SUM(A1:A2)', '一般答案'];

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const results: Check[] = [];
function check(name: string, ok: boolean, detail = ''): void {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? '✅' : '❌'} ${name}${detail ? `：${detail}` : ''}`);
}

const sheetRef = (title: string, cell: string) => `'${title.replace(/'/g, "''")}'!${cell}`;
const cellAt = (sheet: SheetData, a1: string) => {
  const { row, col } = parseA1(a1);
  return sheet.values[row]?.[col] ?? '';
};

/** 完整匯入流程：建立活動（記憶體資料庫）並呼叫 POST /import，量測耗時。 */
async function timedImport(sheetUrl: string) {
  // 伺服器請求日誌對冒煙測試沒有用處，丟棄以保持輸出精簡。
  const quiet = new Writable({ write: (_chunk, _enc, done) => done() });
  const app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { logStream: quiet });
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      payload: { teacherPassword: 'smoke-test-pass', groupCount: 3 },
    });
    const { code, teacherToken } = created.json() as { code: string; teacherToken: string };
    const started = performance.now();
    const res = await app.inject({
      method: 'POST',
      url: `/api/sessions/${code}/import`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { sheetUrl },
    });
    const ms = Math.round(performance.now() - started);
    return { status: res.statusCode, body: res.json() as Record<string, unknown>, ms };
  } finally {
    await app.close();
  }
}

async function writeRaw(
  api: sheets_v4.Sheets,
  spreadsheetId: string,
  data: Array<{ range: string; value: string }>,
): Promise<void> {
  await api.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: 'RAW',
      data: data.map((d) => ({ range: d.range, values: [[d.value]] })),
    },
  });
}

/** 讀取各儲存格的原始輸入值（userEnteredValue）；空白儲存格為 undefined。順序與 cells 相同。 */
async function readUserEntered(
  api: sheets_v4.Sheets,
  spreadsheetId: string,
  title: string,
  cells: string[],
): Promise<Array<sheets_v4.Schema$ExtendedValue | undefined>> {
  const res = await api.spreadsheets.get({
    spreadsheetId,
    ranges: cells.map((c) => sheetRef(title, c)),
    includeGridData: true,
    fields: 'sheets(data(rowData(values(userEnteredValue))))',
  });
  const data = res.data.sheets?.[0]?.data ?? [];
  return cells.map((_, i) => data[i]?.rowData?.[0]?.values?.[0]?.userEnteredValue ?? undefined);
}

/** 以 updateCells 寫回原始輸入值（保留型別）；原本空白者清除為空白。 */
async function restoreUserEntered(
  api: sheets_v4.Sheets,
  spreadsheetId: string,
  sheetId: number,
  cells: Array<{ cell: string; value: sheets_v4.Schema$ExtendedValue | undefined }>,
): Promise<void> {
  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: cells.map(({ cell, value }) => {
        const { row, col } = parseA1(cell);
        return {
          updateCells: {
            range: {
              sheetId,
              startRowIndex: row,
              endRowIndex: row + 1,
              startColumnIndex: col,
              endColumnIndex: col + 1,
            },
            rows: [{ values: [value ? { userEnteredValue: value } : {}] }],
            fields: 'userEnteredValue',
          },
        };
      }),
    },
  });
}

async function smoke(
  label: string,
  sheetUrl: string,
  opts: { writeTest: boolean; expectNumbers?: number[] },
) {
  console.log(`\n▶ ${label}`);
  const credentials = loadConfig().googleCredentialsPath;
  const gateway = new GoogleSheetsGateway(credentials);
  const spreadsheetId = spreadsheetIdFromUrl(sheetUrl);
  if (!spreadsheetId) {
    check(`${label}：連結格式`, false, '不是 Google 試算表連結');
    return;
  }

  // 1. 完整匯入流程與耗時
  const imported = await timedImport(sheetUrl);
  const questions = (imported.body.questions ?? []) as Array<{
    number: number;
    blankCount: number;
  }>;
  check(
    `${label}：匯入`,
    imported.status === 200,
    imported.status === 200
      ? `${questions.length} 題（${questions.map((q) => `${q.number}:${q.blankCount}格`).join(' ')}）`
      : `${imported.status} ${String(imported.body.error)} ${String(imported.body.message)}`,
  );
  check(
    `${label}：匯入耗時 ≤ ${IMPORT_LIMIT_MS / 1000} 秒`,
    imported.ms <= IMPORT_LIMIT_MS,
    `${imported.ms} ms`,
  );
  if (opts.expectNumbers) {
    // 題號必須與預期完全一致（例如 50 題目標必須剛好是 1–50），否則視為不通過。
    const got = questions.map((q) => q.number);
    check(
      `${label}：題號為預期的 ${opts.expectNumbers.length} 題`,
      JSON.stringify(got) === JSON.stringify(opts.expectNumbers),
      `實際 ${got.length} 題`,
    );
  }
  if (imported.status !== 200 || !opts.writeTest) return;

  // 2. 寫入測試：每題每個填空寫入不同的測試答案
  const before = await gateway.read(sheetUrl);
  const parsed = parseGuidedNotes(before);
  if (!parsed.ok) {
    check(`${label}：解析`, false, parsed.error);
    return;
  }
  const sheet = before.find((s) => s.gid === parsed.gid)!;
  const anchors = parsed.questions.flatMap((q) =>
    q.blanks.map((cell, i) => ({ question: q.number, index: i + 1, cell })),
  );
  const planned = anchors.map((a, k) => ({
    ...a,
    // 依序輪流使用測試答案；相鄰填空（同一題組）的答案必不相同，可驗證第 i 個答案落在第 i 個填空。
    probe: PROBES[k % PROBES.length]!,
  }));

  const api = await createSheetsClient(loadServiceAccount(credentials!));
  // 寫入前保存各作答格的原始輸入值（userEnteredValue：保留公式、數字、文字等型別），
  // 還原時原封不動寫回；只還原顯示文字會把公式或數字永久變成文字。
  const originals = await readUserEntered(
    api,
    spreadsheetId,
    sheet.title,
    planned.map((p) => p.cell),
  );
  try {
    const writes = planned.map((p) => ({ range: sheetRef(sheet.title, p.cell), value: p.probe }));
    await writeRaw(api, spreadsheetId, writes);
    const after = await gateway.read(sheetUrl);
    const afterSheet = after.find((s) => s.gid === parsed.gid)!;

    const mismatched = planned.filter((p) => cellAt(afterSheet, p.cell) !== p.probe);
    check(
      `${label}：每個填空寫入並讀回原字串（第 i 個答案在第 i 個填空）`,
      mismatched.length === 0,
      mismatched.length === 0
        ? `${planned.length} 格`
        : mismatched
            .map((p) => `${p.cell}=${JSON.stringify(cellAt(afterSheet, p.cell))}`)
            .join(', '),
    );
    check(
      `${label}：\`=1+1\` 以純文字保存（顯示值不是 2）`,
      cellAt(afterSheet, planned[0]!.cell) === '=1+1',
      `${planned[0]!.cell} 顯示 ${JSON.stringify(cellAt(afterSheet, planned[0]!.cell))}`,
    );

    // 3. 填空以外沒有變動、合併範圍不變
    const written = new Set(planned.map((p) => p.cell));
    const rows = Math.max(sheet.values.length, afterSheet.values.length);
    const changed: string[] = [];
    for (let r = 0; r < rows; r++) {
      const cols = Math.max(sheet.values[r]?.length ?? 0, afterSheet.values[r]?.length ?? 0);
      for (let c = 0; c < cols; c++) {
        const a1 = toA1(r, c);
        if (written.has(a1)) continue;
        if ((sheet.values[r]?.[c] ?? '') !== (afterSheet.values[r]?.[c] ?? '')) changed.push(a1);
      }
    }
    check(`${label}：填空以外的儲存格沒有變動`, changed.length === 0, changed.join(', '));
    check(
      `${label}：合併範圍沒有變動`,
      JSON.stringify(sheet.merges) === JSON.stringify(afterSheet.merges),
      `${afterSheet.merges.length} 個`,
    );
    check(
      `${label}：其他工作表沒有變動`,
      JSON.stringify(before.filter((s) => s.gid !== parsed.gid)) ===
        JSON.stringify(after.filter((s) => s.gid !== parsed.gid)),
    );

    // 重複寫入相同內容，結果相同（冪等）
    await writeRaw(api, spreadsheetId, writes);
    const again = await gateway.read(sheetUrl);
    check(
      `${label}：重複寫入結果相同`,
      JSON.stringify(again.find((s) => s.gid === parsed.gid)!.values) ===
        JSON.stringify(afterSheet.values),
    );
  } finally {
    // 4. 以原始輸入值（含型別）還原填空，並驗證原始輸入值與顯示值都與寫入前相同
    await restoreUserEntered(
      api,
      spreadsheetId,
      parsed.gid,
      planned.map((p, i) => ({ cell: p.cell, value: originals[i] })),
    );
    const restoredRaw = await readUserEntered(
      api,
      spreadsheetId,
      sheet.title,
      planned.map((p) => p.cell),
    );
    check(
      `${label}：已還原原始輸入值（含公式、數字等型別）`,
      JSON.stringify(restoredRaw) === JSON.stringify(originals),
    );
    const restored = await gateway.read(sheetUrl);
    check(
      `${label}：已還原顯示內容`,
      JSON.stringify(restored.find((s) => s.gid === parsed.gid)!.values) ===
        JSON.stringify(sheet.values),
    );
  }
}

/**
 * T070：以真實 gateway 走完整匯出流程（匯入 → 開始 → 提交 → 結束 → POST /export），SC-005、SC-008、FR-005～FR-007。
 * 第 2 組在第 1 題搶先作答、第 1 組作答所有題目，因此第 1 題勝者為第 2 組，其餘為第 1 組；
 * 公式開頭的測試答案放在第 1 題以外，確保它們確實被匯出。結束後一律以原始輸入值（含型別）還原。
 */
async function exportSmoke(label: string, sheetUrl: string): Promise<void> {
  console.log(`\n▶ ${label}：匯出`);
  const credentials = loadConfig().googleCredentialsPath!;
  const gateway = new GoogleSheetsGateway(credentials);
  const spreadsheetId = spreadsheetIdFromUrl(sheetUrl);
  if (!spreadsheetId) {
    check(`${label}：連結格式`, false, '不是 Google 試算表連結');
    return;
  }
  const before = await gateway.read(sheetUrl);
  const parsed = parseGuidedNotes(before);
  if (!parsed.ok) {
    check(`${label}：解析`, false, parsed.error);
    return;
  }
  const sheet = before.find((s) => s.gid === parsed.gid)!;
  const anchors = parsed.questions.flatMap((q) => q.blanks);
  const api = await createSheetsClient(loadServiceAccount(credentials));
  const originals = await readUserEntered(api, spreadsheetId, sheet.title, anchors);

  const [first, ...rest] = parsed.questions;
  const fast = first!.blanks.map((_, i) => `第2組搶先${i + 1}`);
  const slow = first!.blanks.map((_, i) => `第1組較慢${i + 1}`);
  let k = 0;
  const answersOf = new Map(
    rest.map((q) => [q.number, q.blanks.map(() => PROBES[k++ % PROBES.length]!)]),
  );
  const expected = new Map<string, string>();
  first!.blanks.forEach((cell, i) => expected.set(cell, fast[i]!));
  for (const q of rest)
    q.blanks.forEach((cell, i) => expected.set(cell, answersOf.get(q.number)![i]!));

  const quiet = new Writable({ write: (_chunk, _enc, done) => done() });
  const app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { logStream: quiet });
  try {
    const call = async (method: 'GET' | 'POST', url: string, token?: string, payload?: object) => {
      const res = await app.inject({
        method,
        url,
        headers: token ? { authorization: `Bearer ${token}` } : {},
        ...(payload ? { payload } : {}),
      });
      return { status: res.statusCode, body: res.json() as Record<string, unknown> };
    };
    const created = await call('POST', '/api/sessions', undefined, {
      teacherPassword: 'smoke-test-pass',
      groupCount: 2,
    });
    const { code, teacherToken } = created.body as { code: string; teacherToken: string };
    const base = `/api/sessions/${code}`;
    await call('POST', `${base}/import`, teacherToken, { sheetUrl });
    const token: Record<number, string> = {};
    for (const g of [1, 2]) {
      token[g] = (await call('POST', `${base}/join`, undefined, { groupNumber: g })).body
        .studentToken as string;
    }
    await call('POST', `${base}/start`, teacherToken);
    await call('POST', `${base}/submissions`, token[2], { question: first!.number, answers: fast });
    await call('POST', `${base}/submissions`, token[1], { question: first!.number, answers: slow });
    for (const q of rest) {
      await call('POST', `${base}/submissions`, token[1], {
        question: q.number,
        answers: answersOf.get(q.number),
      });
    }
    await call('POST', `${base}/end`, teacherToken);

    const started = performance.now();
    const exported = await call('POST', `${base}/export`, teacherToken);
    const ms = Math.round(performance.now() - started);
    const written = (exported.body.written ?? []) as unknown[];
    check(
      `${label}：匯出`,
      exported.status === 200 && written.length === parsed.questions.length,
      exported.status === 200
        ? `寫入 ${written.length} 題`
        : `${exported.status} ${String(exported.body.error)} ${String(exported.body.message)}`,
    );
    check(`${label}：匯出耗時 ≤ ${EXPORT_LIMIT_MS / 1000} 秒`, ms <= EXPORT_LIMIT_MS, `${ms} ms`);

    const after = await gateway.read(sheetUrl);
    const afterSheet = after.find((s) => s.gid === parsed.gid)!;
    const wrong = [...expected].filter(([cell, value]) => cellAt(afterSheet, cell) !== value);
    check(
      `${label}：每個填空寫入勝者答案（第 1 題為搶先的第 2 組；第 i 個答案在第 i 個填空）`,
      wrong.length === 0,
      wrong.length === 0
        ? `${expected.size} 格`
        : wrong.map(([cell]) => `${cell}=${JSON.stringify(cellAt(afterSheet, cell))}`).join(', '),
    );
    const raw = await readUserEntered(api, spreadsheetId, sheet.title, anchors);
    check(
      `${label}：答案以純文字寫入（沒有任何儲存格變成公式）`,
      raw.every((v) => v?.formulaValue === undefined && typeof v?.stringValue === 'string'),
    );

    const written1 = new Set(anchors);
    const changed: string[] = [];
    const rows = Math.max(sheet.values.length, afterSheet.values.length);
    for (let r = 0; r < rows; r++) {
      const cols = Math.max(sheet.values[r]?.length ?? 0, afterSheet.values[r]?.length ?? 0);
      for (let c = 0; c < cols; c++) {
        if (written1.has(toA1(r, c))) continue;
        if ((sheet.values[r]?.[c] ?? '') !== (afterSheet.values[r]?.[c] ?? ''))
          changed.push(toA1(r, c));
      }
    }
    check(`${label}：填空以外的儲存格沒有變動`, changed.length === 0, changed.join(', '));
    check(
      `${label}：合併範圍與其他工作表沒有變動`,
      JSON.stringify(sheet.merges) === JSON.stringify(afterSheet.merges) &&
        JSON.stringify(before.filter((s) => s.gid !== parsed.gid)) ===
          JSON.stringify(after.filter((s) => s.gid !== parsed.gid)),
    );

    const again = await call('POST', `${base}/export`, teacherToken);
    const afterAgain = (await gateway.read(sheetUrl)).find((s) => s.gid === parsed.gid)!;
    check(
      `${label}：重複匯出結果相同（冪等）`,
      JSON.stringify(again.body) === JSON.stringify(exported.body) &&
        JSON.stringify(afterAgain.values) === JSON.stringify(afterSheet.values),
    );
  } finally {
    await app.close();
    await restoreUserEntered(
      api,
      spreadsheetId,
      parsed.gid,
      anchors.map((cell, i) => ({ cell, value: originals[i] })),
    );
    const restoredRaw = await readUserEntered(api, spreadsheetId, sheet.title, anchors);
    const restored = (await gateway.read(sheetUrl)).find((s) => s.gid === parsed.gid)!;
    check(
      `${label}：匯出測試後已還原（原始輸入值與顯示內容）`,
      JSON.stringify(restoredRaw) === JSON.stringify(originals) &&
        JSON.stringify(restored.values) === JSON.stringify(sheet.values),
    );
  }
}

/**
 * 準備 50 題試算表（只在帶 --prepare-fifty 時執行，且只作用於 SMOKE_FIFTY_URL 那份單題範本副本）。
 * 把第 1 題那一組列（題目列＋其下分隔列）以 copyPaste 往下複製，合併範圍與格式一併帶過去，
 * 再把題號改為 n、題目改為示例文字。已有 50 題以上時不做任何事，重複執行不會越長越多。
 * 版面位置一律由解析結果與表頭文字動態判斷，不寫死列或欄。
 */
async function prepareFifty(sheetUrl: string): Promise<void> {
  console.log('\n▶ 準備 50 題試算表');
  const credentials = loadConfig().googleCredentialsPath!;
  const spreadsheetId = spreadsheetIdFromUrl(sheetUrl);
  if (!spreadsheetId) throw new Error('SMOKE_FIFTY_URL 不是 Google 試算表連結');
  const sheets = await new GoogleSheetsGateway(credentials).read(sheetUrl);
  const parsed = parseGuidedNotes(sheets);
  if (!parsed.ok) throw new Error(`無法解析：${parsed.error}`);
  const n = parsed.questions.length;
  if (n >= FIFTY) {
    console.log(`  已有 ${n} 題，略過`);
    return;
  }
  if (n < 2 || parsed.questions.some((q) => q.blankCount !== 1)) {
    throw new Error('請使用單題範本的副本（至少 2 題、每題 1 格）');
  }
  const sheet = sheets.find((s) => s.gid === parsed.gid)!;
  const startRow = (q: { blanks: string[] }) => parseA1(q.blanks[0]!).row;
  const first = parsed.questions[0]!;
  const height = startRow(parsed.questions[1]!) - startRow(first);
  const lastStart = startRow(parsed.questions[n - 1]!);
  const header = sheet.values.findIndex((r) => r.some((v) => v.includes('題號')));
  const numberCol = sheet.values[header]!.findIndex((v) => v.includes('題號'));
  const textCol = sheet.values[header]!.findIndex((v) => v.includes('題目'));
  const width = Math.max(...sheet.values.map((r) => r.length));

  const api = await createSheetsClient(loadServiceAccount(credentials));
  const meta = await api.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(sheetId,gridProperties(rowCount)))',
  });
  const rowCount =
    meta.data.sheets?.find((s) => s.properties?.sheetId === parsed.gid)?.properties?.gridProperties
      ?.rowCount ?? 0;
  const needed = lastStart + height * (FIFTY - n + 1);
  const requests: sheets_v4.Schema$Request[] = [];
  if (rowCount < needed) {
    requests.push({
      appendDimension: { sheetId: parsed.gid, dimension: 'ROWS', length: needed - rowCount },
    });
  }
  const numbers = Array.from({ length: FIFTY - n }, (_, i) => n + 1 + i);
  for (const [i] of numbers.entries()) {
    const dest = lastStart + height * (i + 1);
    requests.push({
      copyPaste: {
        source: {
          sheetId: parsed.gid,
          startRowIndex: startRow(first),
          endRowIndex: startRow(first) + height,
          startColumnIndex: 0,
          endColumnIndex: width,
        },
        destination: {
          sheetId: parsed.gid,
          startRowIndex: dest,
          endRowIndex: dest + height,
          startColumnIndex: 0,
          endColumnIndex: width,
        },
        pasteType: 'PASTE_NORMAL',
      },
    });
  }
  await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  await writeRaw(
    api,
    spreadsheetId,
    numbers.flatMap((num, i) => {
      const row = lastStart + height * (i + 1);
      const cells = [{ range: sheetRef(sheet.title, toA1(row, numberCol)), value: String(num) }];
      if (textCol >= 0) {
        cells.push({
          range: sheetRef(sheet.title, toA1(row, textCol)),
          value: `示例題目 ${num}：請以簡答方式作答。`,
        });
      }
      return cells;
    }),
  );
  const after = parseGuidedNotes(await new GoogleSheetsGateway(credentials).read(sheetUrl));
  check(
    '準備 50 題：擴充後解析為 50 題、題號 1–50',
    after.ok &&
      after.questions.length === FIFTY &&
      after.questions.every((q, i) => q.number === i + 1 && q.blankCount === 1),
    after.ok ? `${after.questions.length} 題` : after.error,
  );
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.googleCredentialsPath) {
    console.error('請先在 .env 設定 GOOGLE_APPLICATION_CREDENTIALS。');
    process.exit(1);
  }
  if (process.argv.includes('--prepare-fifty')) {
    const url = process.env.SMOKE_FIFTY_URL;
    if (!url) {
      console.error('請先在 .env 設定 SMOKE_FIFTY_URL。');
      process.exit(1);
    }
    await prepareFifty(url);
  }

  const fifty = Array.from({ length: FIFTY }, (_, i) => i + 1);
  const targets: Array<
    [string, string | undefined, { writeTest: boolean; expectNumbers?: number[] }]
  > = [
    ['單題範本', process.env.SMOKE_SINGLE_URL, { writeTest: true }],
    ['題組範本', process.env.SMOKE_GROUP_URL, { writeTest: true }],
    ['50 題', process.env.SMOKE_FIFTY_URL, { writeTest: false, expectNumbers: fifty }],
  ];
  for (const [label, url, opts] of targets) {
    if (!url) {
      console.log(`\n▶ ${label}：未設定連結，略過`);
      continue;
    }
    try {
      await smoke(label, url, opts);
      await exportSmoke(label, url);
    } catch (err) {
      check(
        `${label}：執行`,
        false,
        err instanceof Error ? `${err.name}: ${err.message}` : '未知錯誤',
      );
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n結果：${results.length - failed.length}/${results.length} 項通過`);
  process.exit(failed.length === 0 ? 0 : 1);
}

await main();
