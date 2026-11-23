import {
  GuidedNotesError,
  type CellWrite,
  type GuidedNotesGateway,
  type SheetData,
} from './gateway.js';

/** 把 A1 表示法（例：C19、AA3）轉成 0 起算的 { row, col }。 */
export function parseA1(cell: string): { row: number; col: number } {
  const m = /^([A-Za-z]+)([1-9][0-9]*)$/.exec(cell);
  if (!m) throw new Error(`invalid A1 cell: ${cell}`);
  let col = 0;
  for (const ch of m[1]!.toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[2]) - 1, col: col - 1 };
}

function clone<T>(x: T): T {
  return structuredClone(x);
}

/** 記憶體內的假實作：載入表格快照、記錄寫入，供 US1–US6 離線測試。不含任何憑證。 */
export class FakeGuidedNotesGateway implements GuidedNotesGateway {
  private readonly docs = new Map<string, SheetData[]>();
  private readonly denied = new Set<string>();
  private failWrites = 0;

  /** 每一次成功的 writeCells 呼叫都會被記錄。 */
  readonly writes: Array<{ url: string; writes: CellWrite[] }> = [];

  load(url: string, sheets: SheetData[]): void {
    this.docs.set(url, clone(sheets));
  }

  denyAccess(url: string): void {
    this.denied.add(url);
  }

  /** 讓接下來的 n 次寫入失敗（預設 1 次），之後恢復正常。 */
  failNextWrite(times = 1): void {
    this.failWrites = times;
  }

  private doc(url: string): SheetData[] {
    const d = this.docs.get(url);
    if (!d) throw new GuidedNotesError('INVALID_URL', '無效的 Guided Notes 連結。');
    if (this.denied.has(url))
      throw new GuidedNotesError('NO_ACCESS', '系統沒有存取這份 Guided Notes 的權限。');
    return d;
  }

  async read(url: string): Promise<SheetData[]> {
    return clone(this.doc(url));
  }

  async writeCells(url: string, writes: CellWrite[]): Promise<void> {
    const sheets = this.doc(url);
    if (this.failWrites > 0) {
      this.failWrites--;
      throw new GuidedNotesError('WRITE_FAILED', '寫入 Guided Notes 失敗，請稍後重試。');
    }
    // 第一階段：在修改任何資料前，先解析並驗證整批（工作表是否存在、A1 地址是否有效），
    // 確保任何一筆無效都整批失敗，不留下部分寫入。
    const planned = writes.map((w) => {
      const sheet = sheets.find((s) => s.gid === w.gid);
      if (!sheet) throw new GuidedNotesError('WRITE_FAILED', `找不到工作表 ${w.gid}。`);
      let pos: { row: number; col: number };
      try {
        pos = parseA1(w.cell);
      } catch {
        throw new GuidedNotesError('WRITE_FAILED', `無效的儲存格地址：${w.cell}。`);
      }
      return { sheet, ...pos, value: w.value };
    });
    // 第二階段：全部驗證通過後才套用。
    for (const { sheet, row, col, value } of planned) {
      while (sheet.values.length <= row) sheet.values.push([]);
      const r = sheet.values[row]!;
      while (r.length <= col) r.push('');
      r[col] = value; // 純文字，不當公式求值
    }
    this.writes.push({ url, writes: clone(writes) });
  }
}
