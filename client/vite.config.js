// Vite build config. `--host` in the dev script lets phones on your Wi-Fi open the dev server.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
});
