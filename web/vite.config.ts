import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      'xlayer-pqc/ml-dsa': path.resolve(__dirname, '../packages/xlayer-pqc/ml-dsa/index.js'),
      'xlayer-pqc/slh-dsa': path.resolve(__dirname, '../packages/xlayer-pqc/slh-dsa/index.js'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
