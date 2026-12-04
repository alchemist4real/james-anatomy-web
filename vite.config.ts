import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('jszip') || id.includes('sql.js')) {
            return 'anki-export';
          }
          return undefined;
        },
      },
    },
  },
});
