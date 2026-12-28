import { defineConfig } from 'vite';

// Client liegt in client/, gebaut wird nach dist/ (wird vom Node-Server ausgeliefert).
// Im Dev-Modus leitet Vite die WebSocket-Verbindung an den Spielserver (Port 3000) weiter.
export default defineConfig({
  root: 'client',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: {
    port: 5173,
    host: true,
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
});
