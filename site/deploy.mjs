#!/usr/bin/env node
// Copies site/public to site/dist and deploys lens.sirv.studio. `--dry-run` copies only.
//   node site/deploy.mjs [--dry-run]
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const site = import.meta.dirname;
rmSync(join(site, 'dist'), { recursive: true, force: true });
cpSync(join(site, 'public'), join(site, 'dist'), { recursive: true });
if (!process.argv.includes('--dry-run')) {
  execFileSync('npx', ['wrangler', 'deploy', '--config', join(site, 'wrangler.jsonc')], { stdio: 'inherit' });
}
