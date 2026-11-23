import type { QuestionInfo } from '../api/types';

// 學生端的題號清單：只顯示題號與填空數量（不顯示題目敘述）。

export function QuestionList({ questions }: { questions: QuestionInfo[] }) {
  if (questions.length === 0) return <p>老師尚未匯入題目。</p>;
  return (
    <ul aria-label="題號清單">
      {questions.map((q) => (
        <li key={q.number}>
          第 {q.number} 題：{q.blankCount} 格
        </li>
      ))}
    </ul>
  );
}
