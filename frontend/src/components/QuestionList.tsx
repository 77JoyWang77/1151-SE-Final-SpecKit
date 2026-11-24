import type { QuestionInfo } from '../api/types';
import { EmptyState } from './ui/EmptyState';

// 學生端的題號清單：只顯示題號與填空數量（不顯示題目敘述）。

export function QuestionList({ questions }: { questions: QuestionInfo[] }) {
  if (questions.length === 0) return <EmptyState>老師尚未匯入題目。</EmptyState>;
  return (
    <ul aria-label="題號清單" className="flex list-none flex-wrap gap-2 p-0">
      {questions.map((q) => (
        <li
          key={q.number}
          className="rounded-full border border-line bg-surface px-3 py-1 text-sm font-semibold"
        >
          第 {q.number} 題：{q.blankCount} 格
        </li>
      ))}
    </ul>
  );
}
