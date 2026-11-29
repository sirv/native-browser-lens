// Builds the share link page's script and style (src/viewer) into the website: site/dist/assets/share.js
// and share.css. site/deploy.mjs runs it; the extension build does not.
import { resolve } from 'node:path';

// A plain object: vite comes with WXT and is not a package of its own here, so there is no import of it.
export default {
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
  publicDir: false,
  build: {
    outDir: resolve(import.meta.dirname, '../site/dist/assets'),
    emptyOutDir: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve(import.meta.dirname, 'src/viewer/main.ts'),
      output: { format: 'es', entryFileNames: 'share.js', assetFileNames: 'share[extname]', codeSplitting: false },
    },
  },
};
