#!/usr/bin/env node
// Copies site/public to site/dist, builds the share link page's script into it (extension/src/viewer:
// run `pnpm install` in extension/ first) and deploys lens.sirv.studio. `--dry-run` does not deploy.
//   node site/deploy.mjs [--dry-run]
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const site = import.meta.dirname;
rmSync(join(site, 'dist'), { recursive: true, force: true });
cpSync(join(site, 'public'), join(site, 'dist'), { recursive: true });
const extension = join(site, '../extension');
// The public demo and its download come from the same local fixture export. No share link or expiry.
const fromExtension = createRequire(join(extension, 'package.json'));
const { unzipSync } = fromExtension('fflate');
const zip = readFileSync(join(site, '../examples/checkout/checkout.zip'));
const entries = Object.entries(unzipSync(zip));
const read = (name) => Buffer.from(entries.find(([path]) => path.endsWith('/' + name))[1]);
const files = {};
for (const [name, contentType, encoding] of [
  ['capture-1.lens.json', 'application/json', 'utf8'],
  ['capture-1.rrweb.json', 'application/json', 'utf8'],
  ['capture-1.png', 'image/png', 'base64'],
  ['capture-1.spec.ts', 'text/typescript', 'utf8'],
]) files[name] = { contentType, encoding, body: read(name).toString(encoding) };
writeFileSync(join(site, 'dist/assets/checkout.zip'), zip);
writeFileSync(join(site, 'dist/assets/checkout.json'), JSON.stringify({ v: 1, review: JSON.parse(read('review.json')), files }));
// pnpm exposes Vite to WXT, but does not always link it in the extension's .bin directory.
const fromWxt = createRequire(fromExtension.resolve('wxt'));
const vite = join(dirname(fromWxt.resolve('vite/package.json')), fromWxt('vite/package.json').bin.vite);
execFileSync(process.execPath, [vite, 'build', '--config', join(extension, 'viewer.vite.config.ts')], { cwd: extension, stdio: 'inherit' });
if (!process.argv.includes('--dry-run')) {
  execFileSync('npx', ['wrangler', 'deploy', '--config', join(site, 'wrangler.jsonc')], { stdio: 'inherit' });
}
