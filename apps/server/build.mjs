import { build } from 'esbuild';

// Only our own shared package is bundled. npm packages stay external because
// argon2 ships native binaries and pino loads worker files at runtime.
await build({
  entryPoints: ['src/index.ts', 'src/db/cli.ts'],
  outbase: 'src',
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  packages: 'external',
  alias: { '@krikbuzz/shared': '../../packages/shared/src/index.ts' },
});
