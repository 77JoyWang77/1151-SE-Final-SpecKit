import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { loadConfig, type Config } from './config.js';
import { openDb } from './store/db.js';
import { Repositories } from './store/repositories.js';
import { registerSessionRoutes } from './api/sessions.routes.js';

export async function buildApp(config: Config = loadConfig()): Promise<FastifyInstance> {
  // 日誌不記錄查詢字串與標頭（避免 SSE 票券、token 進入日誌）。
  const app = Fastify({
    logger: {
      level: process.env.VITEST ? 'silent' : 'info',
      serializers: {
        req: (req) => ({ method: req.method, url: req.url.split('?')[0] }),
      },
    },
  });

  // 資料庫與資料存取層；關閉應用程式時一併關閉資料庫。
  const db = openDb(config.dbPath);
  app.decorate('db', db);
  app.decorate('repos', new Repositories(db));
  app.addHook('onClose', async () => {
    db.close();
  });

  // 錯誤一律回 { error, message }：本文不是合法 JSON 等請求錯誤視為驗證失敗（422），
  // 其餘伺服器錯誤只回通用訊息，不洩漏內部細節或請求內容。
  app.setErrorHandler((err: FastifyError, request, reply) => {
    const status = typeof err.statusCode === 'number' ? err.statusCode : 500;
    if (status >= 400 && status < 500) {
      return reply.code(422).send({ error: 'VALIDATION_ERROR', message: '請求內容格式不正確。' });
    }
    request.log.error({ err: { name: err.name, message: err.message } }, 'unhandled error');
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: '伺服器發生錯誤。' });
  });

  app.get('/api/health', async () => ({ ok: true }));
  registerSessionRoutes(app);

  // 展示模式：單一 port 同時提供 API 與 frontend/dist（路徑由模組位置解析，與 cwd 無關）。
  if (fs.existsSync(config.frontendDist)) {
    await app.register(fastifyStatic, { root: config.frontendDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'NOT_FOUND' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await buildApp(config);
  // 僅綁本機，不對外暴露（FR-023）。
  await app.listen({ port: config.port, host: '127.0.0.1' });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
