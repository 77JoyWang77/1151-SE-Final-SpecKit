import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SheetData } from '../../src/guided-notes/gateway.js';

/** 讀取 tests/fixtures/ 下的範本快照，回傳全部工作表（供 FakeGuidedNotesGateway.load 使用）。 */
export function loadFixture(name: string): SheetData[] {
  const url = new URL(`../fixtures/${name}`, import.meta.url);
  const data = JSON.parse(fs.readFileSync(fileURLToPath(url), 'utf8')) as { sheets: SheetData[] };
  return data.sheets;
}
