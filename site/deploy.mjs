#!/usr/bin/env node
// Copies site/public to site/dist, builds the share link page's script into it (extension/src/viewer:
// run `pnpm install` in extension/ first) and deploys lens.sirv.studio. `--dry-run` does not deploy.
//   node site/deploy.mjs [--dry-run]
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const site = import.meta.dirname;
rmSync(join(site, 'dist'), { recursive: true, force: true });
cpSync(join(site, 'public'), join(site, 'dist'), { recursive: true });
const extension = join(site, '../extension');
execFileSync(join(extension, 'node_modules/.bin/vite'), ['build', '--config', join(extension, 'viewer.vite.config.ts')], { cwd: extension, stdio: 'inherit' });
if (!process.argv.includes('--dry-run')) {
  execFileSync('npx', ['wrangler', 'deploy', '--config', join(site, 'wrangler.jsonc')], { stdio: 'inherit' });
}
