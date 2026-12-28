import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Em dev, o navegador só conhece a porta 8080 (a registrada no Google) e o Vite
// repassa a API para a 8081. Em produção, a própria API serve o build.
const api = 'http://localhost:8081';

export default defineConfig({
  plugins: [react()],
  // A CSP só aceita arquivos do próprio Atlas, então nada pode ir embutido no CSS.
  build: { assetsInlineLimit: 0 },
  server: {
    port: 8080,
    strictPort: true,
    proxy: { '/api': api, '/health': api },
  },
  test: { environment: 'jsdom' },
});
