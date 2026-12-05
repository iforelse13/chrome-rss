import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import { resolve } from 'path';
import manifest from './manifest.json';

export default defineConfig({
  plugins: [
    react(),
    crx({ manifest }),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  test: {
    // reference/ 下是第三方参考项目（Feedbro、RSS-BOOK 等），
    // 它们自带测试但不属于本项目，不参与 pnpm test
    // .worktrees 是并行开发用的 git worktree，各自有完整源码与测试，
    // 不排除会把它们一起跑进来，干扰本仓库的测试结果
    exclude: ['**/node_modules/**', '**/dist/**', '**/reference/**', '**/.worktrees/**'],
    // jsdom 默认不启用 localStorage，而主题与语言偏好都存在里面，
    // 不开启会让相关测试在 import 阶段就崩在 localStorage.getItem 上
    // 补齐 jsdom 缺失的 localStorage（主题/语言偏好依赖它）
    setupFiles: ['./tests/setup/jsdom-storage.ts'],
  },
  build: {
    sourcemap: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
      },
    },
  },
});
