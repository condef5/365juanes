import solid from '@solidjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [solid(), tailwindcss()],
  optimizeDeps: { exclude: ['@ui-sdk/core'] },
  server: {
    port: 5174,
    host: true,
    proxy: { '/api': 'http://localhost:8787' },
  },
});
