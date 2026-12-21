#!/usr/bin/env node
// Regenerate docs/catalog.v1.json from the built zip (scripts/share.mjs).
// Host docs/catalog.v1.json (e.g. GitHub Pages) and add that URL as a
// source in BridgeThing Desktop to publish. The zip itself is committed
// under docs/ so the catalog download URL is a plain raw file.
// Usage: node scripts/release.mjs [--url-base https://<user>.github.io/<repo>]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(repoDir, 'webpage', 'public', 'manifest.json'), 'utf8'));
const name = (manifest.name || 'Codex Usage').replace(/[^a-z0-9._-]+/gi, '-').toLowerCase();
const version = manifest.version || '0.0.0';
const zipName = `${name}-v${version}.zip`;

const urlBaseArg = process.argv.indexOf('--url-base');
const urlBase = (urlBaseArg > -1 ? process.argv[urlBaseArg + 1] : '').replace(/\/$/, '');
if (!urlBase) {
  console.error('pass --url-base https://<user>.github.io/<repo> (the base URL where docs/ is hosted)');
  process.exit(1);
}

const zipPath = join(repoDir, 'docs', zipName);
if (!existsSync(zipPath)) {
  console.error(`missing ${zipPath} — run `, '`npm run share` first, then copy the zip into docs/');
  process.exit(1);
}
const bytes = readFileSync(zipPath);
const sha256 = createHash('sha256').update(bytes).digest('hex');
const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

const existing = existsSync(join(repoDir, 'docs', 'catalog.v1.json'))
  ? JSON.parse(readFileSync(join(repoDir, 'docs', 'catalog.v1.json'), 'utf8')) : null;
const appEntry = existing?.apps?.find((a) => a.id === manifest.id);
const versions = appEntry?.versions ?? [];
const entry = {
  version,
  released_at: now,
  // Pages source is the docs/ folder, so its contents are served at the
  // site root — URLs are root-relative, NOT under /docs/.
  download: {
    url: `${urlBase}/${zipName}`,
    size: bytes.length,
    sha256,
  },
  permissions: manifest.permissions ?? [],
  min_libbridgething_version: '0.8.0',
  changelog: 'Codex rate limits and local token usage from ~/.codex rollout files. Needs the Mac daemon from the repo.',
};
const existingIdx = versions.findIndex((v) => v.version === version);
if (existingIdx >= 0) versions[existingIdx] = entry; // re-release: replace, don't keep a stale URL
else versions.unshift(entry);

const catalog = {
  schema: 'catalog.v1',
  updated_at: now,
  repo: {
    name: 'codex-usage',
    description: 'Codex rate limits and local token usage on a Spotify Car Thing.',
    homepage: urlBase,
    icon: `${urlBase}/icon.svg`,
  },
  apps: [{
    id: manifest.id,
    name: manifest.name,
    description: manifest.description,
    author: 'Scott Balentine',
    icon: `${urlBase}/icon.svg`,
    homepage: urlBase,
    source: urlBase,
    versions,
  }],
  recommended_sources: [],
};
writeFileSync(join(repoDir, 'docs', 'catalog.v1.json'), JSON.stringify(catalog, null, 2) + '\n');
console.log(`wrote docs/catalog.v1.json — ${zipName} sha256 ${sha256.slice(0, 12)}… (${bytes.length} bytes)`);
console.log(`add this source in BridgeThing Desktop: ${urlBase}/catalog.v1.json`);
