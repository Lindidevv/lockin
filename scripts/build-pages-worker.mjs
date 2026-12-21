import { build } from 'esbuild';

await build({
  entryPoints: ['src/server/index.ts'],
  outfile: 'dist/client/_worker.js',
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  conditions: ['workerd', 'worker', 'browser', 'module', 'import'],
  mainFields: ['module', 'main'],
  external: ['node:*'],
  minify: true,
});

console.log('Bundled dist/client/_worker.js');
