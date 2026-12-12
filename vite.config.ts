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
        main: 'index.html',
        overlay: 'overlay.html',
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
} as any);
