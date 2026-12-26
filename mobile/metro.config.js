// Learn more: https://docs.expo.dev/guides/customizing-metro/
const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The editor travels inside the app as assets/editor/editor.zip (scripts/build-editor.mjs).
config.resolver.assetExts.push('zip');

/*
 * The desktop app's character importer runs on the phone as it is (src/editor/character-library.ts), straight from
 * frontend/, without a copy. App code imports it as "@frontend/...". Inside frontend files:
 *   - "@/..." means frontend/..., as in frontend/tsconfig.json (in the app it means mobile/src/...);
 *   - Node's fs, path, crypto and zlib, and the desktop app's local store and unzip, are the phone's (src/frontend-node/).
 * EAS uploads only mobile/. There, the files come from frontend-copy/ (scripts/copy-frontend.mjs).
 */
const realFrontend = path.resolve(__dirname, '..', 'frontend');
const frontend = fs.existsSync(realFrontend) ? realFrontend : path.resolve(__dirname, 'frontend-copy');
const phone = path.resolve(__dirname, 'src', 'frontend-node');
const PHONE_MODULES = {
  fs: 'fs.ts',
  'fs/promises': 'fs.ts',
  path: 'path.ts',
  crypto: 'crypto.ts',
  zlib: 'zlib.ts',
  // The same modules by their "node:" names (frontend/lib/server/memory.ts imports node:fs and node:path).
  'node:fs': 'fs.ts',
  'node:fs/promises': 'fs.ts',
  'node:path': 'path.ts',
  'node:crypto': 'crypto.ts',
  'node:zlib': 'zlib.ts',
  '@/lib/server/localStore': 'localStore.ts',
  '@/lib/server/zipExtract': 'zipExtract.ts',
};

// frontend-copy/ is inside the app's folder, which Metro watches already.
if (frontend === realFrontend) config.watchFolders = [...(config.watchFolders ?? []), frontend];
// Packages imported by frontend files come from the app's node_modules (frontend/ may have none installed).
config.resolver.nodeModulesPaths = [...(config.resolver.nodeModulesPaths ?? []), path.resolve(__dirname, 'node_modules')];

const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const next = (name) => (upstreamResolve ? upstreamResolve(context, name, platform) : context.resolveRequest(context, name, platform));
  if (moduleName.startsWith('@frontend/')) return next(path.join(frontend, moduleName.slice('@frontend/'.length)));
  if (context.originModulePath.startsWith(frontend + path.sep)) {
    if (PHONE_MODULES[moduleName]) return { type: 'sourceFile', filePath: path.join(phone, PHONE_MODULES[moduleName]) };
    if (moduleName.startsWith('@/')) return next(path.join(frontend, moduleName.slice(2)));
  }
  return next(moduleName);
};

module.exports = config;
