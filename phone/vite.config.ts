import {defineConfig} from 'vite';

// Gera phone/dist: um index.html + um .js + um .css. A TV serve esses arquivos de dentro do
// pacote (/pkg/assets/www), e o servidor de desenvolvimento serve de phone/dist.
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2019', // celulares mais antigos
    assetsInlineLimit: 0,
    rollupOptions: {output: {entryFileNames: 'app.js', assetFileNames: 'app.[ext]'}},
  },
});
