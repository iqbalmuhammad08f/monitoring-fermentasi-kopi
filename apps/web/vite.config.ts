import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Frontend memakai base URL relatif (`/api`, `/ws`). Pada dev, Vite mem-proxy
// ke backend di port 3000, sehingga CORS tidak dipakai saat normal (SETUP §7.2).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
})
