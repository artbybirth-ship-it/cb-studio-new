/**
 * The phone's stand-in for frontend/lib/server/zipExtract.ts (the desktop app runs /usr/bin/unzip; the phone has none).
 * Same limits and the same safety rules: no paths outside the folder, no zip bombs. A ZIP cannot carry symbolic links
 * through fflate, so there is nothing to check for those.
 */
import { File } from 'expo-file-system';
import { unzipSync } from 'fflate';

import { promises as fs } from './fs';

export const MAX_LIBRARY_BYTES = 500 * 1024 * 1024;
const MAX_EXTRACTED_BYTES = 1024 * 1024 * 1024;
const MAX_LIBRARY_FILES = 10000;

export function safeRelative(raw: string): string | null {
  const normalized = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0')) return null;
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length || parts.some((part) => part === '..')) return null;
  return parts.join('/');
}

/** Extract an uploaded library ZIP into `destination` (plain paths, as in Node), rejecting unsafe paths and zip bombs. */
export async function extractZipSafely(zipPath: string, destination: string): Promise<void> {
  const bytes = await new File('file:///', ...zipPath.split('/').filter(Boolean)).bytes();
  let files = 0;
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => {
        if (file.name.endsWith('/')) return false;
        files += 1;
        total += file.originalSize;
        if (files > MAX_LIBRARY_FILES) throw new Error(`Library ZIP has too many files (max ${MAX_LIBRARY_FILES})`);
        if (total > MAX_EXTRACTED_BYTES) throw new Error('Library ZIP is too large when extracted');
        return true;
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/Library ZIP/.test(message)) throw error;
    throw new Error('Invalid ZIP file');
  }

  for (const [name, data] of Object.entries(entries)) {
    const relative = safeRelative(name);
    if (!relative) throw new Error(`Unsafe path in ZIP: ${name}`);
    const target = `${destination.replace(/\/+$/, '')}/${relative}`;
    await fs.mkdir(target.slice(0, target.lastIndexOf('/')), { recursive: true });
    await fs.writeFile(target, data);
  }
}
