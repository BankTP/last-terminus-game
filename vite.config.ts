import { defineConfig } from 'vite';

// Relative base so the built demo works from any static host or sub-path.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1000 },
});
