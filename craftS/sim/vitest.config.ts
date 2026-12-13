// 自動で遊ばせて数値を出すための設定（npm run sim）。ふつうのテスト（npm test）には入らない。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['sim/**/*.sim.ts'],
    testTimeout: 30 * 60 * 1000,
  },
});
