import { defineConfig } from 'vite';

export default defineConfig({
  // JSX settings come from tsconfig.json.
  // Inlined fonts would be data: URLs, which the Content-Security-Policy blocks.
  build: { target: ['es2022', 'safari16.4'], assetsInlineLimit: 0 },
});
