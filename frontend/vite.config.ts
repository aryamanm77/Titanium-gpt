import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [resolve('..')] }, proxy: { '/api': 'http://127.0.0.1:8080' } },
  build: { target: 'es2022', license: { fileName: 'THIRD_PARTY_LICENSES.md' } },
})
