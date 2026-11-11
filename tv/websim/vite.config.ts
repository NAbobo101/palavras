import path from 'node:path';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

// Simulador da TV: o mesmo tv/src com react-native trocado por react-native-web.
// Uso (na raiz): npm run dev  (devhost)  e  npm run tv:sim  -> http://127.0.0.1:5174/
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  resolve: {
    alias: [{find: /^react-native$/, replacement: 'react-native-web'}],
    extensions: ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.js', '.json'],
  },
  define: {
    __DEV__: 'true',
    global: 'globalThis',
  },
  server: {
    port: 5174,
    strictPort: true,
    host: '127.0.0.1',
    fs: {allow: [path.resolve(import.meta.dirname, '..', '..')]},
  },
});
