import { Router } from 'express';
import db from '../db.js';
import { PhotoError, deletePhoto, savePhotoFromDataUrl } from '../photos.js';
import { sendServiceMessage } from '../send.js';
import { CUSTOMER_COLS, JOB_COLS, MESSAGE_COLS, SERVICE_COLS } from '../util.js';

const router = Router();

const LIST_SELECT = `
  SELECT ${JOB_COLS},
    c.name AS customerName, c.phone AS customerPhone, c.car_number AS carNumber, c.bay AS bay,
    (SELECT m.state FROM messages m WHERE m.job_id = j.id AND m.direction = 'out' ORDER BY m.id DESC LIMIT 1) AS messageState,
    (SELECT m.id    FROM messages m WHERE m.job_id = j.id AND m.direction = 'out' ORDER BY m.id DESC LIMIT 1) AS messageId
  FROM jobs j
  JOIN services s ON s.id = j.service_id
  JOIN customers c ON c.id = j.customer_id
`;

/** GET /api/jobs?q=&date=today&unsent=1&limit=50 */
router.get('/', (req, res) => {
  const clauses: string[] = [];
  const params: unknown[] = [];

  const q = String(req.query.q ?? '').trim();
  if (q) {
    const like = `%${q}%`;
    clauses.push('(c.name LIKE ? OR c.car_number LIKE ? OR c.phone LIKE ? OR c.bay LIKE ? OR s.name LIKE ?)');
    params.push(like, like, like, like, like);
  }
  if (String(req.query.date ?? '') === 'today') {
    clauses.push(`date(j.created_at) = date('now','localtime')`);
  }
  if (String(req.query.unsent ?? '') === '1') {
    clauses.push(
      `NOT EXISTS (SELECT 1 FROM messages m2 WHERE m2.job_id = j.id AND m2.state IN ('sent','delivered','read'))`,
    );
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  params.push(limit);

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const jobs = db.prepare(`${LIST_SELECT} ${where} ORDER BY j.id DESC LIMIT ?`).all(...params);
  res.json({ jobs });
});

/** GET /api/jobs/stats — home dashboard numbers. */
router.get('/stats', (_req, res) => {
  const one = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  const stats = {
    jobsToday: one(`SELECT COUNT(*) AS c FROM jobs WHERE date(created_at) = date('now','localtime')`),
    jobsTotal: one('SELECT COUNT(*) AS c FROM jobs'),
    customers: one('SELECT COUNT(*) AS c FROM customers'),
    failedMessages: one(`SELECT COUNT(*) AS c FROM messages WHERE state = 'failed' AND direction = 'out'`),
    unsentJobs: one(
      `SELECT COUNT(*) AS c FROM jobs j
       WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE m.job_id = j.id AND m.state IN ('sent','delivered','read'))`,
    ),
  };
  const recent = db.prepare(`${LIST_SELECT} ORDER BY j.id DESC LIMIT 5`).all();
  res.json({ stats, recentJobs: recent });
});

/**
 * GET /api/jobs/counts?customerId=&month=YYYY-MM
 * The wash-count sheet for one car, one month: rows are the counted services
 * (plus any Custom labels actually used), columns are the days of the month.
 * Every uploaded update adds its own day automatically — workers never type
 * a date, the server clock decides.
 */
router.get('/counts', (req, res) => {
  const customerId = Number(req.query.customerId);
  if (!Number.isInteger(customerId) || customerId <= 0) {
    return res.status(400).json({ error: 'customerId is required' });
  }
  const customer = db
    .prepare(`SELECT ${CUSTOMER_COLS} FROM customers WHERE id = ?`)
    .get(customerId) as
    | { packageName: string | null; packageCleans: number | null }
    | undefined;
  if (!customer) return res.status(404).json({ error: 'Customer not found' });

  const monthParam = String(req.query.month ?? '').trim();
  const month = /^\d{4}-\d{2}$/.test(monthParam)
    ? monthParam
    : (db.prepare(`SELECT strftime('%Y-%m', date('now','localtime')) AS m`).get() as { m: string }).m;
  const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();

  const usages = db
    .prepare(
      `SELECT s.code AS code, j.custom_label AS customLabel,
              CAST(strftime('%d', date(j.created_at, 'localtime')) AS INTEGER) AS day
       FROM jobs j JOIN services s ON s.id = j.service_id
       WHERE j.customer_id = ? AND strftime('%Y-%m', date(j.created_at, 'localtime')) = ?`,
    )
    .all(customerId, month) as { code: string | null; customLabel: string | null; day: number }[];

  // Row names come from the services table so a rename flows through;
  // the three package rows are always on the sheet even at zero.
  const fallback: Record<string, string> = {
    waterless: 'Waterless Wash',
    foam: 'Triple Foam Wash',
    interior: 'Interior Cleaning',
  };
  const names: Record<string, string> = { ...fallback };
  for (const s of db.prepare(`SELECT code, name FROM services WHERE code IS NOT NULL`).all() as {
    code: string;
    name: string;
  }[]) {
    names[s.code] = s.name;
  }

  interface SheetRow {
    name: string;
    code: string | null;
    counts: Record<string, number>;
  }
  const rows: SheetRow[] = ['waterless', 'foam', 'interior'].map((code) => ({
    name: names[code],
    code,
    counts: {},
  }));
  const byKey = new Map<string, SheetRow>(rows.map((r) => [r.code as string, r]));
  const totals: Record<string, number> = { waterless: 0, foam: 0, interior: 0 };

  for (const u of usages) {
    let key: string | null = u.code ?? null;
    if (key && !byKey.has(key)) key = null; // unknown/legacy code — ignore
    if (!key && u.customLabel) {
      key = `custom:${u.customLabel}`;
      if (!byKey.has(key)) {
        const row: SheetRow = { name: u.customLabel, code: null, counts: {} };
        byKey.set(key, row);
        rows.push(row);
      }
    }
    if (!key) continue; // a non-counted service without a label stays off the sheet
    const row = byKey.get(key)!;
    row.counts[u.day] = (row.counts[u.day] ?? 0) + 1;
    totals[key] = (totals[key] ?? 0) + 1;
  }

  // Package maths stays honest: only the three counted tiles fill it.
  const packageCleans = Number(customer.packageCleans) || 0;
  const used = totals.waterless + totals.foam + totals.interior;
  const remaining = packageCleans > 0 ? Math.max(packageCleans - used, 0) : null;

  res.json({
    customerId,
    month,
    days,
    rows,
    totals,
    used,
    package: { name: customer.packageName, cleans: customer.packageCleans },
    remaining,
  });
});

/** GET /api/jobs/:id — full detail with customer, service and message history. */
router.get('/:id', (req, res) => {
  const id = Number(req.params.id);
  const job = db
    .prepare(
      `${LIST_SELECT}
       WHERE j.id = ?`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const customer = db.prepare(`SELECT ${CUSTOMER_COLS} FROM customers WHERE id = ?`).get(job.customerId);
  const service = db.prepare(`SELECT ${SERVICE_COLS} FROM services WHERE id = ?`).get(job.serviceId);
  const messages = db
    .prepare(`SELECT ${MESSAGE_COLS} FROM messages WHERE job_id = ? ORDER BY id DESC`)
    .all(id);
  res.json({ job, customer, service, messages });
});

/**
 * POST /api/jobs
 * Body: { customerId, serviceId, worker?, photo? } where photo is a data URL.
 * Creates the job, stores the after-service photo, then sends the WhatsApp
 * message (or records it in simulator mode) and returns everything the worker
 * needs to see on the confirmation screen.
 */
router.post('/', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const customerId = Number(body.customerId);
  const serviceId = Number(body.serviceId);
  // A signed-in worker is recorded under their own name — no typing around it.
  const worker =
    req.user?.role === 'worker' ? req.user.name : String(body.worker ?? '').trim() || null;
  // The Custom tile: the worker types what the service actually was.
  const customLabel = String(body.customLabel ?? '').trim() || null;

  const customer = db.prepare(`SELECT ${CUSTOMER_COLS} FROM customers WHERE id = ?`).get(customerId) as
    | { id: number; name: string | null; phone: string; carNumber: string; bay: string | null; whatsappOptIn: number }
    | undefined;
  if (!customer) return res.status(400).json({ error: 'Choose a customer first' });

  const service = db.prepare(`SELECT ${SERVICE_COLS} FROM services WHERE id = ?`).get(serviceId) as
    | { id: number; name: string; active: number }
    | undefined;
  if (!service) return res.status(400).json({ error: 'Choose a service from the list' });

  // The bay the worker picked is confirmation the car sits there — keep the book current.
  const pickedBay = String(body.bay ?? '').trim() || null;
  if (pickedBay && pickedBay !== customer.bay) {
    db.prepare(`UPDATE customers SET bay = ?, updated_at = datetime('now') WHERE id = ?`).run(pickedBay, customer.id);
    customer.bay = pickedBay;
  }

  const info = db
    .prepare(`INSERT INTO jobs (customer_id, service_id, worker, status, custom_label) VALUES (?, ?, ?, 'completed', ?)`)
    .run(customer.id, service.id, worker, customLabel);
  const jobId = Number(info.lastInsertRowid);

  if (typeof body.photo === 'string' && body.photo.length > 0) {
    try {
      const photoPath = savePhotoFromDataUrl(body.photo, jobId);
      db.prepare('UPDATE jobs SET photo_path = ? WHERE id = ?').run(photoPath, jobId);
    } catch (err) {
      db.prepare('DELETE FROM jobs WHERE id = ?').run(jobId);
      if (err instanceof PhotoError) return res.status(400).json({ error: err.message });
      throw err;
    }
  }

  const job = db.prepare(`${LIST_SELECT} WHERE j.id = ?`).get(jobId);

  // Respect the customer's choice — they may have asked not to be messaged.
  if (!customer.whatsappOptIn) {
    return res.status(201).json({
      job,
      customer,
      service,
      message: null,
      warning: `${customer.name ?? 'This customer'} is marked as "no WhatsApp messages", so no message was sent. The photo was still saved.`,
    });
  }

  const send = await sendServiceMessage({
    jobId,
    customerId: customer.id,
    phone: customer.phone,
    name: customer.name,
    carNumber: customer.carNumber,
    bay: customer.bay,
    // A custom label replaces the service name in the {{3}} slot.
    serviceName: customLabel ?? service.name,
  });

  const message = db.prepare(`SELECT ${MESSAGE_COLS} FROM messages WHERE id = ?`).get(send.messageId);
  const jobRow = db.prepare(`${LIST_SELECT} WHERE j.id = ?`).get(jobId);
  res.status(201).json({ job: jobRow ?? job, customer, service, message, warning: null });
});

/** DELETE /api/jobs/:id — remove a mis-entered job and its photo. */
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const job = db.prepare('SELECT photo_path AS photoPath FROM jobs WHERE id = ?').get(id) as
    | { photoPath: string | null }
    | undefined;
  if (!job) return res.status(404).json({ error: 'Job not found' });
  deletePhoto(job.photoPath);
  db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  res.json({ ok: true });
});

export default router;
