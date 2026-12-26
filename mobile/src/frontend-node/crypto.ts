/** Node's `crypto`, the parts the desktop character importer uses (createHash("sha256"), randomUUID), on the phone. */
import { sha256 } from '@noble/hashes/sha2.js';
import { Buffer } from 'buffer';
import * as ExpoCrypto from 'expo-crypto';

type Input = string | Uint8Array;

class Hash {
  private hash = sha256.create();

  update(data: Input) {
    this.hash.update(typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
    return this;
  }

  digest(): Buffer;
  digest(encoding: 'hex' | 'base64'): string;
  digest(encoding?: 'hex' | 'base64'): Buffer | string {
    const bytes = Buffer.from(this.hash.digest());
    return encoding ? bytes.toString(encoding) : bytes;
  }
}

export function createHash(algorithm: string): Hash {
  if (algorithm.toLowerCase() !== 'sha256') throw new Error(`Hash ${algorithm} is not available on the phone`);
  return new Hash();
}

export const randomUUID = () => ExpoCrypto.randomUUID();

export default { createHash, randomUUID };
