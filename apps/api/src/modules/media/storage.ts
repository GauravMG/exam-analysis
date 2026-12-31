import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';

/** Storage abstraction (PRD §32). MVP: local disk. Swap for an S3-compatible driver in production. */
export interface StorageDriver {
  put(key: string, data: Buffer): Promise<void>;
  localPath(key: string): string | null;
  remove(key: string): Promise<void>;
}

export const localStorage: StorageDriver = {
  async put(key, data) {
    const p = path.join(env.uploadDir, key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data, { flag: 'wx' });
  },
  localPath(key) {
    const p = path.resolve(env.uploadDir, key);
    if (!p.startsWith(env.uploadDir)) return null; // path traversal guard
    return p;
  },
  async remove(key) {
    const p = path.resolve(env.uploadDir, key);
    if (p.startsWith(env.uploadDir)) await fs.rm(p, { force: true });
  },
};

export const storage: StorageDriver = localStorage;
