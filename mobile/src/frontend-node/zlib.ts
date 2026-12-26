/** Node's `zlib.inflateRawSync` (frontend/lib/server/flaTimeline.ts reads .fla files with it), on the phone. */
import { Buffer } from 'buffer';
import { inflateSync } from 'fflate';

export function inflateRawSync(data: Uint8Array): Buffer {
  return Buffer.from(inflateSync(data));
}

export default { inflateRawSync };
