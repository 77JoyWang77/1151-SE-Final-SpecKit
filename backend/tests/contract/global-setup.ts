import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 每次測試開始前清空契約覆蓋紀錄（T015）。
export default function setup(): void {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dir = path.resolve(here, '..', '..', '.contract-coverage');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}
