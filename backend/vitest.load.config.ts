import { defineConfig } from 'vitest/config';

// 負載測試專用設定：只跑 tests/load，不納入預設的 `npm test`。
export default defineConfig({
  test: {
    include: ['tests/load/**/*.test.ts'],
  },
});
