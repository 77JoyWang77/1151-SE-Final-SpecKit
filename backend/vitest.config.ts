import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // 每次測試開始前清空契約覆蓋紀錄（T015、T071）。
    globalSetup: ['tests/contract/global-setup.ts'],
  },
});
