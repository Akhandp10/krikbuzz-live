import { build } from 'esbuild';

// Everything goes into one file, except argon2, which is a native binary. Loading hundreds of
// small package files took most of a 27 second start on a host with a tenth of a CPU.
await build({
  entryPoints: ['src/index.ts', 'src/db/cli.ts'],
  outbase: 'src',
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external: ['@node-rs/argon2', 'pg-native'],
  alias: { '@krikbuzz/shared': '../../packages/shared/src/index.ts' },
  // Some packages are CommonJS and call require() for Node's own modules.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
});
