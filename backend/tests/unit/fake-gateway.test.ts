import { describe, expect, it } from 'vitest';
import { FakeGuidedNotesGateway } from '../../src/guided-notes/fake-gateway.js';
import { GuidedNotesError, type GuidedNotesGateway } from '../../src/guided-notes/gateway.js';

const URL1 = 'https://docs.google.com/spreadsheets/d/FAKE1/edit';

function makeGateway() {
  const gw = new FakeGuidedNotesGateway();
  gw.load(URL1, [
    {
      gid: 0,
      title: 'Sheet1',
      values: [
        ['題號', '題目', '作答'],
        ['1', 'Q1', '（1）'],
      ],
      merges: [{ startRow: 1, endRow: 2, startCol: 2, endCol: 3 }],
    },
  ]);
  return gw;
}

describe('FakeGuidedNotesGateway (T013/T014)', () => {
  it('符合 GuidedNotesGateway 介面，read 回傳載入的快照', async () => {
    const gw: GuidedNotesGateway = makeGateway();
    const sheets = await gw.read(URL1);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]?.values[0]).toEqual(['題號', '題目', '作答']);
    expect(sheets[0]?.merges).toHaveLength(1);
  });

  it('read 回傳的是複本，外部修改不影響內部資料', async () => {
    const gw = makeGateway();
    const first = await gw.read(URL1);
    first[0]!.values[0]![0] = 'HACKED';
    const second = await gw.read(URL1);
    expect(second[0]!.values[0]![0]).toBe('題號');
  });

  it('未載入的連結 → INVALID_URL', async () => {
    const gw = makeGateway();
    await expect(gw.read('https://example.com/nope')).rejects.toMatchObject({
      code: 'INVALID_URL',
    });
  });

  it('可模擬無權存取 → NO_ACCESS（讀與寫皆是）', async () => {
    const gw = makeGateway();
    gw.denyAccess(URL1);
    await expect(gw.read(URL1)).rejects.toBeInstanceOf(GuidedNotesError);
    await expect(gw.read(URL1)).rejects.toMatchObject({ code: 'NO_ACCESS' });
    await expect(gw.writeCells(URL1, [{ gid: 0, cell: 'C2', value: 'x' }])).rejects.toMatchObject({
      code: 'NO_ACCESS',
    });
  });

  it('writeCells 記錄寫入，並以純文字更新對應儲存格（A1 表示法）', async () => {
    const gw = makeGateway();
    await gw.writeCells(URL1, [{ gid: 0, cell: 'C2', value: '=SUM(1)' }]);
    expect(gw.writes).toEqual([{ url: URL1, writes: [{ gid: 0, cell: 'C2', value: '=SUM(1)' }] }]);
    const sheets = await gw.read(URL1);
    expect(sheets[0]!.values[1]![2]).toBe('=SUM(1)'); // 當作純文字，不求值
  });

  it('寫入會自動擴張到尚不存在的儲存格，且不動其他儲存格', async () => {
    const gw = makeGateway();
    await gw.writeCells(URL1, [{ gid: 0, cell: 'E5', value: 'z' }]);
    const sheets = await gw.read(URL1);
    expect(sheets[0]!.values[4]![4]).toBe('z');
    expect(sheets[0]!.values[1]![1]).toBe('Q1');
  });

  it('可模擬寫入失敗 → WRITE_FAILED，且失敗時不寫入任何儲存格；下一次可重試成功', async () => {
    const gw = makeGateway();
    gw.failNextWrite();
    await expect(gw.writeCells(URL1, [{ gid: 0, cell: 'C2', value: 'a' }])).rejects.toMatchObject({
      code: 'WRITE_FAILED',
    });
    expect((await gw.read(URL1))[0]!.values[1]![2]).toBe('（1）');
    await gw.writeCells(URL1, [{ gid: 0, cell: 'C2', value: 'a' }]);
    expect((await gw.read(URL1))[0]!.values[1]![2]).toBe('a');
  });

  it('重複寫入相同內容是冪等的（結果與寫一次相同）', async () => {
    const gw = makeGateway();
    const w = [{ gid: 0, cell: 'C2', value: 'a' }];
    await gw.writeCells(URL1, w);
    const once = JSON.stringify(await gw.read(URL1));
    await gw.writeCells(URL1, w);
    expect(JSON.stringify(await gw.read(URL1))).toBe(once);
  });

  it('整批寫入中任何一筆無效，整批失敗且表格保持不變、不記錄寫入（無部分寫入）', async () => {
    const gw = makeGateway();
    const before = JSON.stringify(await gw.read(URL1));

    // 第一筆有效、第二筆地址無效
    await expect(
      gw.writeCells(URL1, [
        { gid: 0, cell: 'A1', value: 'changed' },
        { gid: 0, cell: 'INVALID', value: 'x' },
      ]),
    ).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    expect(JSON.stringify(await gw.read(URL1))).toBe(before);
    expect(gw.writes).toEqual([]);

    // 第一筆有效、第二筆工作表不存在
    await expect(
      gw.writeCells(URL1, [
        { gid: 0, cell: 'A1', value: 'changed' },
        { gid: 99, cell: 'A1', value: 'x' },
      ]),
    ).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    expect(JSON.stringify(await gw.read(URL1))).toBe(before);
    expect(gw.writes).toEqual([]);
  });

  it('寫入不存在的工作表 gid → WRITE_FAILED', async () => {
    const gw = makeGateway();
    await expect(gw.writeCells(URL1, [{ gid: 99, cell: 'A1', value: 'x' }])).rejects.toMatchObject({
      code: 'WRITE_FAILED',
    });
  });
});
