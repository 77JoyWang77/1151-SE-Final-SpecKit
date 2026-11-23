import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/api/client';

// T017：client.ts 封裝 contracts/openapi.yaml 全部端點與 Authorization 標頭。

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setup(response: () => Response | Promise<Response> = () => jsonResponse(200, {})) {
  const calls: Call[] = [];
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return response();
  });
  const api = createApiClient({ fetch: fetchFn as unknown as typeof fetch });
  return { api, calls };
}

const TOKEN = 'tok_ABC-123';

describe('api client：端點、方法與本文', () => {
  it('建立活動：POST /api/sessions，不帶 Authorization', async () => {
    const { api, calls } = setup(() => jsonResponse(201, { code: 'ABC123', teacherToken: 't' }));
    const res = await api.createSession({ teacherPassword: 'secret1', groupCount: 5 });
    expect(res).toEqual({ code: 'ABC123', teacherToken: 't' });
    expect(calls[0]).toMatchObject({
      url: '/api/sessions',
      method: 'POST',
      body: { teacherPassword: 'secret1', groupCount: 5 },
    });
    expect(calls[0]!.headers['authorization']).toBeUndefined();
    expect(calls[0]!.headers['content-type']).toBe('application/json');
  });

  it('老師登入與學生加入：路徑含活動代碼', async () => {
    const { api, calls } = setup(() => jsonResponse(200, { teacherToken: 't' }));
    await api.teacherLogin('ABC123', 'secret1');
    await api.join('ABC123', 3);
    expect(calls[0]).toMatchObject({
      url: '/api/sessions/ABC123/teacher-login',
      method: 'POST',
      body: { password: 'secret1' },
    });
    expect(calls[1]).toMatchObject({
      url: '/api/sessions/ABC123/join',
      method: 'POST',
      body: { groupNumber: 3 },
    });
  });

  it('需要身分的端點皆帶 Bearer 標頭', async () => {
    const { api, calls } = setup();
    await api.getState('ABC123', TOKEN);
    await api.getEventsTicket('ABC123', TOKEN);
    await api.importQuestions('ABC123', TOKEN, 'https://docs.google.com/spreadsheets/d/x/edit');
    await api.start('ABC123', TOKEN);
    await api.end('ABC123', TOKEN);
    await api.submit('ABC123', TOKEN, { question: 2, answers: ['a', 'b'] });
    await api.listSubmissions('ABC123', TOKEN);
    await api.getMySubmissions('ABC123', TOKEN);
    await api.getResults('ABC123', TOKEN);
    await api.exportToSheet('ABC123', TOKEN);

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/sessions/ABC123/state',
      'POST /api/sessions/ABC123/events-ticket',
      'POST /api/sessions/ABC123/import',
      'POST /api/sessions/ABC123/start',
      'POST /api/sessions/ABC123/end',
      'POST /api/sessions/ABC123/submissions',
      'GET /api/sessions/ABC123/submissions',
      'GET /api/sessions/ABC123/my-submissions',
      'GET /api/sessions/ABC123/results',
      'POST /api/sessions/ABC123/export',
    ]);
    for (const c of calls) expect(c.headers['authorization']).toBe(`Bearer ${TOKEN}`);
    expect(calls[2]!.body).toEqual({ sheetUrl: 'https://docs.google.com/spreadsheets/d/x/edit' });
    expect(calls[5]!.body).toEqual({ question: 2, answers: ['a', 'b'] });
  });

  it('提交列表的篩選與排序以查詢字串帶入', async () => {
    const { api, calls } = setup(() => jsonResponse(200, { submissions: [] }));
    await api.listSubmissions('ABC123', TOKEN, { question: 4, order: 'desc' });
    expect(calls[0]!.url).toBe('/api/sessions/ABC123/submissions?question=4&order=desc');
  });

  it('CSV 以標頭驗證下載並回傳 Blob', async () => {
    const { api, calls } = setup(
      () =>
        new Response('﻿question,group\n', { status: 200, headers: { 'Content-Type': 'text/csv' } }),
    );
    const blob = await api.downloadCsv('ABC123', TOKEN);
    expect(calls[0]).toMatchObject({ url: '/api/sessions/ABC123/export.csv', method: 'GET' });
    expect(calls[0]!.headers['authorization']).toBe(`Bearer ${TOKEN}`);
    expect(blob).toBeInstanceOf(Blob);
    expect(await blob.text()).toContain('question,group');
  });

  it('token 與密碼絕不出現在網址', async () => {
    const { api, calls } = setup();
    await api.teacherLogin('ABC123', 'pw-secret');
    await api.getState('ABC123', TOKEN);
    await api.downloadCsv('ABC123', TOKEN);
    for (const c of calls) {
      expect(c.url).not.toContain(TOKEN);
      expect(c.url).not.toContain('pw-secret');
    }
  });

  it('活動代碼經過編碼，無法改寫路徑', async () => {
    const { api, calls } = setup();
    await api.getState('../x?y', TOKEN);
    expect(calls[0]!.url).toBe('/api/sessions/..%2Fx%3Fy/state');
  });
});

describe('api client：錯誤處理', () => {
  it('非 2xx 回應轉為 ApiError，保留狀態碼、錯誤代碼與訊息', async () => {
    const { api } = setup(() =>
      jsonResponse(422, { error: 'VALIDATION_ERROR', message: '組別編號必須是 1 至 5 的整數。' }),
    );
    const err = await api.join('ABC123', 9).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: '組別編號必須是 1 至 5 的整數。',
    });
  });

  it('錯誤本文不是 JSON 時回通用訊息', async () => {
    const { api } = setup(() => new Response('<html>', { status: 500 }));
    const err = await api.getState('ABC123', TOKEN).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 500, code: 'HTTP_ERROR' });
  });

  it('連線失敗轉為 NETWORK_ERROR', async () => {
    const { api } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    const err = await api.getState('ABC123', TOKEN).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('錯誤訊息不含 token', async () => {
    const { api } = setup(() => new Response('oops', { status: 502 }));
    const err = (await api.exportToSheet('ABC123', TOKEN).catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain(TOKEN);
  });
});
