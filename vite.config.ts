import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build works at any address, including a GitHub Pages project page.
  base: './',
  // The route worker and the map library's worker are ES modules.
  worker: { format: 'es' },
});
