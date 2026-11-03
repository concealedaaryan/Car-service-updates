import fs from 'node:fs';
import path from 'node:path';
import { SERVER_ROOT, uploadsDir } from './paths.js';

/**
 * Absolute URL for a file under /uploads. WhatsApp fetches template header
 * images itself, so it needs a public address, not a relative path.
 */
export function absoluteUploadUrl(
  publicPath: string | null | undefined,
  baseUrl?: string,
): string | null {
  if (!publicPath) return null;
  const base = (baseUrl ?? process.env.PUBLIC_URL)?.replace(/\/+$/, '');
  return base ? `${base}${publicPath.startsWith('/') ? publicPath : `/${publicPath}`}` : null;
}

/**
 * Copy the bundled sample photo into uploads once, so the Settings → WhatsApp
 * test message can carry a real image header without an existing job's photo.
 */
export function copySamplePhoto(): string | null {
  const target = path.join(uploadsDir(), 'sample-car.jpg');
  try {
    if (!fs.existsSync(target)) fs.copyFileSync(path.join(SERVER_ROOT, 'assets', 'sample-car.jpg'), target);
    return '/uploads/sample-car.jpg';
  } catch {
    return null; // asset or uploads folder unavailable — test simply goes out without the photo
  }
}

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

export class PhotoError extends Error {}

/**
 * Saves a `data:image/...;base64,....` payload to the uploads folder and
 * returns the public path. The mobile client compresses before upload, and
 * keeping the photo as a data URL on the wire means the same payload can sit
 * in the worker's offline queue untouched.
 */
export function savePhotoFromDataUrl(dataUrl: string, jobId: number): string {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) throw new PhotoError('The photo could not be read. Take it again and retry.');
  const mime = match[1].toLowerCase();
  const ext = MIME_EXT[mime];
  if (!ext) throw new PhotoError(`Unsupported image type (${mime}). Use a JPEG, PNG or WebP photo.`);
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) throw new PhotoError('The photo is empty.');
  if (buffer.length > MAX_BYTES) throw new PhotoError('The photo is larger than 15 MB. Retake it or lower the camera quality.');

  const filename = `job-${jobId}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(uploadsDir(), filename), buffer);
  return `/uploads/${filename}`;
}

export function deletePhoto(publicPath: string | null | undefined) {
  if (!publicPath) return;
  const name = path.basename(publicPath);
  const file = path.join(uploadsDir(), name);
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // best effort — an orphaned file is harmless
  }
}

/**
 * The owner's monthly sheet screenshots use the same data-URL pipeline as job
 * photos, just with sheet-style names. Expects the ower's compressed image.
 */
export function saveSheetFromDataUrl(dataUrl: string, serviceType: string): string {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) throw new PhotoError('That image could not be read. Pick it again.');
  const mime = match[1].toLowerCase();
  const ext = MIME_EXT[mime];
  if (!ext) throw new PhotoError(`Unsupported image type (${mime}). Use a JPEG, PNG or WebP screenshot.`);
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) throw new PhotoError('The image is empty.');
  if (buffer.length > MAX_BYTES) throw new PhotoError('The image is larger than 15 MB. Compress it first.');
  const safeType = serviceType.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'sheet';
  const filename = `sheet-${safeType}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(uploadsDir(), filename), buffer);
  return `/uploads/${filename}`;
}
