// Bundle the API and its boot scripts into plain JavaScript for the runtime image.
// Workspace libs (@hedgerow/*) and npm packages are bundled in, so the runtime
// image needs no node_modules, no TypeScript tooling, and no source tree.
// Run from the repository root: node scripts/docker/build-api.mjs
// `nx serve api` runs the same build in watch mode (scripts/dev/serve-api.mjs).
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';

/**
 * esbuild ignores `emitDecoratorMetadata`, so a Nest class lost the types of
 * its constructor and handler parameters, and @nestjs/swagger, which reads
 * them, left every request body out of the spec. The API's own decorated
 * files are compiled by TypeScript instead, as tsconfig asks; everything else
 * is still esbuild's.
 */
const decoratorMetadata = {
  name: 'decorator-metadata',
  setup(build) {
    build.onLoad({ filter: /[\\/]apps[\\/]api[\\/]src[\\/].*\.ts$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      if (!/^\s*@\w/m.test(source)) return undefined;
      const { outputText } = ts.transpileModule(source, {
        fileName: path,
        compilerOptions: {
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          inlineSourceMap: true,
          inlineSources: true,
        },
      });
      return { contents: outputText, loader: 'js' };
    });
  },
};

/** The bundle's options, shared with the dev server. */
export const apiBuildOptions = {
  entryPoints: {
    main: 'apps/api/src/main.ts',
    'sync-cli': 'apps/api/src/plants/sync-cli.ts',
    'boot-env': 'apps/api/src/boot-env.ts',
    'wait-for-db': 'apps/api/src/wait-for-db.ts',
    'reset-link': 'apps/api/src/auth/reset-link-cli.ts',
  },
  outdir: 'dist/api-runtime',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  tsconfig: 'tsconfig.base.json',
  sourcemap: true,
  plugins: [decoratorMetadata],
  // Nest logs and error contexts use class names; keep them readable.
  keepNames: true,
  // Some packages are ES modules that build a `require` from `import.meta.url`
  // (@nestjs/swagger at load time). A CommonJS bundle has no `import.meta`, so
  // each file gets its own URL instead; without it the API crashed on start.
  define: { 'import.meta.url': 'importMetaUrl' },
  banner: { js: "const importMetaUrl = require('node:url').pathToFileURL(__filename).href;" },
  legalComments: 'linked',
  logLevel: 'info',
  // Optional modules that Nest and pg load only when the matching feature is
  // configured. They are not installed, and the lazy require is wrapped in
  // try/catch, so leaving them out of the bundle is safe.
  external: [
    '@nestjs/microservices',
    '@nestjs/microservices/*',
    '@nestjs/websockets',
    '@nestjs/websockets/*',
    '@fastify/static',
    'class-transformer',
    'class-transformer/*',
    'class-validator',
    'pg-native',
  ],
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await build(apiBuildOptions);
}
