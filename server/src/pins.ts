import crypto from 'node:crypto';

/**
 * The floor staff sign in with a short PIN on a shared phone, so the PIN is
 * the thing worth protecting: stored only as a scrypt hash with a random salt.
 */
export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

/** 4–12 digits — short enough to type with gloves on, long enough for a real password. */
export function isValidPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4,12}$/.test(pin.trim());
}

/** A username: letters, digits and @ . _ - — 3 to 30 characters. */
export function isValidUsername(username: unknown): username is string {
  return typeof username === 'string' && /^[a-zA-Z0-9@._-]{3,30}$/.test(username.trim());
}
