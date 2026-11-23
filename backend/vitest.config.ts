import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // 負載測試很重，只透過 `npm run test:load`（vitest.load.config.ts）執行。
    exclude: ['tests/load/**', 'node_modules/**'],
    // 每次測試開始前清空契約覆蓋紀錄（T015、T071）。
    globalSetup: ['tests/contract/global-setup.ts'],
  },
});
