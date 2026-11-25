import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AnswerBlanks } from '../src/components/ui/AnswerBlanks';

// 002 FR-027：答案統一以格號區塊呈現；頁面文字仍是呼叫端傳入的原文字。

describe('AnswerBlanks', () => {
  it('題組：每格一個區塊、依序排列，頁面文字維持原樣', () => {
    const { container } = render(<AnswerBlanks answers={['甲', '乙', '丙']} text="「甲」「乙」「丙」" />);
    expect(container.textContent).toBe('「甲」「乙」「丙」');
    const group = container.querySelector('.answer-blanks')!;
    expect(group.getAttribute('aria-hidden')).toBe('true');
    expect(group.hasAttribute('data-multi')).toBe(true);
    expect([...group.children].map((c) => c.getAttribute('data-answer'))).toEqual(['甲', '乙', '丙']);
  });

  it('單格題不標格號', () => {
    const { container } = render(<AnswerBlanks answers={['CPU']} text="CPU" />);
    expect(container.querySelector('.answer-blanks')!.hasAttribute('data-multi')).toBe(false);
  });

  it('答案只當文字，不解讀成 HTML', () => {
    const { container } = render(<AnswerBlanks answers={['<b>粗</b>']} text="<b>粗</b>" />);
    expect(container.querySelector('b')).toBeNull();
  });
});
