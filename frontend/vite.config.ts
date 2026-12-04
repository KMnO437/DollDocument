import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    proxy: Object.fromEntries(['/api/', '/admin/', '/static/', '/media/'].map(path => [path, {
      target: process.env.DOLL_DEV_BACKEND || 'http://127.0.0.1:8000',
      changeOrigin: false, // Django compares the browser Origin to the forwarded Host for CSRF.
    }])),
  },
})
