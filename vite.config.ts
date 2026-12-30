import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('prism-react')) return 'syntax'
          if (id.includes('node_modules'))
            return id.includes('react-dom') || id.includes('react-router') ? 'react' : 'vendor'
        },
      },
    },
  },
})
