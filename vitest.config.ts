import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      // 与 tsconfig 的 @/* 路径保持一致，让测试能直接导入生产模块
      '@': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
})
