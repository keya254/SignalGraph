import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Forge serves Custom UI assets from its own origin; `crossorigin` on the module
// script can trigger a CORS failure that leaves the panel blank. Strip it.
const stripCrossorigin = {
  name: 'strip-crossorigin',
  transformIndexHtml(html) {
    return html.replace(/\s+crossorigin(="[^"]*")?/g, '');
  },
};

// Builds the Custom UI Incident Explorer into app/build/explorer, which the
// Forge manifest references as the `explorer` resource (Custom UI needs an
// index.html + bundled assets in the resource directory).
export default defineConfig({
  root: 'src/frontend/explorer',
  base: './',
  plugins: [react(), stripCrossorigin],
  build: {
    outDir: '../../../build/explorer',
    emptyOutDir: true,
  },
});
