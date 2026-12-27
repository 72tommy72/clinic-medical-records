import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5205,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3105',
        changeOrigin: true,
      },
    },
  },
});
