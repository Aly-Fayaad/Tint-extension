import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { copyFileSync, existsSync, mkdirSync, cpSync } from 'node:fs';

function copyExtensionAssets() {
  return {
    name: 'copy-extension-assets',
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      mkdirSync(distDir, { recursive: true });
      copyFileSync(resolve(__dirname, 'src/manifest.json'), resolve(distDir, 'manifest.json'));
      const iconsSrc = resolve(__dirname, 'public/icons');
      const iconsDist = resolve(distDir, 'icons');
      if (existsSync(iconsSrc)) {
        cpSync(iconsSrc, iconsDist, { recursive: true });
      }
    },
  };
}

export default defineConfig({
  root: resolve(__dirname, 'src'),
  base: './',
  publicDir: false,
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    minify: 'esbuild',
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/popup/index.html'),
        options: resolve(__dirname, 'src/options/index.html'),
        'service-worker': resolve(__dirname, 'src/background/service-worker.ts'),
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'service-worker') {
            return 'background/service-worker.js';
          }
          return 'assets/[name]-[hash].js';
        },
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  plugins: [copyExtensionAssets()],
});
