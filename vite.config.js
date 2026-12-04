import { withNavigation } from './scripts/studio-navigation.mjs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  plugins: [
    { name: 'studio-navigation', transformIndexHtml: { order: 'pre', handler: html => withNavigation(html, 'workspace') } },
    viteSingleFile(),
  ],
  build: { target: 'es2022', reportCompressedSize: false },
});
