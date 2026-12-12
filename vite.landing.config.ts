import { defineConfig } from 'vite';

// Landing page (GitHub Pages). Built by .github/workflows/pages.yml.
export default defineConfig({
  root: 'landing',
  base: './',
  publicDir: 'public',
  build: { outDir: '../site', emptyOutDir: true, target: 'es2020' },
  server: { port: 1421, strictPort: true },
});
