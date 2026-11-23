import { describe, expect, it } from 'vitest';
import { buildResultsCsv, CSV_HEADER, csvAnswerField } from '../../src/domain/csv-export.js';
import type { SubmissionLike } from '../../src/domain/visibility-policy.js';

// T080：CSV 匯出純函式（FR-026、FR-027；contracts/openapi.yaml export.csv）。

const BOM = '﻿';
const CRLF = '\r\n';

const sub = (
  question: number,
  groupNumber: number,
  seq: number,
  answers: string[],
): SubmissionLike => ({ question, groupNumber, seq, answers, receivedAt: seq });

/** 去掉 BOM 並依 CRLF 切成列（最後一列之後也有 CRLF）。 */
function lines(csv: string): string[] {
  expect(csv.startsWith(BOM)).toBe(true);
  expect(csv.endsWith(CRLF)).toBe(true);
  return csv.slice(BOM.length, -CRLF.length).split(CRLF);
}

describe('buildResultsCsv：結構', () => {
  it('UTF-8 BOM 開頭；標題列與欄位順序為 question,group,blank_index,answer,rank；以 CRLF 換行', () => {
    const csv = buildResultsCsv([sub(1, 2, 5, ['甲'])]);
    expect(CSV_HEADER).toBe('question,group,blank_index,answer,rank');
    expect(lines(csv)).toEqual([CSV_HEADER, '1,2,1,甲,1']);
  });

  it('沒有任何提交時只有標題列', () => {
    expect(lines(buildResultsCsv([]))).toEqual([CSV_HEADER]);
  });

  it('無人作答的題目不列出（只列出有提交的題目）', () => {
    const csv = buildResultsCsv([sub(1, 1, 1, ['甲']), sub(3, 1, 2, ['丙'])]);
    expect(
      lines(csv)
        .slice(1)
        .map((l) => l.split(',')[0]),
    ).toEqual(['1', '3']);
  });
});

describe('buildResultsCsv：順位與排序', () => {
  it('順位為該題各組依有效序號由小到大的名次；排序為題號、名次', () => {
    const csv = buildResultsCsv([
      sub(2, 3, 9, ['二之三組']),
      sub(1, 2, 4, ['一之二組']),
      sub(2, 1, 3, ['二之一組']),
      sub(1, 3, 2, ['一之三組']),
      sub(1, 1, 7, ['一之一組']),
    ]);
    expect(lines(csv).slice(1)).toEqual([
      '1,3,1,一之三組,1',
      '1,2,1,一之二組,2',
      '1,1,1,一之一組,3',
      '2,1,1,二之一組,1',
      '2,3,1,二之三組,2',
    ]);
  });

  it('題組每個填空一列，填空序號由 1 起算；同一組的多列順位相同', () => {
    const csv = buildResultsCsv([sub(4, 2, 8, ['四之一', '四之二']), sub(4, 1, 3, ['甲', '乙'])]);
    expect(lines(csv).slice(1)).toEqual([
      '4,1,1,甲,1',
      '4,1,2,乙,1',
      '4,2,1,四之一,2',
      '4,2,2,四之二,2',
    ]);
  });

  it('不修改輸入；同樣輸入得到同樣內容', () => {
    const input = [sub(1, 2, 5, ['b']), sub(1, 1, 3, ['a'])];
    const copy = structuredClone(input);
    expect(buildResultsCsv(input)).toBe(buildResultsCsv(input));
    expect(input).toEqual(copy);
  });
});

describe('csvAnswerField：公式注入防護（FR-027）', () => {
  it.each([
    ['=1+1', "'=1+1"],
    ['+886', "'+886"],
    ['-5', "'-5"],
    ['@user', "'@user"],
    ['\tTAB', "'\tTAB"],
  ])('%j 開頭加單引號 → %j', (answer, expected) => {
    expect(csvAnswerField(answer)).toBe(expected);
  });

  it.each([
    ['\rCR', `"'\rCR"`],
    ['\nLF', `"'\nLF"`],
  ])('%j：加單引號後因含換行再以雙引號包住', (answer, expected) => {
    expect(csvAnswerField(answer)).toBe(expected);
  });

  it.each(['一般答案', 'a=b', '1+1', 'x-1', "it's", ' =前面有空白'])(
    '%j 不是危險開頭，不加單引號',
    (answer) => {
      expect(csvAnswerField(answer)).toBe(answer);
    },
  );
});

describe('csvAnswerField：RFC 4180', () => {
  it.each([
    ['a,b', '"a,b"'],
    ['他說"好"', '"他說""好"""'],
    ['第一行\n第二行', '"第一行\n第二行"'],
    ['第一行\r\n第二行', '"第一行\r\n第二行"'],
    ['=SUM(A1,A2)', `"'=SUM(A1,A2)"`],
    ['-"x"', `"'-""x"""`],
  ])('%j → %j', (answer, expected) => {
    expect(csvAnswerField(answer)).toBe(expected);
  });

  it('含逗號、引號、換行的答案在整份 CSV 中仍是單一欄位', () => {
    const csv = buildResultsCsv([sub(1, 1, 1, ['a,"b"\nc'])]);
    expect(csv).toBe(`${BOM}${CSV_HEADER}${CRLF}1,1,1,"a,""b""\nc",1${CRLF}`);
  });
});
