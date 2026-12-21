#!/usr/bin/env node
// Build the webapp and zip webpage/dist into a local-install bundle.
// Install it in BridgeThing Desktop: Store → Install a local bundle.
// (No bun required — plain Node + fflate, unlike the generated push.ts.)
import { zipSync } from 'fflate';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(repoDir, 'webpage', 'dist');
const manifestPath = join(distDir, 'manifest.json');

if (!existsSync(manifestPath)) {
  console.error('no manifest.json at', manifestPath, '— run `npm run build` in webpage/ first');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const name = (manifest.name || 'codex-usage').replace(/[^a-z0-9._-]+/gi, '-').toLowerCase();
const version = manifest.version || '0.0.0';

const files = {};
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) walk(abs);
    else files[relative(distDir, abs)] = new Uint8Array(readFileSync(abs));
  }
}
walk(distDir);

const outPath = join(repoDir, `${name}-v${version}.zip`);
writeFileSync(outPath, zipSync(files, { level: 9 }));
console.log(`wrote ${relative(process.cwd(), outPath)} (${Object.keys(files).length} files)`);
console.log('Install: BridgeThing Desktop → Store → Install a local bundle, then run `npm install` (daemon + tunnel service).');
