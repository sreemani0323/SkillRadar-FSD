/**
 * Builds for Vercel using its Build Output API: static files plus one bundled function.
 * Bundling here rather than letting Vercel compile api/*.ts means the exact file that ships
 * can be run and tested locally (tests/build.test.ts does that).
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { build as bundle } from 'esbuild'
import { build as vite } from 'vite'

const out = '.vercel/output'
const fn = `${out}/functions/api.func`
await rm(out, { recursive: true, force: true })
await Promise.all([
  vite({ configFile: 'vite.config.ts', logLevel: 'warn' }),
  bundle({
    entryPoints: ['server/node.ts'], outfile: `${fn}/index.mjs`, bundle: true, platform: 'node', target: 'node22', format: 'esm', minify: true,
    // PGlite is only for local development, and pg-native is an optional extra of pg.
    external: ['@electric-sql/pglite', 'pg-native'],
    banner: { js: "import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);" },
  }),
])
await mkdir(out, { recursive: true })
await cp('dist', `${out}/static`, { recursive: true })
await writeFile(`${fn}/.vc-config.json`, JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 15 }))

const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
await writeFile(`${out}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: '/(.*)', headers: { 'content-security-policy': csp, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'strict-transport-security': 'max-age=63072000' }, continue: true },
    { src: '/assets/(.*)', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/api(?:/.*)?', dest: '/api' },
    { handle: 'filesystem' },
    { src: '/(?!assets/).*', dest: '/index.html' },
  ],
}, null, 2))
console.log(`Built ${out}`)
