import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import db from './db.js';
import { hashPin, isValidPin, isValidUsername, verifyPin } from './pins.js';

export interface SessionUser {
  id: number;
  name: string;
  role: 'admin' | 'worker';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

const SESSION_DAYS = 30;
/** 5 wrong PINs and the account waits a minute — a shared phone gets put down. */
const LOCK_AFTER = 5;
const LOCK_MS = 60_000;
/** Wrong-PIN attempts are counted against the number that was typed. */
const attempts = new Map<string, { count: number; until: number }>();

/**
 * Sign-in is a phone number and a PIN. Numbers are stored and compared as the
 * last ten digits, so "+91 98765 10001", "098765-10001" and "9876510001" are
 * the same person — and the country code can never lock anyone out.
 */
export function normalizePhone(input: unknown): string {
  const digits = String(input ?? '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function isValidPhone(phone: string): boolean {
  return /^\d{10}$/.test(phone);
}

export function tokenFrom(req: Request): string | null {
  const header = req.headers.authorization ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare(`INSERT INTO auth_sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`).run(
    token,
    userId,
    `+${SESSION_DAYS} days`,
  );
  return token;
}

function userForToken(token: string): SessionUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.role
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > datetime('now') AND u.active = 1`,
    )
    .get(token) as SessionUser | undefined;
  return row ?? null;
}

export const requireAuth: RequestHandler = (req, res, next) => {
  const token = tokenFrom(req);
  const user = token ? userForToken(token) : null;
  if (!user) return res.status(401).json({ error: 'Please sign in' });
  req.user = user;
  next();
};

export const requireAdmin: RequestHandler = (req, res, next) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Only an owner account can open this' });
  }
  next();
};

/* ------------------------------------------------------------------ sign in */

const authRouter = Router();

/**
 * Signing in: a username (or the account's phone number) decides whose
 * account it is, the password decides what opens. There is no public list of
 * who works here — nothing about the team is visible until the sign-in
 * matches.
 */
authRouter.post('/login', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const usernameRaw = typeof body.username === 'string' ? body.username.trim() : '';
  const phone = normalizePhone(body.phone);
  const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

  // Either a username or a 10-digit phone number — whatever the account has.
  const byUsername = usernameRaw.length > 0;
  if (!byUsername && !isValidPhone(phone)) {
    return res.status(400).json({ error: 'Type the username or the 10-digit phone number this account signs in with.' });
  }

  // The sign-in form sends whatever was typed in the username field, so a
  // ten-digit number arrives here as a "username". Numbers are numbers.
  const typed = byUsername ? usernameRaw : phone;
  const digits = normalizePhone(typed);
  const phoneHandle = digits.length === 10;
  const identifier = phoneHandle ? `p:${digits}` : `u:${typed.toLowerCase()}`;

  const lock = attempts.get(identifier);
  if (lock && lock.until > Date.now()) {
    return res.status(429).json({ error: 'Too many wrong PINs — wait a minute and try again.' });
  }

  const ACCOUNT = 'id, name, role, pin_hash AS pinHash, active';
  const byUsernameRow = db.prepare(`SELECT ${ACCOUNT} FROM users WHERE lower(username) = lower(?)`);
  const byPhoneRow = db.prepare(`SELECT ${ACCOUNT} FROM users WHERE phone = ?`);

  let user = (byUsername ? byUsernameRow.get(usernameRaw) : byPhoneRow.get(phone)) as
    | { id: number; name: string; role: SessionUser['role']; pinHash: string; active: number }
    | undefined;
  // No account by that name? A ten-digit number is the account's phone.
  if (!user && byUsername && phoneHandle) {
    user = byPhoneRow.get(digits) as typeof user;
  }

  if (!user) {
    const count = (lock?.count ?? 0) + 1;
    attempts.set(identifier, { count, until: count >= LOCK_AFTER ? Date.now() + LOCK_MS : 0 });
    return res.status(401).json({ error: 'No account signs in with that. Ask the owner.' });
  }
  if (!user.active) return res.status(401).json({ error: 'That account is switched off. Ask the owner.' });
  if (!verifyPin(pin, user.pinHash)) {
    const count = (lock?.count ?? 0) + 1;
    attempts.set(identifier, { count, until: count >= LOCK_AFTER ? Date.now() + LOCK_MS : 0 });
    return res.status(401).json({ error: 'Wrong password' });
  }

  attempts.delete(identifier);
  db.prepare(`DELETE FROM auth_sessions WHERE expires_at <= datetime('now')`).run();
  const token = createSession(user.id);
  res.json({ token, user: { id: user.id, name: user.name, role: user.role } satisfies SessionUser });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.post('/logout', requireAuth, (req, res) => {
  const token = tokenFrom(req);
  if (token) db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
  res.json({ ok: true });
});

export default authRouter;

/* ------------------------------------------------------------------- accounts */

const usersRouter = Router();
usersRouter.use(requireAuth, requireAdmin);

const USER_COLS = `id, name, username, phone, role, active, created_at AS createdAt`;

function activeAdmins(): number {
  return (db.prepare(`SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1`).get() as { c: number }).c;
}

usersRouter.get('/', (_req, res) => {
  const users = db
    .prepare(`SELECT ${USER_COLS} FROM users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, name`)
    .all();
  res.json({ users });
});

const usernameTaken = (username: string, exceptId = 0) =>
  db
    .prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id <> ?')
    .get(username, exceptId) as { id: number } | undefined;

usersRouter.post('/', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = String(body.name ?? '').trim();
  const role: SessionUser['role'] = body.role === 'admin' ? 'admin' : 'worker';
  const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
  const username = body.username !== undefined ? String(body.username).trim() : '';
  const phone = body.phone !== undefined && body.phone !== null && body.phone !== '' ? normalizePhone(body.phone) : '';

  if (!name) return res.status(400).json({ error: 'Give the account a name' });
  if (!isValidPhone(phone) && !username) {
    return res.status(400).json({ error: 'Give the account a username or a 10-digit phone number' });
  }
  if (username && !isValidUsername(username)) {
    return res.status(400).json({ error: 'The username is 3 to 30 characters — letters, digits and @ . _ -' });
  }
  if (!isValidPin(pin)) return res.status(400).json({ error: 'The password must be 4 to 12 digits' });
  const takenName = db.prepare('SELECT id FROM users WHERE lower(name) = lower(?)').get(name) as { id: number } | undefined;
  if (takenName) return res.status(409).json({ error: 'Someone with that name already signs in here' });
  if (username && usernameTaken(username)) {
    return res.status(409).json({ error: 'That username is already taken' });
  }
  if (isValidPhone(phone)) {
    const takenPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone) as { id: number } | undefined;
    if (takenPhone) return res.status(409).json({ error: 'That phone number already signs in here' });
  }

  const info = db
    .prepare(`INSERT INTO users (name, role, phone, username, pin_hash) VALUES (?, ?, ?, ?, ?)`)
    .run(name, role, isValidPhone(phone) ? phone : null, username || null, hashPin(pin));
  const user = db.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).get(Number(info.lastInsertRowid));
  res.status(201).json({ user });
});

usersRouter.patch('/:id', (req: Request, res: Response, next: NextFunction) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT ${USER_COLS}, pin_hash AS pinHash FROM users WHERE id = ?`).get(id) as
    | {
        id: number;
        name: string;
        username: string | null;
        phone: string | null;
        role: SessionUser['role'];
        active: number;
        pinHash: string;
      }
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Account not found' });

  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  const role: SessionUser['role'] =
    body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'worker') : existing.role;
  const active = body.active !== undefined ? (body.active ? 1 : 0) : existing.active;
  const username = body.username !== undefined ? String(body.username).trim() : (existing.username ?? '');
  const phone =
    body.phone !== undefined && body.phone !== null && body.phone !== ''
      ? normalizePhone(body.phone)
      : body.phone === ''
        ? ''
        : (existing.phone ?? '');
  const pin = typeof body.pin === 'string' && body.pin.trim() ? body.pin.trim() : null;

  if (!name) return res.status(400).json({ error: 'Give the account a name' });
  if (!isValidPhone(phone) && !username) {
    return res.status(400).json({ error: 'Give the account a username or a 10-digit phone number' });
  }
  if (username && !isValidUsername(username)) {
    return res.status(400).json({ error: 'The username is 3 to 30 characters — letters, digits and @ . _ -' });
  }
  if (pin && !isValidPin(pin)) return res.status(400).json({ error: 'The password must be 4 to 12 digits' });
  if (username && usernameTaken(username, id)) {
    return res.status(409).json({ error: 'That username is already taken' });
  }
  if (isValidPhone(phone)) {
    const takenPhone = db.prepare('SELECT id FROM users WHERE phone = ? AND id <> ?').get(phone, id) as
      | { id: number }
      | undefined;
    if (takenPhone) return res.status(409).json({ error: 'That phone number already signs in here' });
  }
  if (existing.role === 'admin' && (role !== 'admin' || !active) && activeAdmins() <= 1) {
    return res.status(409).json({ error: 'This is the only owner account — add another owner before changing it.' });
  }

  db.prepare(`UPDATE users SET name = ?, role = ?, phone = ?, username = ?, active = ? WHERE id = ?`).run(
    name,
    role,
    isValidPhone(phone) ? phone : null,
    username || null,
    active,
    id,
  );
  if (pin) db.prepare(`UPDATE users SET pin_hash = ? WHERE id = ?`).run(hashPin(pin), id);
  // A reset password, a changed sign-in or a switch-off ends every session
  // except the one doing the change.
  if (pin || !active || phone !== (existing.phone ?? '') || username !== (existing.username ?? '')) {
    const keep = tokenFrom(req) ?? '';
    db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token <> ?').run(id, keep);
  }

  const user = db.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).get(id);
  res.json({ user });
});

usersRouter.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT role, active FROM users WHERE id = ?`).get(id) as
    | { role: SessionUser['role']; active: number }
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Account not found' });
  if (existing.role === 'admin' && existing.active && activeAdmins() <= 1) {
    return res.status(409).json({ error: 'This is the only owner account — add another owner before removing it.' });
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
});

export { usersRouter };
