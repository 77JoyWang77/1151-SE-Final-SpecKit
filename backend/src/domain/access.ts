import crypto from 'node:crypto';

// 老師密碼與身分（FR-010、FR-025、research D6）。
// 密碼以 scrypt＋隨機 salt 雜湊儲存，驗證用 timingSafeEqual；token 為隨機 256 位元，資料庫只存其 SHA-256。

export type Role = 'TEACHER' | 'STUDENT';

export interface AuthContext {
  sessionId: number;
  role: Role;
  groupNumber: number | null;
}

export type PasswordCheck = { ok: true } | { ok: false; message: string };

export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 64;

/** 有效條件：長度 6–64 個字元（以 Unicode 字元計），且不得僅由空白字元組成（FR-025）。 */
export function validateTeacherPassword(password: unknown): PasswordCheck {
  if (typeof password !== 'string') return { ok: false, message: '密碼必須是文字。' };
  const length = [...password].length;
  if (length < PASSWORD_MIN || length > PASSWORD_MAX) {
    return { ok: false, message: `密碼長度須為 ${PASSWORD_MIN} 至 ${PASSWORD_MAX} 個字元。` };
  }
  if (password.trim().length === 0) return { ok: false, message: '密碼不可僅由空白組成。' };
  return { ok: true };
}

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 } as const;

function scrypt(
  password: string,
  salt: Buffer,
  keylen: number,
  opts: crypto.ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** 回傳 `scrypt$N$r$p$salt$hash`（salt、hash 為 base64）；不含明文。 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
  });
  return [
    'scrypt',
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString('base64'),
    key.toString('base64'),
  ].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nStr, rStr, pStr, saltB64, hashB64] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const N = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);
  if (![N, r, p].every((x) => Number.isInteger(x) && x > 0)) return false;
  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(hashB64, 'base64');
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const actual = await scrypt(password, salt, expected.length, { N, r, p });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** 256 位元隨機 token（URL 安全 base64，43 字元）。 */
export function generateToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** 資料庫只存 token 的 SHA-256（十六進位）。 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function isTeacher(auth: AuthContext | undefined): boolean {
  return auth?.role === 'TEACHER';
}

export function isStudent(auth: AuthContext | undefined): boolean {
  return auth?.role === 'STUDENT';
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 6 碼活動代碼（避開易混淆字元），符合契約的 ^[A-Z0-9]{6}$。 */
export function generateSessionCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return out;
}
