import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// 以模組位置解析 repo 根目錄，不依賴目前工作目錄（npm --prefix 的 cwd 是 backend/）。
const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..');

export interface Config {
  port: number;
  dbPath: string;
  googleCredentialsPath: string | undefined;
  frontendDist: string;
}

function resolveFromRoot(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(REPO_ROOT, p);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  dotenv.config({ path: path.join(REPO_ROOT, '.env'), processEnv: env, quiet: true });
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT 無效：${env.PORT}`);
  }
  return {
    port,
    dbPath: resolveFromRoot(env.DB_PATH ?? 'data/buzz-in.sqlite'),
    googleCredentialsPath: env.GOOGLE_APPLICATION_CREDENTIALS
      ? resolveFromRoot(env.GOOGLE_APPLICATION_CREDENTIALS)
      : undefined,
    frontendDist: path.join(REPO_ROOT, 'frontend', 'dist'),
  };
}
