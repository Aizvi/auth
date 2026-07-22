import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/node.ts',
    'index.bun': 'src/bun.ts',
  },
  format: ['cjs', 'esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  external: ['bun:sqlite'],
  outExtension({ format }) {
    return { js: format === 'cjs' ? '.cjs' : '.mjs' };
  },
});
