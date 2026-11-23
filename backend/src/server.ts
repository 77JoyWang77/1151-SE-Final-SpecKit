import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { loadConfig, type Config } from './config.js';
import { openDb } from './store/db.js';
import { Repositories } from './store/repositories.js';
import { registerSessionRoutes } from './api/sessions.routes.js';
import { registerEventRoutes } from './api/events.routes.js';
import { registerTeacherRoutes } from './api/teacher.routes.js';
import { registerStudentRoutes } from './api/student.routes.js';
import { registerResultsRoutes } from './api/results.routes.js';
import type { GuidedNotesGateway } from './guided-notes/gateway.js';
import { GoogleSheetsGateway } from './guided-notes/google-sheets-gateway.js';
import { EventBus } from './sync/event-bus.js';
import { SseHub } from './sync/sse-hub.js';
import { TicketStore } from './sync/tickets.js';

/**
 * 供測試注入：時鐘（票券逾期）、日誌輸出目標、keep-alive 間隔、Guided Notes gateway
 * （測試用 FakeGuidedNotesGateway，不接觸 Google）。正式執行一律使用預設值。
 */
export interface AppDeps {
  now?: () => number;
  logStream?: NodeJS.WritableStream;
  keepAliveMs?: number;
  gateway?: GuidedNotesGateway;
}

export async function buildApp(
  config: Config = loadConfig(),
  deps: AppDeps = {},
): Promise<FastifyInstance> {
  // 日誌不記錄查詢字串與標頭（避免 SSE 票券、token 進入日誌）。
  const app = Fastify({
    // 關閉時一併結束進行中的 SSE 連線，避免 close() 一直等待。
    forceCloseConnections: true,
    logger: {
      level: deps.logStream || !process.env.VITEST ? 'info' : 'silent',
      ...(deps.logStream ? { stream: deps.logStream } : {}),
      serializers: {
        req: (req) => ({ method: req.method, url: req.url.split('?')[0] }),
      },
    },
  });

  // 資料庫與資料存取層；關閉應用程式時一併關閉資料庫。
  const db = openDb(config.dbPath);
  app.decorate('db', db);
  const repos = new Repositories(db);
  app.decorate('repos', repos);

  // 同步機制：事件匯流排、SSE 連線管理、一次性票券（僅存記憶體）。
  const bus = new EventBus();
  const hub = new SseHub({ bus, repos, keepAliveMs: deps.keepAliveMs });
  app.decorate('bus', bus);
  app.decorate('hub', hub);
  app.decorate('tickets', new TicketStore(deps.now));

  // 唯一與 Google 接觸的邊界；憑證路徑來自 .env（不 commit），未設定時匯入回明確錯誤。
  app.decorate('gateway', deps.gateway ?? new GoogleSheetsGateway(config.googleCredentialsPath));

  app.addHook('onClose', async () => {
    hub.closeAll();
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
  registerEventRoutes(app);
  registerTeacherRoutes(app);
  registerStudentRoutes(app);
  registerResultsRoutes(app);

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
