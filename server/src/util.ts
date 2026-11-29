import type { Customer, Job, Message, Service } from './types.js';

export function normalizePhone(input: string, defaultDialCode = '91'): string {
  let s = String(input ?? '').trim();
  if (!s) return '';
  s = s.replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = s.slice(2);
  if (!s.startsWith('+')) {
    const digits = s.replace(/\D/g, '').replace(/^0+/, ''); // drop the trunk prefix (0 / 00)
    const dial = defaultDialCode.replace(/\D/g, '');
    // Already carrying a country code (e.g. 919876543210)
    if (dial && digits.startsWith(dial) && digits.length > 10) return `+${digits}`;
    // Local number — add the default dial code
    return `+${dial}${digits}`;
  }
  return `+${s.slice(1).replace(/\D/g, '')}`;
}

export function isValidPhone(phone: string): boolean {
  return /^\+\d{8,15}$/.test(phone);
}

/** Small date helper: YYYY-MM-DD HH:mm:ss (matches SQLite datetime('now')). */
export function isoNow(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

export function asBool01(value: unknown, fallback = 1): number {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const s = String(value).toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return 1;
  if (['0', 'false', 'no', 'off'].includes(s)) return 0;
  return fallback;
}

// Column aliases (snake_case -> camelCase) shared by the routes.
export const CUSTOMER_COLS = `id, name, phone, car_number AS carNumber, car_model AS carModel, bay,
  whatsapp_opt_in AS whatsappOptIn, notes, package_name AS packageName,
  package_cleans AS packageCleans, package_id AS packageId,
  created_at AS createdAt, updated_at AS updatedAt`;

export const SERVICE_COLS = `id, name, description, active, sort, code, created_at AS createdAt`;

export const MESSAGE_COLS = `id, job_id AS jobId, customer_id AS customerId, phone, to_name AS toName,
  body, template, params, mode, direction, state, error, wamid, created_at AS createdAt, updated_at AS updatedAt`;

export const JOB_COLS = `j.id AS id, j.customer_id AS customerId, j.service_id AS serviceId, s.name AS serviceName,
  j.worker AS worker, j.photo_path AS photoPath, j.custom_label AS customLabel, j.status, j.batch_id AS batchId, j.created_at AS createdAt`;

export type { Customer, Job, Message, Service };
