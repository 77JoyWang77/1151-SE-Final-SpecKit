import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { Writable } from 'node:stream';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';
import { injectAndValidate } from '../contract/helpers.js';
import { connectSse } from '../helpers/sse-client.js';

// T023：POST /events-ticket 與 GET /events?ticket=（sse-events.md、quickstart V15）。

let app: FastifyInstance;
let base: string;
let now = 1_000_000;
const logs: string[] = [];
let code: string;
let teacherToken: string;
let studentToken: string;

function issue(sessionId: number, role: 'TEACHER' | 'STUDENT', group: number | null): string {
  const token = generateToken();
  app.repos.insertToken({
    tokenHash: hashToken(token),
    sessionId,
    role,
    groupNumber: group,
    now: 1,
  });
  return token;
}

beforeEach(async () => {
  now = 1_000_000;
  logs.length = 0;
  const stream = new Writable({
    write(chunk, _enc, cb) {
      logs.push(chunk.toString());
      cb();
    },
  });
  app = await buildApp(
    { ...loadConfig(), dbPath: ':memory:' },
    { now: () => now, logStream: stream, keepAliveMs: 60 },
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const s = app.repos.createSession({
    code: 'AAAAAA',
    teacherPasswordHash: 'h',
    groupCount: 5,
    now: 1,
  });
  code = s.code;
  teacherToken = issue(s.id, 'TEACHER', null);
  studentToken = issue(s.id, 'STUDENT', 3);
});

afterEach(async () => {
  await app.close();
});

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function getTicket(token: string): Promise<string> {
  const res = await injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/events-ticket`,
    headers: auth(token),
  });
  expect(res.statusCode).toBe(200);
  return (res.body as { ticket: string }).ticket;
}

describe('POST /events-ticket', () => {
  it('200：回傳票券與 expiresInSeconds = 60（符合契約）', async () => {
    const res = await injectAndValidate(app, {
      method: 'POST',
      url: `/api/sessions/${code}/events-ticket`,
      headers: auth(teacherToken),
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ expiresInSeconds: 60 });
  });

  it('401：沒有 token；404：活動不存在（已驗證 token）', async () => {
    expect(
      (await injectAndValidate(app, { method: 'POST', url: `/api/sessions/${code}/events-ticket` }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await injectAndValidate(app, {
          method: 'POST',
          url: '/api/sessions/ZZZZZ9/events-ticket',
          headers: auth(teacherToken),
        })
      ).statusCode,
    ).toBe(404);
  });

  it('每次取得的票券都不同', async () => {
    expect(await getTicket(teacherToken)).not.toBe(await getTicket(teacherToken));
  });
});

describe('GET /events?ticket=', () => {
  it('有效票券：200、Content-Type 為 text/event-stream，連線已登記到 hub', async () => {
    const ticket = await getTicket(teacherToken);
    const conn = await connectSse(`${base}/api/sessions/${code}/events?ticket=${ticket}`);
    expect(conn.status).toBe(200);
    expect(conn.headers.get('content-type')).toContain('text/event-stream');
    expect(conn.headers.get('cache-control')).toContain('no-cache');
    expect(app.hub.size()).toBe(1);
    await conn.close();
  });

  it('票券僅能使用一次：第二次使用回 401', async () => {
    const ticket = await getTicket(teacherToken);
    const first = await connectSse(`${base}/api/sessions/${code}/events?ticket=${ticket}`);
    expect(first.status).toBe(200);
    const second = await connectSse(`${base}/api/sessions/${code}/events?ticket=${ticket}`);
    expect(second.status).toBe(401);
    await first.close();
  });

  it('票券 60 秒內有效，逾時回 401', async () => {
    const t1 = await getTicket(teacherToken);
    now += 59_999;
    const ok = await connectSse(`${base}/api/sessions/${code}/events?ticket=${t1}`);
    expect(ok.status).toBe(200);
    await ok.close();

    const t2 = await getTicket(teacherToken);
    now += 60_001;
    const expired = await connectSse(`${base}/api/sessions/${code}/events?ticket=${t2}`);
    expect(expired.status).toBe(401);
  });

  it('無效或缺少的票券回 401', async () => {
    expect((await connectSse(`${base}/api/sessions/${code}/events?ticket=nope`)).status).toBe(401);
    expect((await connectSse(`${base}/api/sessions/${code}/events`)).status).toBe(401);
  });

  it('只認票券：Authorization 標頭或把 token 放在網址都不能建立連線', async () => {
    const res = await fetch(`${base}/api/sessions/${code}/events?ticket=${teacherToken}`, {
      headers: auth(teacherToken),
    });
    expect(res.status).toBe(401);
  });

  it('票券綁定原活動：拿到的票券不能用在別的活動代碼', async () => {
    const other = app.repos.createSession({
      code: 'BBBBBB',
      teacherPasswordHash: 'h',
      groupCount: 2,
      now: 1,
    });
    const ticket = await getTicket(teacherToken);
    const res = await connectSse(`${base}/api/sessions/${other.code}/events?ticket=${ticket}`);
    expect(res.status).toBe(401);
  });

  it('票券綁定原 token 的角色與組別', async () => {
    const tt = await getTicket(teacherToken);
    const st = await getTicket(studentToken);
    const a = await connectSse(`${base}/api/sessions/${code}/events?ticket=${tt}`);
    const b = await connectSse(`${base}/api/sessions/${code}/events?ticket=${st}`);
    const conns = app.hub.connections().map((c) => ({ role: c.role, groupNumber: c.groupNumber }));
    expect(conns).toContainEqual({ role: 'TEACHER', groupNumber: null });
    expect(conns).toContainEqual({ role: 'STUDENT', groupNumber: 3 });
    await a.close();
    await b.close();
  });

  it('斷線後連線從 hub 移除', async () => {
    const ticket = await getTicket(teacherToken);
    const conn = await connectSse(`${base}/api/sessions/${code}/events?ticket=${ticket}`);
    expect(app.hub.size()).toBe(1);
    await conn.close();
    for (let i = 0; i < 50 && app.hub.size() > 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(app.hub.size()).toBe(0);
  });

  it('定期送出 : keep-alive 註解行（測試中縮短為 60ms）', async () => {
    const ticket = await getTicket(teacherToken);
    const conn = await connectSse(`${base}/api/sessions/${code}/events?ticket=${ticket}`);
    for (let i = 0; i < 50 && !conn.comments.includes('keep-alive'); i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(conn.comments).toContain('keep-alive');
    await conn.close();
  });

  it('日誌不含票券、查詢字串或 Authorization', async () => {
    const ticket = await getTicket(teacherToken);
    const conn = await connectSse(`${base}/api/sessions/${code}/events?ticket=${ticket}`);
    await conn.close();
    // 請求日誌在回應結束後才非同步寫出：等到 SSE 這一筆（不是 /events-ticket）真的出現再檢查，
    // 否則負載高時日誌尚未寫入，「確實有記錄請求」的前提會偶爾不成立。
    await vi.waitFor(() => expect(logs.join('\n')).toMatch(/\/events(?!-)/), { timeout: 2000 });
    const all = logs.join('\n');
    expect(all).not.toContain(ticket);
    expect(all).not.toContain('ticket=');
    expect(all).not.toContain(teacherToken);
  });
});
