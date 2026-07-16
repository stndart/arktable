import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import path from 'node:path';

export default defineConfig({
  plugins: [svelte()],
  root: 'src/web',
  // Relative assets so runtime BASE_PATH changes do not require a rebuild
  base: './',
  build: {
    outDir: path.resolve('dist/web'),
    emptyOutDir: true,
  },
  server: {
    port: 5177,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/auth': 'http://127.0.0.1:3000',
      '/characters': 'http://127.0.0.1:3000',
      '/admin': 'http://127.0.0.1:3000',
      '/shared': 'http://127.0.0.1:3000',
    },
  },
});
