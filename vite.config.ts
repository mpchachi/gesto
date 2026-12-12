import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Two pages: the Settings/Onboarding window and the notch overlay.
export default defineConfig({
  base: './',
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: 'safari15',
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        overlay: resolve(__dirname, 'overlay.html'),
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
} as any);
