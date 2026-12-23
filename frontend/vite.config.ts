import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const API = process.env.GEOHEAT_API ?? 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Leaflet 1.9 no declara su build ESM; leaflet.heat la necesita para compartir la misma instancia.
  resolve: { alias: [{ find: /^leaflet$/, replacement: 'leaflet/dist/leaflet-src.esm.js' }] },
  server: { port: 5173, strictPort: true, proxy: { '/api': API } },
  preview: { port: 4173, proxy: { '/api': API } },
  build: {
    // echarts/core + zrender con bar/line/pie/scatter rondan 567 KB en bruto (~192 KB gzip) y solo los descargan
    // Tablero, Simulador y Supervisión. El límite se ajusta a ese chunk; cualquier otro que crezca sigue avisando.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Chunk propio para la librería de gráficas: no se vuelve a descargar cuando cambia el código de la app.
        codeSplitting: { groups: [{ name: 'echarts', test: /node_modules[\\/](echarts|zrender)[\\/]/ }] },
      },
    },
  },
})
