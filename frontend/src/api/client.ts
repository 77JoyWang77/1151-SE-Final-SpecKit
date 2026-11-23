// REST API 用戶端（T017，contracts/openapi.yaml 全部端點）。
//
// - 身分只放在 `Authorization: Bearer` 標頭，絕不放進網址（含 CSV 下載）。
// - 非 2xx 一律轉為 ApiError，保留伺服器的 { error, message }；訊息不含 token。
// - 角色與階段的限制都由伺服器強制，此處不做授權判斷。

import type {
  ExportResponse,
  MySubmission,
  QuestionInfo,
  ResultsResponse,
  SessionState,
  SubmissionView,
} from './types';

export class ApiError extends Error {
  constructor(
    /** HTTP 狀態碼；連線失敗時為 0。 */
    readonly status: number,
    /** 伺服器的機器可讀錯誤代碼，或 HTTP_ERROR / NETWORK_ERROR。 */
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  fetch?: typeof fetch;
  /** 預設為同源（開發時經 Vite 代理 /api）。 */
  baseUrl?: string;
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  token?: string;
  body?: unknown;
}

function sessionPath(code: string, rest: string): string {
  return `/api/sessions/${encodeURIComponent(code)}/${rest}`;
}

export function createApiClient(options: ApiClientOptions = {}) {
  const fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const baseUrl = options.baseUrl ?? '';

  async function send(path: string, opts: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = {};
    if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

    let res: Response;
    try {
      res = await fetchFn(baseUrl + path, {
        method: opts.method ?? 'GET',
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      });
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器，請確認伺服器已啟動。');
    }

    if (!res.ok) {
      let code = 'HTTP_ERROR';
      let message = `伺服器回應錯誤（${res.status}）。`;
      try {
        const data = (await res.json()) as { error?: unknown; message?: unknown };
        if (typeof data.error === 'string') code = data.error;
        if (typeof data.message === 'string') message = data.message;
      } catch {
        // 本文不是 JSON：保留通用訊息。
      }
      throw new ApiError(res.status, code, message);
    }
    return res;
  }

  async function json<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const res = await send(path, opts);
    try {
      return (await res.json()) as T;
    } catch {
      throw new ApiError(res.status, 'HTTP_ERROR', '伺服器回應無法解讀。');
    }
  }

  return {
    createSession(input: { teacherPassword: string; groupCount: number }) {
      return json<{ code: string; teacherToken: string }>('/api/sessions', {
        method: 'POST',
        body: input,
      });
    },

    teacherLogin(code: string, password: string) {
      return json<{ teacherToken: string }>(sessionPath(code, 'teacher-login'), {
        method: 'POST',
        body: { password },
      });
    },

    join(code: string, groupNumber: number) {
      return json<{ studentToken: string; groupNumber: number }>(sessionPath(code, 'join'), {
        method: 'POST',
        body: { groupNumber },
      });
    },

    getState(code: string, token: string) {
      return json<SessionState>(sessionPath(code, 'state'), { token });
    },

    getEventsTicket(code: string, token: string) {
      return json<{ ticket: string; expiresInSeconds: number }>(
        sessionPath(code, 'events-ticket'),
        { method: 'POST', token },
      );
    },

    importQuestions(code: string, token: string, sheetUrl: string) {
      return json<{ questions: QuestionInfo[] }>(sessionPath(code, 'import'), {
        method: 'POST',
        token,
        body: { sheetUrl },
      });
    },

    start(code: string, token: string) {
      return json<SessionState>(sessionPath(code, 'start'), { method: 'POST', token });
    },

    end(code: string, token: string) {
      return json<SessionState>(sessionPath(code, 'end'), { method: 'POST', token });
    },

    submit(code: string, token: string, input: { question: number; answers: string[] }) {
      return json<{ accepted: true; revised: boolean }>(sessionPath(code, 'submissions'), {
        method: 'POST',
        token,
        body: input,
      });
    },

    listSubmissions(
      code: string,
      token: string,
      filter: { question?: number; order?: 'asc' | 'desc' } = {},
    ) {
      const params = new URLSearchParams();
      if (filter.question !== undefined) params.set('question', String(filter.question));
      if (filter.order) params.set('order', filter.order);
      const query = params.toString();
      return json<{ submissions: SubmissionView[] }>(
        sessionPath(code, 'submissions') + (query ? `?${query}` : ''),
        { token },
      );
    },

    getMySubmissions(code: string, token: string) {
      return json<{ submissions: MySubmission[] }>(sessionPath(code, 'my-submissions'), {
        token,
      });
    },

    getResults(code: string, token: string) {
      return json<ResultsResponse>(sessionPath(code, 'results'), { token });
    },

    exportToSheet(code: string, token: string) {
      return json<ExportResponse>(sessionPath(code, 'export'), { method: 'POST', token });
    },

    /** 以標頭驗證取得 CSV，由呼叫者觸發下載（token 不放進網址）。 */
    async downloadCsv(code: string, token: string): Promise<Blob> {
      const res = await send(sessionPath(code, 'export.csv'), { token });
      return res.blob();
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** 應用程式共用的預設實例。 */
export const api = createApiClient();
