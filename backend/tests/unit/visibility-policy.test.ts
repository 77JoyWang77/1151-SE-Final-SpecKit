import { describe, expect, it } from 'vitest';
import {
  buildResults,
  viewSubmissions,
  type SubmissionLike,
} from '../../src/domain/visibility-policy.js';

// T055/T056：可見性規則（data-model「可見性規則」、FR-019～FR-022）。純函式。

const sub = (
  question: number,
  groupNumber: number,
  seq: number,
  answers = [`g${groupNumber}`],
): SubmissionLike => ({
  question,
  groupNumber,
  answers,
  seq,
  receivedAt: 1000 + seq,
});

const questions = [{ number: 1 }, { number: 2 }, { number: 3 }];

describe('老師的提交檢視 (T056)', () => {
  const all = [sub(1, 2, 5), sub(1, 1, 3), sub(2, 1, 4), sub(1, 3, 9)];

  it('預設依 seq 由小到大，不依輸入順序', () => {
    expect(viewSubmissions(all, {}).map((s) => s.seq)).toEqual([3, 4, 5, 9]);
  });

  it('order=desc 由大到小', () => {
    expect(viewSubmissions(all, { order: 'desc' }).map((s) => s.seq)).toEqual([9, 5, 4, 3]);
  });

  it('依題號篩選只回該題；沒有提交的題號回空陣列', () => {
    expect(viewSubmissions(all, { question: 1 }).map((s) => s.groupNumber)).toEqual([1, 2, 3]);
    expect(viewSubmissions(all, { question: 3 })).toEqual([]);
  });

  it('不修改傳入的陣列', () => {
    const copy = [...all];
    viewSubmissions(all, { order: 'desc' });
    expect(all).toEqual(copy);
  });
});

describe('結果 (T056)：每題勝者', () => {
  it('勝者為有效序號最小者；每題 winner 必填，無人作答為 null', () => {
    const { results } = buildResults(questions, [sub(1, 2, 5), sub(1, 1, 3), sub(2, 4, 8)], {
      role: 'TEACHER',
      groupNumber: null,
    });
    expect(results).toEqual([
      { question: 1, winner: { groupNumber: 1, answers: ['g1'] } },
      { question: 2, winner: { groupNumber: 4, answers: ['g4'] } },
      { question: 3, winner: null },
    ]);
    for (const r of results) expect(r).toHaveProperty('winner');
  });

  it('先送者修改後取得較大序號，勝者換人', () => {
    // 第 1 組原本 seq=1 領先，修改後 seq=4；第 2 組 seq=2 成為勝者。
    const { results } = buildResults(
      [{ number: 1 }],
      [sub(1, 1, 4, ['改後']), sub(1, 2, 2, ['乙'])],
      { role: 'TEACHER', groupNumber: null },
    );
    expect(results[0]!.winner).toEqual({ groupNumber: 2, answers: ['乙'] });
  });

  it('老師的結果不含 myResults', () => {
    const out = buildResults(questions, [sub(1, 1, 1)], { role: 'TEACHER', groupNumber: null });
    expect(out).not.toHaveProperty('myResults');
  });

  it('結果依題號排序，且不含 seq 或 receivedAt', () => {
    const { results } = buildResults([{ number: 2 }, { number: 1 }], [sub(1, 1, 1), sub(2, 1, 2)], {
      role: 'TEACHER',
      groupNumber: null,
    });
    expect(results.map((r) => r.question)).toEqual([1, 2]);
    expect(JSON.stringify(results)).not.toContain('seq');
    expect(JSON.stringify(results)).not.toContain('receivedAt');
  });
});

describe('結果 (T056)：學生只多出自己組別的 myResults（含順位）', () => {
  const subs = [sub(1, 1, 3), sub(1, 2, 1), sub(1, 3, 2), sub(2, 3, 5)];

  it('順位為該題有答案組別依有效序號的名次（1 起算）；未作答的題不列出', () => {
    const { myResults } = buildResults(questions, subs, { role: 'STUDENT', groupNumber: 1 });
    expect(myResults).toEqual([{ question: 1, answers: ['g1'], rank: 3 }]);
    expect(buildResults(questions, subs, { role: 'STUDENT', groupNumber: 3 }).myResults).toEqual([
      { question: 1, answers: ['g3'], rank: 2 },
      { question: 2, answers: ['g3'], rank: 1 },
    ]);
  });

  it('沒有任何提交的組別 myResults 為空陣列', () => {
    expect(buildResults(questions, subs, { role: 'STUDENT', groupNumber: 9 }).myResults).toEqual(
      [],
    );
  });

  it('myResults 不含他組的資料與任何 seq', () => {
    const { myResults } = buildResults(questions, subs, { role: 'STUDENT', groupNumber: 1 });
    const text = JSON.stringify(myResults);
    expect(text).not.toContain('seq');
    expect(text).not.toContain('groupNumber');
    expect(text).not.toContain('g2');
  });
});

// T061：學生部分——自己組別的提交與可接收的事件（單一來源，GET /state 與 SSE 共用）。
import { canReceive, mySubmissionsView } from '../../src/domain/visibility-policy.js';

describe('學生的提交檢視 (T061)', () => {
  const subs = [sub(1, 1, 3, ['甲']), sub(1, 2, 1, ['乙']), sub(2, 1, 4, ['甲2'])];

  it('只含自己組別，只有題號與答案；依題號排序', () => {
    expect(mySubmissionsView(subs, 1)).toEqual([
      { question: 1, answers: ['甲'] },
      { question: 2, answers: ['甲2'] },
    ]);
  });

  it('不含 seq、receivedAt、groupNumber，也不含他組的答案', () => {
    const text = JSON.stringify(mySubmissionsView(subs, 1));
    for (const forbidden of ['seq', 'receivedAt', 'groupNumber', 'rank', '乙']) {
      expect(text).not.toContain(forbidden);
    }
  });

  it('沒有提交的組別回空陣列', () => {
    expect(mySubmissionsView(subs, 7)).toEqual([]);
  });
});

describe('事件接收資格 (T061)', () => {
  const submission = { kind: 'submission' as const, groupNumber: 2 };

  it('老師收到所有種類的事件', () => {
    for (const kind of ['phase', 'questions', 'submission'] as const) {
      expect(canReceive({ kind, groupNumber: 2 }, { role: 'TEACHER', groupNumber: null })).toBe(
        true,
      );
    }
  });

  it('學生收得到 phase 與 questions', () => {
    for (const kind of ['phase', 'questions'] as const) {
      expect(canReceive({ kind }, { role: 'STUDENT', groupNumber: 1 })).toBe(true);
    }
  });

  it('學生只收得到自己組別的提交確認；他組的提交完全收不到', () => {
    expect(canReceive(submission, { role: 'STUDENT', groupNumber: 2 })).toBe(true);
    expect(canReceive(submission, { role: 'STUDENT', groupNumber: 1 })).toBe(false);
    expect(canReceive(submission, { role: 'STUDENT', groupNumber: null })).toBe(false);
  });
});
