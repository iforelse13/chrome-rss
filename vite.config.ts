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
