import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const crossOriginHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/local-video-editor/' : '/',
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
  worker: {
    format: 'es',
  },
  server: {
    host: true,
    port: 5188,
    strictPort: true,
    headers: crossOriginHeaders,
  },
  preview: {
    host: true,
    port: 5188,
    strictPort: true,
    headers: crossOriginHeaders,
  },
});
