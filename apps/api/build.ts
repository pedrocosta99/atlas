import { build } from 'esbuild';

// Junta a API, os packages do Atlas e as dependências em um arquivo só.
// Assim a imagem de produção não precisa de node_modules.
await build({
  entryPoints: ['src/server.ts'],
  outfile: 'dist/server.js',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  sourcemap: true,
  // Opcional do "pg", que funciona sem ele.
  external: ['pg-native'],
  // Dependências antigas ainda usam require(), que não existe em módulos ES.
  banner: {
    js: "import { createRequire as nodeRequire } from 'node:module'; const require = nodeRequire(import.meta.url);",
  },
});
