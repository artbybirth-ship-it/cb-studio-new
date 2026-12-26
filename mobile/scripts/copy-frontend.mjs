#!/usr/bin/env node
/**
 * npm run copy:frontend
 *
 * Copies the few frontend/ files that the app's JavaScript uses (the character importer) into frontend-copy/, because
 * EAS uploads only mobile/ and builds the app's JavaScript in the cloud. metro.config.js uses the copy only when
 * ../frontend is missing, so on the Mac the app always runs the real files. Run it before a preview or production build.
 *
 * It starts from the "@frontend/..." imports in src/ and follows the imports of each file, so nothing else is uploaded.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const frontend = path.resolve(mobile, '..', 'frontend');
const target = path.join(mobile, 'frontend-copy');

// The phone has its own versions of these (PHONE_MODULES in metro.config.js).
const REPLACED = new Set(['@/lib/server/localStore', '@/lib/server/zipExtract']);

/** The modules a file imports. "import type" and "export type" are left out: they are gone from the built app. */
function importsOf(file) {
  const text = readFileSync(file, 'utf8');
  const found = [];
  for (const [, type, name] of text.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) if (!type) found.push(name);
  for (const [, name] of text.matchAll(/\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g)) found.push(name);
  return found;
}

function resolveFile(base, from) {
  for (const end of ['', '.ts', '.tsx', '.js', '.json', '/index.ts', '/index.tsx']) if (path.extname(base + end) && existsSync(base + end)) return base + end;
  throw new Error(`${path.relative(mobile, from)} imports ${path.relative(mobile, base)}, which was not found`);
}

const files = new Set();
function add(file) {
  if (files.has(file)) return;
  if (!file.startsWith(frontend + path.sep)) throw new Error(`${file} is outside frontend/`);
  files.add(file);
  for (const name of importsOf(file)) {
    if (REPLACED.has(name)) continue;
    if (name.startsWith('@/')) add(resolveFile(path.join(frontend, name.slice(2)), file));
    else if (name.startsWith('.')) add(resolveFile(path.resolve(path.dirname(file), name), file));
  }
}

for (const entry of readdirSync(path.join(mobile, 'src'), { recursive: true })) {
  if (!/\.tsx?$/.test(entry) || entry.endsWith('.d.ts')) continue;
  const file = path.join(mobile, 'src', entry);
  for (const name of importsOf(file)) if (name.startsWith('@frontend/')) add(resolveFile(path.join(frontend, name.slice('@frontend/'.length)), file));
}
if (!files.size) throw new Error('No "@frontend/..." imports found in src/');

rmSync(target, { recursive: true, force: true });
for (const file of [...files].sort()) {
  const to = path.join(target, path.relative(frontend, file));
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(file, to);
  console.log(`  ${path.relative(frontend, file)}`);
}
console.log(`✓ ${files.size} files copied into frontend-copy/`);
