import { describe, expect, it } from 'vitest';
import {
  generateToken,
  hashPassword,
  hashToken,
  isStudent,
  isTeacher,
  validateTeacherPassword,
  verifyPassword,
} from '../../src/domain/access.js';

describe('validateTeacherPassword (FR-025)', () => {
  it('6–64 字元有效', () => {
    expect(validateTeacherPassword('123456').ok).toBe(true);
    expect(validateTeacherPassword('a'.repeat(64)).ok).toBe(true);
  });
  it('少於 6 或多於 64 字元無效', () => {
    expect(validateTeacherPassword('12345').ok).toBe(false);
    expect(validateTeacherPassword('a'.repeat(65)).ok).toBe(false);
  });
  it('全空白無效（即使長度足夠）', () => {
    expect(validateTeacherPassword('      ').ok).toBe(false);
    expect(validateTeacherPassword('\t\n 　 ').ok).toBe(false);
  });
  it('以 Unicode 字元計長度，不以 UTF-16 單位', () => {
    expect(validateTeacherPassword('\u{1F600}'.repeat(6)).ok).toBe(true);
    expect(validateTeacherPassword('\u{1F600}'.repeat(65)).ok).toBe(false);
    expect(validateTeacherPassword('\u{1F600}'.repeat(5)).ok).toBe(false);
  });
  it('非字串無效', () => {
    expect(validateTeacherPassword(123456 as unknown as string).ok).toBe(false);
    expect(validateTeacherPassword(undefined as unknown as string).ok).toBe(false);
  });
  it('無效時回傳可顯示的原因', () => {
    const r = validateTeacherPassword('12345');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
  });
});

describe('password hashing (FR-010, D6)', () => {
  it('雜湊不等於明文，且不含明文', async () => {
    const h = await hashPassword('secret-pass');
    expect(h).not.toBe('secret-pass');
    expect(h).not.toContain('secret-pass');
  });
  it('同一密碼每次雜湊結果不同（隨機 salt）', async () => {
    expect(await hashPassword('secret-pass')).not.toBe(await hashPassword('secret-pass'));
  });
  it('正確密碼驗證成功，錯誤密碼失敗', async () => {
    const h = await hashPassword('secret-pass');
    expect(await verifyPassword('secret-pass', h)).toBe(true);
    expect(await verifyPassword('secret-pasS', h)).toBe(false);
    expect(await verifyPassword('', h)).toBe(false);
  });
  it('格式損毀的儲存值驗證失敗而不拋錯', async () => {
    expect(await verifyPassword('x', 'garbage')).toBe(false);
    expect(await verifyPassword('x', '')).toBe(false);
  });
});

describe('token (D6)', () => {
  it('隨機 256 位元 token，每次不同，且為 URL 安全字元', () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it('只存 SHA-256：hash 為 64 位十六進位、不等於 token、決定性', () => {
    const t = generateToken();
    const h = hashToken(t);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(t);
    expect(hashToken(t)).toBe(h);
    expect(hashToken(generateToken())).not.toBe(h);
  });
});

describe('角色檢查', () => {
  it('isTeacher / isStudent', () => {
    expect(isTeacher({ sessionId: 1, role: 'TEACHER', groupNumber: null })).toBe(true);
    expect(isTeacher({ sessionId: 1, role: 'STUDENT', groupNumber: 2 })).toBe(false);
    expect(isStudent({ sessionId: 1, role: 'STUDENT', groupNumber: 2 })).toBe(true);
    expect(isStudent({ sessionId: 1, role: 'TEACHER', groupNumber: null })).toBe(false);
    expect(isTeacher(undefined)).toBe(false);
    expect(isStudent(undefined)).toBe(false);
  });
});
