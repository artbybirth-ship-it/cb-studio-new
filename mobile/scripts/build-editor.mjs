#!/usr/bin/env node
/**
 * npm run build:editor
 *
 * Builds the phone copy of the desktop editor and packs it into assets/editor/editor.zip, which the app carries and
 * unpacks on the phone (src/editor/editor-files.ts). Run it after changing the editor (frontend/) and before a build.
 *
 * The build runs in a copy of frontend/ (~/.cache/cb-studio/editor-build/frontend, or $CB_EDITOR_BUILD_DIR), never in
 * frontend/ itself: a Next.js build rewrites .next/ and next-env.d.ts, which would disturb the desktop app's own build
 * there. The copy is outside mobile/ too, so Next.js does not take mobile/package-lock.json for its project root.
 *   1. copy frontend/ sources into the copy (its node_modules is kept and reinstalled only when package-lock.json changes)
 *   2. CB_TARGET=mobile next build: only the *.mobile.tsx pages, as static files (frontend/next.config.ts)
 *   3. add /vendor/createjs (on the desktop app a server route, frontend/app/vendor/createjs/route.ts)
 *   4. zip it, and write assets/editor/editor-version.json so phones unpack a new editor only when it changed
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const frontend = path.resolve(mobile, '..', 'frontend');
const work = process.env.CB_EDITOR_BUILD_DIR || path.join(os.homedir(), '.cache', 'cb-studio', 'editor-build');
const copy = path.join(work, 'frontend');
const out = path.join(copy, '.next-mobile');
const target = path.join(mobile, 'assets', 'editor');

// Folders of frontend/ the phone build does not need (build output, the desktop app's Electron shell).
const SKIP = new Set(['node_modules', '.next', '.next-mobile', 'out', 'dist', 'electron', 'tsconfig.tsbuildinfo']);

const step = (text) => console.log(`\n› ${text}`);
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// 1. Copy the sources.
step(`Copying ${path.relative(mobile, frontend)} into ${copy}`);
mkdirSync(copy, { recursive: true });
for (const name of readdirSync(copy)) if (name !== 'node_modules') rmSync(path.join(copy, name), { recursive: true, force: true });
for (const name of readdirSync(frontend)) {
  if (SKIP.has(name)) continue;
  cpSync(path.join(frontend, name), path.join(copy, name), { recursive: true });
}
// Auto Lip Sync needs the desktop app's server: its 18 MB are not carried by the phone.
rmSync(path.join(copy, 'public', 'vendor', 'lipsync'), { recursive: true, force: true });

const lockHash = sha256(readFileSync(path.join(copy, 'package-lock.json')));
const lockStamp = path.join(work, '.package-lock.sha256');
if (!existsSync(path.join(copy, 'node_modules', '.bin', 'next')) || !existsSync(lockStamp) || readFileSync(lockStamp, 'utf8') !== lockHash) {
  step('Installing the editor’s packages (first time, or package-lock.json changed)');
  execFileSync('npm', ['ci', '--no-audit', '--no-fund'], {
    cwd: copy,
    stdio: 'inherit',
    // The phone build never runs Electron: do not download it.
    env: { ...process.env, ELECTRON_SKIP_BINARY_DOWNLOAD: '1' },
  });
  writeFileSync(lockStamp, lockHash);
}

// 2. Build.
step('Building the editor for the phone (CB_TARGET=mobile)');
rmSync(out, { recursive: true, force: true });
execFileSync(path.join(copy, 'node_modules', '.bin', 'next'), ['build'], {
  cwd: copy,
  stdio: 'inherit',
  env: { ...process.env, CB_TARGET: 'mobile', NEXT_TELEMETRY_DISABLED: '1' },
});
if (!existsSync(path.join(out, 'm', 'editor', 'index.html'))) throw new Error('The build has no m/editor/index.html');

// 3. /vendor/createjs: the four CreateJS libraries in one script, as the desktop route serves them.
const createjs = ['easeljs', 'tweenjs', 'preloadjs', 'soundjs']
  .map((name) => readFileSync(path.join(copy, 'node_modules', name, 'lib', `${name}.min.js`), 'utf8'))
  .join('\n;\n');
mkdirSync(path.join(out, 'vendor'), { recursive: true });
writeFileSync(path.join(out, 'vendor', 'createjs'), createjs);

// 4. Zip.
step(`Packing ${path.relative(mobile, path.join(target, 'editor.zip'))}`);
const files = {};
const walk = (dir) => {
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else files[path.relative(out, full).split(path.sep).join('/')] = new Uint8Array(readFileSync(full));
  }
};
walk(out);
const hash = createHash('sha256');
for (const [name, bytes] of Object.entries(files)) hash.update(name).update(bytes);
const version = hash.digest('hex').slice(0, 16);

mkdirSync(target, { recursive: true });
const zip = zipSync(files, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') });
writeFileSync(path.join(target, 'editor.zip'), zip);
writeFileSync(path.join(target, 'editor-version.json'), `${JSON.stringify({ version, builtAt: new Date().toISOString() }, null, 2)}\n`);

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const total = Object.values(files).reduce((sum, bytes) => sum + bytes.length, 0);
console.log(`\n✓ Editor ${version}: ${Object.keys(files).length} files, ${mb(total)} → editor.zip ${mb(zip.length)}`);
