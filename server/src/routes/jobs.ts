import { Router } from 'express';
import crypto from 'node:crypto';
import db from '../db.js';
import { PhotoError, deletePhoto, savePhotoFromDataUrl } from '../photos.js';
import { sendServiceMessage } from '../send.js';
import { getPackage, PACKAGE_COLS } from './packages.js';
import { CUSTOMER_COLS, JOB_COLS, MESSAGE_COLS, SERVICE_COLS } from '../util.js';

const router = Router();

const LIST_SELECT = `
  SELECT ${JOB_COLS},
    c.name AS customerName, c.phone AS customerPhone, c.car_number AS carNumber, c.car_model AS carModel, c.bay AS bay,
    (SELECT m.state FROM messages m WHERE (m.id = j.message_id OR m.job_id = j.id) AND m.direction = 'out' ORDER BY m.id DESC LIMIT 1) AS messageState,
    (SELECT m.id    FROM messages m WHERE (m.id = j.message_id OR m.job_id = j.id) AND m.direction = 'out' ORDER BY m.id DESC LIMIT 1) AS messageId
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
      `NOT EXISTS (SELECT 1 FROM messages m2 WHERE (m2.id = j.message_id OR m2.job_id = j.id) AND m2.state IN ('sent','delivered','read'))`,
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
       WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE (m.id = j.message_id OR m.job_id = j.id) AND m.state IN ('sent','delivered','read'))`,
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
    | { packageName: string | null; packageCleans: number | null; packageId: number | null }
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

  // The monthly allowance: packages carry a limit per service (Package 1–4).
  // Cars still on the old single-number package keep their total count.
  const pkg = getPackage(customer.packageId);
  const limits: Record<string, number> = {
    waterless: pkg?.waterlessLimit ?? 0,
    interior: pkg?.interiorLimit ?? 0,
    foam: pkg?.foamLimit ?? 0,
  };
  const remainingByService: Record<string, number | null> = {};
  for (const code of ['waterless', 'interior', 'foam'] as const) {
    const limit = limits[code];
    remainingByService[code] = limit > 0 ? Math.max(limit - (totals[code] ?? 0), 0) : null;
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
    package: pkg
      ? {
          id: pkg.id,
          label: pkg.label,
          name: pkg.name,
          description: pkg.description,
          cleans: pkg.waterlessLimit + pkg.interiorLimit + pkg.foamLimit,
        }
      : { name: customer.packageName, cleans: customer.packageCleans },
    limits,
    remainingByService,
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
 * Body: { customerId?, manualCar?: { carNumber, bay? }, services: [{ serviceId, customLabel? }], worker?, photo?, bay? }
 * One visit can carry several services — one job row each (the counters stay
 * per service), shared photo, and ONE WhatsApp message listing them all.
 * The old single-service body { customerId, serviceId } still works.
 * manualCar lets the floor record a plate that is not on file (a temp plate or
 * the customer's other car): the car row is created from plate + bay alone,
 * and the update saves without WhatsApp until the owner adds a number.
 */
router.post('/', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;

  type CarRow = { id: number; name: string | null; phone: string; carNumber: string; bay: string | null; whatsappOptIn: number };
  let customer: CarRow | undefined;
  const manual = body.manualCar as Record<string, unknown> | undefined;

  if (manual && !body.customerId) {
    const plate = String(manual.carNumber ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (plate.length < 3) return res.status(400).json({ error: 'Type the number plate — at least 3 characters.' });
    // The plate may already be on file under any spelling; then it is that car.
    customer = db.prepare('SELECT id, name, phone, car_number AS carNumber, bay, whatsapp_opt_in AS whatsappOptIn FROM customers WHERE UPPER(car_number) = ?').get(plate) as CarRow | undefined;
    if (!customer) {
      const bay = String(manual.bay ?? body.bay ?? '').trim() || null;
      const info = db
        .prepare(
          `INSERT INTO customers (name, phone, car_number, bay, whatsapp_opt_in, notes)
           VALUES (NULL, '', ?, ?, 1, 'Car added from the floor — no owner details yet.')`,
        )
        .run(plate, bay);
      customer = db
        .prepare(`SELECT id, name, phone, car_number AS carNumber, bay, whatsapp_opt_in AS whatsappOptIn FROM customers WHERE id = ?`)
        .get(Number(info.lastInsertRowid)) as CarRow;
    }
  } else {
    customer = db.prepare(`SELECT ${CUSTOMER_COLS} FROM customers WHERE id = ?`).get(Number(body.customerId)) as CarRow | undefined;
  }
  if (!customer) return res.status(400).json({ error: 'Choose a customer first' });

  // The floor never receives the owner's details back, whatever this job carries.
  const safeCustomer = (): Record<string, unknown> => {
    if (req.user?.role !== 'worker') return customer as unknown as Record<string, unknown>;
    const { phone: _phone, name: _name, notes: _notes, ...rest } = customer as unknown as Record<string, unknown>;
    return rest;
  };
  // Message rows carry the recipient's number and name — same rule.
  const safeMessage = (row: unknown): unknown => {
    if (req.user?.role !== 'worker' || !row) return row;
    const { phone: _phone, toName: _toName, ...rest } = row as Record<string, unknown>;
    return rest;
  };

  // Resolve what was done: a list of services, or the legacy single one.
  const picked: { service: { id: number; name: string; code: string | null }; name: string }[] = [];
  const addPicked = (serviceId: number, customLabelRaw: unknown) => {
    const service = db.prepare(`SELECT ${SERVICE_COLS} FROM services WHERE id = ?`).get(serviceId) as
      | { id: number; name: string; code: string | null; active: number }
      | undefined;
    if (!service) {
      if (picked.length === 0) return { error: 'Choose a service from the list' };
      // an unknown mid-batch entry is skipped quietly — the rest still went out
      return null;
    }
    // A custom label replaces the service name in the {{3}} slot.
    const label = service.code === null ? String(customLabelRaw ?? '').trim() || null : null;
    if (service.code === null && !label) return { error: 'Type what the custom service was.' };
    const name = label ?? service.name;
    if (!picked.some((p) => p.service.id === service.id && p.name === name)) {
      picked.push({ service: { id: service.id, name: service.name, code: service.code }, name });
    }
    return null;
  };
  if (Array.isArray(body.services)) {
    for (const item of body.services as Record<string, unknown>[]) {
      const err = addPicked(Number(item?.serviceId), item?.customLabel);
      if (err) return res.status(400).json({ error: err.error });
    }
  } else {
    const err = addPicked(Number(body.serviceId), body.customLabel);
    if (err) return res.status(400).json({ error: err.error });
  }
  if (picked.length === 0) return res.status(400).json({ error: 'Choose a service from the list' });

  // A signed-in worker is recorded under their own name — no typing around it.
  const worker =
    req.user?.role === 'worker' ? req.user.name : String(body.worker ?? '').trim() || null;

  // The bay the worker picked is confirmation the car sits there — keep the book current.
  const pickedBay = String(body.bay ?? '').trim() || null;
  if (pickedBay && pickedBay !== customer.bay) {
    db.prepare(`UPDATE customers SET bay = ?, updated_at = datetime('now') WHERE id = ?`).run(pickedBay, customer.id);
    customer.bay = pickedBay;
  }

  // One batch, one visit, several services — grouped on screens and in the log.
  const batchId = crypto.randomUUID();
  const insertJob = db.prepare(
    `INSERT INTO jobs (customer_id, service_id, worker, status, custom_label, batch_id) VALUES (?, ?, ?, 'completed', ?, ?)`,
  );
  const jobIds: number[] = [];
  for (const p of picked) {
    const info = insertJob.run(customer.id, p.service.id, worker, p.service.code === null ? p.name : null, batchId);
    jobIds.push(Number(info.lastInsertRowid));
  }
  const firstJobId = jobIds[0];

  if (typeof body.photo === 'string' && body.photo.length > 0) {
    try {
      const photoPath = savePhotoFromDataUrl(body.photo, firstJobId);
      const setPhoto = db.prepare('UPDATE jobs SET photo_path = ? WHERE id = ?');
      for (const id of jobIds) setPhoto.run(photoPath, id);
    } catch (err) {
      const remove = db.prepare('DELETE FROM jobs WHERE id = ?');
      for (const id of jobIds) remove.run(id);
      if (err instanceof PhotoError) return res.status(400).json({ error: err.message });
      throw err;
    }
  }

  // No message when the customer opted out — or when there is no number to
  // send to at all (a hand-typed plate waiting for the owner to add one).
  if (!customer.whatsappOptIn || !String(customer.phone ?? '').replace(/\D/g, '')) {
    const who = customer.carNumber?.trim() ? customer.carNumber : `Flat ${customer.bay ?? 'unknown'}`;
    const warning = customer.whatsappOptIn
      ? `${who} has no phone number saved yet, so no WhatsApp was sent. The owner will add it in Customers — this update and its photo are saved.`
      : `${customer.name ?? 'This customer'} is marked as "no WhatsApp messages", so no message was sent. The photo was still saved.`;
    return res.status(201).json({
      jobs: jobIds.map((id) => db.prepare(`${LIST_SELECT} WHERE j.id = ?`).get(id)),
      job: db.prepare(`${LIST_SELECT} WHERE j.id = ?`).get(firstJobId),
      customer: safeCustomer(),
      service: { id: picked[0].service.id, name: picked[0].name, code: picked[0].service.code },
      services: picked.map((p) => p.name),
      message: null,
      warning,
    });
  }

  // ONE message for the visit, listing every service it carried.
  const send = await sendServiceMessage({
    jobId: firstJobId,
    customerId: customer.id,
    phone: customer.phone,
    name: customer.name,
    carNumber: customer.carNumber,
    bay: customer.bay,
    serviceName: picked.map((p) => p.name).join(' & '),
  });
  const link = db.prepare('UPDATE jobs SET message_id = ? WHERE id = ?');
  for (const id of jobIds) link.run(send.messageId, id);

  const message = db.prepare(`SELECT ${MESSAGE_COLS} FROM messages WHERE id = ?`).get(send.messageId);
  // Batch rows share everything but their per-service counts.
  const jobs = db.prepare(`${LIST_SELECT} WHERE j.batch_id = ? ORDER BY j.id`).all(batchId);
  res.status(201).json({
    jobs,
    job: jobs[0] ?? null,
    customer: safeCustomer(),
    service: { id: picked[0].service.id, name: picked[0].name, code: picked[0].service.code },
    services: picked.map((p) => p.name),
    message: safeMessage(message),
    warning: null,
  });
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
