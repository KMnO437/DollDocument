import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    proxy: Object.fromEntries(['/api/', '/admin/', '/static/', '/media/'].map(path => [path, 'http://127.0.0.1:8000'])),
  },
})
