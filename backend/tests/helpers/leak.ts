// 資料隔離測試的共用輔助：遍歷回應或事件物件的「所有欄位」，找出不該出現的鍵或字串。

/** 遞迴收集物件中所有的鍵名。 */
export function allKeys(value: unknown, acc = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const v of value) allKeys(v, acc);
  } else if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      acc.add(k);
      allKeys(v, acc);
    }
  }
  return acc;
}

/** 學生端任何回應都不得出現的鍵（順位、序號、他組識別、伺服器時間）。 */
export const STUDENT_FORBIDDEN_KEYS = ['rank', 'seq', 'receivedAt'];

export function expectNoKeys(value: unknown, keys: string[]): string[] {
  const found = allKeys(value);
  return keys.filter((k) => found.has(k));
}
