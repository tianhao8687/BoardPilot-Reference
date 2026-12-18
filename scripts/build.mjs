import {bundle,writeRecord,versionAt} from '../server/updates/release.mjs'
import { build } from 'esbuild'
import { copyFileSync, mkdirSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
await build({
  entryPoints: ['src/app.jsx'],
  bundle: true,
  outdir: 'dist',
  target: 'chrome112',
  minify: true,
  jsx: 'automatic',
  logLevel: 'info',
  legalComments: 'external',
  define: { 'process.env.BOARDPILOT_VERSION': JSON.stringify(versionAt(process.cwd())), 'process.env.NODE_ENV': '"production"' },
})
for (const item of ['index.html', 'logo.svg']) copyFileSync('src/' + item, 'dist/' + item)
writeRecord('dist/boardpilot.json',bundle())
