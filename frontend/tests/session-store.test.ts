import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearIdentity, loadIdentity, saveIdentity, STORAGE_KEY } from '../src/api/session-store';

// T019：身分只存在該分頁的 sessionStorage，不用 localStorage，絕不存老師密碼。

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

const teacher = { code: 'ABC123', role: 'TEACHER' as const, token: 't-tok', groupNumber: null };
const student = { code: 'ABC123', role: 'STUDENT' as const, token: 's-tok', groupNumber: 3 };

describe('session-store', () => {
  it('存入後可讀回，且只寫入 sessionStorage', () => {
    expect(saveIdentity(student)).toBe(true);
    expect(loadIdentity()).toEqual(student);
    expect(localStorage.length).toBe(0);
  });

  it('只保存 code、role、token、groupNumber，多餘欄位（如密碼）不會寫入', () => {
    saveIdentity({ ...teacher, password: 'secret1' } as typeof teacher);
    const raw = sessionStorage.getItem(STORAGE_KEY)!;
    expect(raw).not.toContain('secret1');
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['code', 'groupNumber', 'role', 'token']);
  });

  it('clearIdentity 後讀不到', () => {
    saveIdentity(teacher);
    clearIdentity();
    expect(loadIdentity()).toBeNull();
  });

  it.each([
    ['不是 JSON', '{oops'],
    ['角色不明', JSON.stringify({ ...teacher, role: 'ADMIN' })],
    ['學生缺組別', JSON.stringify({ ...student, groupNumber: null })],
    ['老師帶組別', JSON.stringify({ ...teacher, groupNumber: 2 })],
    ['token 空白', JSON.stringify({ ...teacher, token: '' })],
  ])('內容損壞（%s）時視為無身分並清除', (_label, raw) => {
    sessionStorage.setItem(STORAGE_KEY, raw);
    expect(loadIdentity()).toBeNull();
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('sessionStorage 無法使用時不拋錯：存入回 false、讀取回 null', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(saveIdentity(teacher)).toBe(false);
    expect(loadIdentity()).toBeNull();
    expect(() => clearIdentity()).not.toThrow();
  });
});
