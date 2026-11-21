import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../../src/config.js';

// 不論從哪個工作目錄啟動，都必須讀到 repo 根目錄的 .env 並提供 frontend/dist（T004、T006）。
const envFile = path.join(REPO_ROOT, '.env');
const distDir = path.join(REPO_ROOT, 'frontend', 'dist');
const indexFile = path.join(distDir, 'index.html');
const MARKER = 'startup-cwd-test-marker';
const tsxCli = path.join(REPO_ROOT, 'backend', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const serverTs = path.join(REPO_ROOT, 'backend', 'src', 'server.ts');

let savedEnv: Buffer | null = null;
let createdDist = false;
let createdIndex = false;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

function killTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  } else {
    child.kill('SIGKILL');
  }
}

async function waitFor(url: string, timeoutMs: number): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      return await fetch(url);
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`伺服器未在 ${timeoutMs}ms 內啟動：${String(last)}`);
}

beforeAll(() => {
  if (fs.existsSync(envFile)) savedEnv = fs.readFileSync(envFile);
  if (!fs.existsSync(distDir)) {
    fs.mkdirSync(distDir, { recursive: true });
    createdDist = true;
  }
  if (!fs.existsSync(indexFile)) {
    fs.writeFileSync(indexFile, `<!doctype html><p>${MARKER}</p>`);
    createdIndex = true;
  }
});

afterAll(() => {
  if (savedEnv) fs.writeFileSync(envFile, savedEnv);
  else fs.rmSync(envFile, { force: true });
  if (createdIndex) fs.rmSync(indexFile, { force: true });
  if (createdDist) fs.rmSync(distDir, { recursive: true, force: true });
});

const cases: { name: string; cwd: () => string; npm?: boolean }[] = [
  { name: 'repo 根目錄', cwd: () => REPO_ROOT },
  { name: 'backend/', cwd: () => path.join(REPO_ROOT, 'backend') },
  { name: '系統暫存目錄', cwd: () => os.tmpdir() },
  { name: 'npm --prefix backend（cwd 為 repo 根目錄）', cwd: () => REPO_ROOT, npm: true },
];

describe('啟動位置驗證', () => {
  for (const c of cases) {
    it(`從 ${c.name} 啟動，讀到根目錄 .env 並提供 frontend/dist`, async () => {
      const port = await freePort();
      // 只用 .env 傳遞設定，驗證 .env 是以模組位置而非 cwd 找到的。
      fs.writeFileSync(envFile, `PORT=${port}\n`);
      const env = { ...process.env };
      delete env.PORT;

      const child = c.npm
        ? spawn('npm --prefix backend start', { cwd: c.cwd(), env, shell: true, stdio: 'ignore' })
        : spawn(process.execPath, [tsxCli, serverTs], { cwd: c.cwd(), env, stdio: 'ignore' });
      try {
        const health = await waitFor(`http://127.0.0.1:${port}/api/health`, 30_000);
        expect(health.status).toBe(200);
        const home = await fetch(`http://127.0.0.1:${port}/`);
        expect(home.status).toBe(200);
        expect(await home.text()).toContain(createdIndex ? MARKER : '<');
      } finally {
        killTree(child);
      }
    }, 45_000);
  }
});
