import { defineConfig } from 'vite';

// Reine Browser-App (kein eigener Server). base './' -> laeuft in jedem Unterordner,
// z. B. auf GitHub Pages unter https://<name>.github.io/wave-breakers/
export default defineConfig({
  root: 'client',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
  server: { port: 5173, host: true },
  preview: { port: 4173, host: true },
});
