import { fileURLToPath, URL } from 'node:url'
import { createRequire } from 'node:module'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const require = createRequire(import.meta.url)
const lottieRequire = createRequire(require.resolve('lottie-react'))

export default defineConfig({
  plugins: [react(), tailwindcss()],

  resolve: {
    alias: [
      { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
      // The 2.4.1 browser entry is UMD. Use its ESM entry for a React component default export.
      { find: /^lottie-react$/, replacement: require.resolve('lottie-react/build/index.es.js') },
      // The local lane uses only SVG shapes. Exclude the full renderer's expression evaluator.
      { find: /^lottie-web$/, replacement: lottieRequire.resolve('lottie-web/build/player/lottie_light.js') },
    ],
  },

  server: {
    port: 5173,
    strictPort: true,
  },
})
