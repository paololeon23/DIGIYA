import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { digiyaLanApi } from './server/digiyaPlugin.js';

export default defineConfig({
  plugins: [react(), tailwindcss(), digiyaLanApi()],
  server: {
    port: 5173,
    host: true,
  },
});
