import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const PUBLIC_FILES = ['/icon.svg', '/icons/192.png', '/icons/512.png', '/icons/maskable.png', '/icons/apple.png', '/manifest.webmanifest'];

/** Writes sw.js with the exact list of files of this build, and a version that changes with them. */
function serviceWorker(): Plugin {
  return {
    name: 'krikbuzz-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => f.startsWith('assets/')).sort();
      const source = readFileSync(new URL('src/sw.js', import.meta.url), 'utf8');
      const files = ['/', ...PUBLIC_FILES, ...built.map((f) => `/${f}`)];
      const version = createHash('sha256').update(files.join() + source).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: source.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files)),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  server: {
    // Same-origin in development too, so the client never needs a server URL.
    proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } },
  },
});
