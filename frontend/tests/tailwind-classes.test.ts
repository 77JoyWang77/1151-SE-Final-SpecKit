import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// 回歸：Tailwind 會把方括號任意值裡的底線轉成空白，data-[phase=IN_PROGRESS] 因此比對不到
// （階段標示曾因此沒有顏色）。含底線的屬性值改用 app.css 的一般選擇器（例如 .phase-badge）。

const SRC = join(process.cwd(), 'src');
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

describe('Tailwind 任意值', () => {
  it('data-[…=值] 的值不含未跳脫的底線', () => {
    for (const path of tsxFiles(SRC)) {
      const text = readFileSync(path, 'utf8');
      const bad = [...text.matchAll(/data-\[[\w-]+=([^\]]*)\]/g)]
        .map((m) => m[0])
        .filter((cls) => /(?<!\\)_/.test(cls));
      expect(bad, path).toEqual([]);
    }
  });

  it('app.css 為三種階段都定義了階段標示的顏色', () => {
    const css = readFileSync(join(SRC, 'styles', 'app.css'), 'utf8');
    for (const phase of ['NOT_STARTED', 'IN_PROGRESS', 'ENDED']) {
      const found = [`'${phase}'`, `"${phase}"`].some((v) =>
        css.includes(`.phase-badge[data-phase=${v}]`),
      );
      expect(found, phase).toBe(true);
    }
  });
});
