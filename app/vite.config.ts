import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { fileURLToPath } from 'node:url';

const build = Number(process.env.BUILD_NUMBER) || 0; // 0: not a published build

export default defineConfig({
  base: './',
  define: { __BUILD__: String(build), __BUILT__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  plugins: [preact() as any, {
    name: 'version', // the Android app reads this from the pages to see whether there is a newer build
    generateBundle() { (this as any).emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) }); },
  }],
  resolve: { alias: { '@engine': fileURLToPath(new URL('../js', import.meta.url)) } },
  server: { port: 5174, strictPort: true, fs: { allow: ['..'] } },
  build: { chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'] },
});
