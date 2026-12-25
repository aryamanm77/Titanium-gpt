import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
// Keep every deployed asset below Cloudflare Pages' 25 MiB limit.
const publicDir = 'node_modules/.titanium'
const core = 'node_modules/@ffmpeg/core/dist/esm/ffmpeg-core'
const wasm = readFileSync(core + '.wasm')
mkdirSync(publicDir, { recursive: true })
copyFileSync(core + '.js', publicDir + '/ffmpeg-core.js')
writeFileSync(publicDir + '/core-0.bin', wasm.subarray(0, 16000000))
writeFileSync(publicDir + '/core-1.bin', wasm.subarray(16000000))
export default defineConfig({
  publicDir,
  base: './',
  plugins: [react()],
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/core', '@jsquash/avif'] },
  worker: { format: 'es' },
  build: { target: 'es2022', license: { fileName: 'THIRD_PARTY_LICENSES.md' } },
})
