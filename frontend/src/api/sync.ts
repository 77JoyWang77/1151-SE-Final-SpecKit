// SSE 同步客戶端（T029，依 contracts/sse-events.md 的「連線與同步流程」）。
//
// 1. 取得票券並建立 EventSource，等 open（伺服器已登記連線）後才開始暫存事件、尚不套用。
// 2. 呼叫 GET /state 取得快照與其 version = V（老師端與學生端都只用這一個端點）。
// 3. 以快照取代本地狀態。
// 4. 依 version 由小到大套用暫存事件中 version > V 者；version ≤ V 的已包含在快照中，丟棄。
// 5. 之後收到的事件，只在 version 大於本地最新 version 時才套用（重複或亂序者丟棄）。
//
// 收到 error 一律先 close()，再從頭重新取得票券並重連（退避 1→10 秒，同步成功後歸零）。
// 不依賴瀏覽器原生自動重連（它會重送已用過的票券而被永久關閉）與 Last-Event-ID。

export type Phase = 'NOT_STARTED' | 'IN_PROGRESS' | 'ENDED';
export type Role = 'TEACHER' | 'STUDENT';

export interface QuestionInfo {
  number: number;
  blankCount: number;
}

export interface TeacherSubmission {
  question: number;
  groupNumber: number;
  answers: string[];
  seq: number;
  receivedAt: number;
}

export interface MySubmission {
  question: number;
  answers: string[];
}

export interface SessionState {
  code: string;
  phase: Phase;
  groupCount: number;
  questions: QuestionInfo[];
  /** 該角色的同步游標：老師為全域版本號，學生為學生游標（不是全域版本號）。 */
  version: number;
  /** 僅老師。 */
  submissions?: TeacherSubmission[];
  /** 僅學生，只含自己組別。 */
  mySubmissions?: MySubmission[];
  /** 僅學生、只存在於本分頁：每題答案最後一次來自伺服器時的學生游標（見 types.ts）。 */
  myAnswerVersions?: Record<number, number>;
}

export interface EventSourceLike {
  addEventListener(type: string, listener: (e: { data?: string }) => void): void;
  close(): void;
}

export interface SyncApi {
  /** POST /events-ticket（以 Bearer 換取 60 秒單次票券）。 */
  getTicket(): Promise<string>;
  /** GET /state：唯一的快照端點。 */
  getState(): Promise<SessionState>;
}

export interface SyncDeps {
  role: Role;
  api: SyncApi;
  /** 以票券建立 EventSource（網址由呼叫者組出，票券不可被記錄）。 */
  createEventSource: (ticket: string) => EventSourceLike;
  onState: (state: SessionState) => void;
  /**
   * 判斷錯誤是否無法靠重連恢復（例如身分失效、活動不存在）。是則停止同步並呼叫 onFatal，
   * 不再重試；未設定時任何錯誤都退避重連（原本的行為）。
   */
  isFatal?: (err: unknown) => boolean;
  onFatal?: (err: unknown) => void;
  /** 可注入計時器以便測試；預設使用 setTimeout / clearTimeout。 */
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

const EVENT_TYPES = ['phase', 'questions', 'submission', 'ack'] as const;
type EventType = (typeof EVENT_TYPES)[number];

const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 10_000;

type EventData = Record<string, unknown> & { version: number };

/** 套用單一事件，回傳新的狀態（不就地修改傳入的狀態）。 */
/** 快照中每題答案的來源版本即快照的游標（學生端；老師端與沒有作答的快照原樣回傳）。 */
export function stampSnapshot(snapshot: SessionState): SessionState {
  if (!snapshot.mySubmissions) return snapshot;
  return {
    ...snapshot,
    myAnswerVersions: Object.fromEntries(
      snapshot.mySubmissions.map((s) => [s.question, snapshot.version]),
    ),
  };
}

export function applyEvent(
  state: SessionState,
  _role: Role,
  type: EventType,
  data: EventData,
): SessionState {
  const next: SessionState = { ...state, version: data.version };
  switch (type) {
    case 'phase':
      next.phase = data.phase as Phase;
      break;
    case 'questions':
      next.questions = data.questions as QuestionInfo[];
      break;
    case 'submission': {
      // 老師：以「題號＋組別」取代舊資料（修改不是新增一列），再依新序號排序。
      const incoming: TeacherSubmission = {
        question: data.question as number,
        groupNumber: data.groupNumber as number,
        answers: data.answers as string[],
        seq: data.seq as number,
        receivedAt: data.receivedAt as number,
      };
      next.submissions = [
        ...(state.submissions ?? []).filter(
          (s) => !(s.question === incoming.question && s.groupNumber === incoming.groupNumber),
        ),
        incoming,
      ].sort((a, b) => a.seq - b.seq);
      break;
    }
    case 'ack': {
      // 學生：以題號取代自己組別的舊答案。
      const incoming: MySubmission = {
        question: data.question as number,
        answers: data.answers as string[],
      };
      next.mySubmissions = [
        ...(state.mySubmissions ?? []).filter((s) => s.question !== incoming.question),
        incoming,
      ].sort((a, b) => a.question - b.question);
      next.myAnswerVersions = { ...state.myAnswerVersions, [incoming.question]: data.version };
      break;
    }
  }
  return next;
}

interface Buffered {
  type: EventType;
  data: EventData;
}

export class SyncClient {
  private gen = 0;
  private source: EventSourceLike | null = null;
  private state: SessionState | null = null;
  private latest = 0;
  private buffer: Buffered[] | null = null;
  private attempt = 0;
  private timer: unknown = null;
  private stopped = true;

  constructor(private readonly deps: SyncDeps) {}

  /** 開始同步；回傳的 Promise 在第一次連線嘗試（成功或已排程重連）結束後完成。 */
  async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.gen++; // 使所有進行中的非同步結果失效
    this.closeSource();
    if (this.timer !== null) this.cancel(this.timer);
    this.timer = null;
  }

  private async connect(): Promise<void> {
    const gen = ++this.gen;
    this.buffer = [];

    let ticket: string;
    try {
      ticket = await this.deps.api.getTicket();
    } catch (err) {
      if (!this.fatal(gen, err)) this.fail(gen);
      return;
    }
    if (gen !== this.gen) return;

    // 先建立連線並暫存事件，再抓快照。
    const source = this.deps.createEventSource(ticket);
    this.source = source;
    for (const type of EVENT_TYPES) {
      source.addEventListener(type, (e) => this.onEvent(gen, type, e.data));
    }
    // 先等連線「開啟」（伺服器已登記此連線）才抓快照；否則快照與訂閱之間發生的事件會同時漏掉。
    const opened = new Promise<boolean>((resolve) => {
      source.addEventListener('open', () => resolve(true));
      source.addEventListener('error', () => {
        this.fail(gen);
        resolve(false);
      });
    });
    if (!(await opened)) return;
    if (gen !== this.gen) return;

    let snapshot: SessionState;
    try {
      snapshot = await this.deps.api.getState();
    } catch (err) {
      if (!this.fatal(gen, err)) this.fail(gen);
      return;
    }
    if (gen !== this.gen) return; // 抓快照途中已斷線或停止：忽略遲到的舊快照

    // 以快照「取代」本地狀態，再依 version 由小到大套用暫存事件中 version > V 者。
    let state = stampSnapshot(snapshot);
    let latest = snapshot.version;
    const pending = (this.buffer ?? [])
      .filter((b) => b.data.version > snapshot.version)
      .sort((a, b) => a.data.version - b.data.version);
    this.buffer = null;
    for (const b of pending) {
      if (b.data.version <= latest) continue; // 同版本重複
      state = applyEvent(state, this.deps.role, b.type, b.data);
      latest = b.data.version;
    }
    this.state = state;
    this.latest = latest;
    this.attempt = 0; // 同步成功，退避歸零
    this.deps.onState(state);
  }

  private onEvent(gen: number, type: EventType, raw: string | undefined): void {
    if (gen !== this.gen) return; // 舊連線的事件一律不套用
    let data: EventData;
    try {
      data = JSON.parse(raw ?? '') as EventData;
    } catch {
      return;
    }
    if (typeof data.version !== 'number') return;

    if (this.buffer) {
      this.buffer.push({ type, data }); // 快照尚未回來：先暫存
      return;
    }
    if (!this.state || data.version <= this.latest) return; // 重複或亂序（較舊）
    this.state = applyEvent(this.state, this.deps.role, type, data);
    this.latest = data.version;
    this.deps.onState(this.state);
  }

  /** 無法靠重連恢復的錯誤：停止同步並通知頁面。回傳是否已處理。 */
  private fatal(gen: number, err: unknown): boolean {
    if (gen !== this.gen || !this.deps.isFatal?.(err)) return false;
    this.stop();
    this.deps.onFatal?.(err);
    return true;
  }

  /** 連線錯誤、取票券或抓快照失敗：先 close()，再排程重連（退避 1→10 秒）。 */
  private fail(gen: number): void {
    if (gen !== this.gen) return; // 已被取代或停止的連線
    this.gen++;
    this.closeSource();
    this.buffer = null;
    if (this.stopped) return;
    const delay = Math.min(BACKOFF_BASE_MS * 2 ** this.attempt, BACKOFF_MAX_MS);
    this.attempt++;
    this.timer = this.schedule(() => {
      this.timer = null;
      if (!this.stopped) void this.connect();
    }, delay);
  }

  private closeSource(): void {
    const s = this.source;
    this.source = null;
    if (s) s.close();
  }

  private schedule(fn: () => void, ms: number): unknown {
    return (this.deps.schedule ?? ((f, m) => setTimeout(f, m)))(fn, ms);
  }

  private cancel(handle: unknown): void {
    (this.deps.cancel ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)))(handle);
  }
}

/** 瀏覽器實際使用的 EventSource 工廠：票券放在查詢字串（一次性、60 秒），不放長效 token。 */
export function browserEventSourceFactory(code: string): (ticket: string) => EventSourceLike {
  return (ticket) =>
    new EventSource(
      `/api/sessions/${encodeURIComponent(code)}/events?ticket=${encodeURIComponent(ticket)}`,
    );
}
