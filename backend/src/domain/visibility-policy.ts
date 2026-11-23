import type { Role } from '../store/repositories.js';
import { winnerOf } from './submission-policy.js';

// 可見性規則（T056；data-model「可見性規則」、FR-019～FR-022）。純函式，不接觸資料庫；
// 所有過濾都在伺服器端、序列化之前完成。`seq` 只會出現在老師的 `GET /submissions`，結果一律不含 seq。

export interface SubmissionLike {
  question: number;
  groupNumber: number;
  answers: string[];
  seq: number;
  receivedAt: number;
}

export interface ViewOptions {
  question?: number;
  order?: 'asc' | 'desc';
}

/** 老師檢視全部提交：可依題號篩選，依有效序號 seq 排序（預設由小到大）。不修改輸入。 */
export function viewSubmissions<T extends SubmissionLike>(subs: T[], opts: ViewOptions): T[] {
  const filtered =
    opts.question === undefined ? [...subs] : subs.filter((s) => s.question === opts.question);
  filtered.sort((a, b) => (opts.order === 'desc' ? b.seq - a.seq : a.seq - b.seq));
  return filtered;
}

export interface QuestionResult {
  question: number;
  winner: { groupNumber: number; answers: string[] } | null;
}

export interface MyResult {
  question: number;
  answers: string[];
  rank: number;
}

export interface ResultsView {
  results: QuestionResult[];
  /** 僅學生：自己組別各題的答案與順位；自己組別未作答的題不列出。 */
  myResults?: MyResult[];
}

/**
 * 結果（僅限階段 ENDED，由呼叫者檢查）：
 * - 每題 winner 必填：有效序號最小者，無人作答為 null；
 * - 學生另有 myResults：順位為該題所有有答案組別依有效序號排序後的名次（1 起算）。
 * 老師與學生共用同一個函式，確保兩者看到的勝者一致。
 */
export function buildResults(
  questions: Array<{ number: number }>,
  subs: SubmissionLike[],
  viewer: { role: Role; groupNumber: number | null },
): ResultsView {
  const numbers = [...new Set(questions.map((q) => q.number))].sort((a, b) => a - b);
  const results: QuestionResult[] = numbers.map((question) => {
    const winnerGroup = winnerOf(subs.filter((s) => s.question === question));
    const won = subs.find((s) => s.question === question && s.groupNumber === winnerGroup);
    return {
      question,
      winner: won ? { groupNumber: won.groupNumber, answers: [...won.answers] } : null,
    };
  });
  if (viewer.role !== 'STUDENT') return { results };

  const myResults: MyResult[] = [];
  for (const question of numbers) {
    const ranked = subs.filter((s) => s.question === question).sort((a, b) => a.seq - b.seq);
    const idx = ranked.findIndex((s) => s.groupNumber === viewer.groupNumber);
    if (idx >= 0) myResults.push({ question, answers: [...ranked[idx]!.answers], rank: idx + 1 });
  }
  return { results, myResults };
}

// ── 學生部分（T061）──────────────────────────────────────────────────────────────
// GET /state 的學生快照、GET /my-submissions 與 SSE 事件過濾都經過這裡，規則只有一份。

/** 學生自己組別的提交：只有題號與答案（不含 seq、receivedAt、組別或順位），依題號排序。 */
export function mySubmissionsView(
  subs: SubmissionLike[],
  groupNumber: number,
): Array<{ question: number; answers: string[] }> {
  return subs
    .filter((s) => s.groupNumber === groupNumber)
    .sort((a, b) => a.question - b.question)
    .map((s) => ({ question: s.question, answers: [...s.answers] }));
}

/**
 * 某連線是否有資格收到這個狀態變更。
 * - 老師：全部。
 * - 學生：phase、questions 皆可；提交只有「提交者所屬組別」收得到（以 ack 形式），他組完全收不到。
 */
export function canReceive(
  change: { kind: 'phase' | 'questions' | 'submission'; groupNumber?: number },
  audience: { role: Role; groupNumber: number | null },
): boolean {
  if (audience.role === 'TEACHER') return true;
  if (change.kind !== 'submission') return true;
  return audience.groupNumber !== null && change.groupNumber === audience.groupNumber;
}
