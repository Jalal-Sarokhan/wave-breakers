import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Reine Browser-App (kein eigener Server). base './' -> laeuft in jedem Unterordner,
// z. B. auf GitHub Pages unter https://<name>.github.io/wave-breakers/
export default defineConfig({
  root: 'client',
  base: './',
  // ez-tree direkt aus dem Quellcode: Texturen werden dann als normale Dateien gebuendelt
  resolve: {
    alias: { 'ez-tree-src': fileURLToPath(new URL('./node_modules/@dgreenheck/ez-tree/src/lib/index.js', import.meta.url)) },
  },
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500, target: 'es2022' },
  worker: { format: 'es' },
  server: { port: 5173, host: true },
  preview: { port: 4173, host: true },
});
