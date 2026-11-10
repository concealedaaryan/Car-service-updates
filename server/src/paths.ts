import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// `here` is server/src while developing (tsx) and server/dist after build.
// Walk up until we find the server package root (the folder with package.json).
let serverRoot = here;
while (!fs.existsSync(path.join(serverRoot, 'package.json')) && serverRoot !== path.dirname(serverRoot)) {
  serverRoot = path.dirname(serverRoot);
}
export const SERVER_ROOT = serverRoot;

export function dataDir(): string {
  const dir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(SERVER_ROOT, 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function uploadsDir(): string {
  const dir = path.join(dataDir(), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function dbFile(): string {
  return process.env.DB_FILE ? path.resolve(process.env.DB_FILE) : path.join(dataDir(), 'studio.db');
}

/** Location of the built web app (web/dist), if it exists. */
export function webDistDir(): string | null {
  const candidates = [
    path.resolve(SERVER_ROOT, '..', 'web', 'dist'),
    path.resolve(SERVER_ROOT, '..', 'dist'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'index.html'))) return c;
  }
  return null;
}
