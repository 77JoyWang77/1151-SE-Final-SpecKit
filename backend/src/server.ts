import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { loadConfig, type Config } from './config.js';

export async function buildApp(config: Config = loadConfig()): Promise<FastifyInstance> {
  // 日誌不記錄查詢字串與標頭（避免 SSE 票券、token 進入日誌）。
  const app = Fastify({
    logger: {
      level: 'info',
      serializers: {
        req: (req) => ({ method: req.method, url: req.url.split('?')[0] }),
      },
    },
  });

  // 路由樣板：之後各子功能在此註冊 /api 路由。
  app.get('/api/health', async () => ({ ok: true }));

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
