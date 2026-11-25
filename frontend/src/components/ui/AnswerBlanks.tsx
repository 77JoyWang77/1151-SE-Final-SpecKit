// 答案的統一呈現（002 FR-027，使用者要求）：老師端與學生端同一種樣式。
// 單格題直接顯示答案；題組（多格）每個小題一行，前面以淡色小字標上與學習單相同的
// 小題號「(1)」「(2)」…，不用斜線分隔、不加框線。
//
// 畫面上的答案以 CSS 的 attr(data-answer) 顯示、整組設 aria-hidden，
// 頁面文字（textContent）、複製與螢幕閱讀器讀到的仍是呼叫端傳入的原本文字（text），
// 因此 001 的文字斷言與可存取名稱不變。答案一律當作文字，不會被解讀成 HTML。

export function AnswerBlanks({ answers, text }: { answers: string[]; text: string }) {
  return (
    <span className="answer-view">
      <span className="sr-only">{text}</span>
      <span className="answer-blanks" aria-hidden="true" data-multi={answers.length > 1 || undefined}>
        {answers.map((a, i) => (
          <span key={i} className="answer-blank" data-answer={a} />
        ))}
      </span>
    </span>
  );
}
