import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    // In development the API runs on port 3000. Proxying /api through Vite keeps
    // the app and the API on one origin, so the session cookie just works.
    proxy: { '/api': 'http://localhost:3000' },
  },
})
