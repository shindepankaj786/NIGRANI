import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: `http://localhost:${process.env.PORT || (process.platform === 'darwin' ? 5050 : 5000)}`,
        changeOrigin: true,
        secure: false,
      }
    }
  }
})
