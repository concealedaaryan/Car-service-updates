import { Router } from 'express';
import db from '../db.js';
import { CUSTOMER_COLS, asBool01, isValidPhone, normalizePhone } from '../util.js';
import { getPackage } from './packages.js';

const router = Router();

function readBody(body: Record<string, unknown>, fallbackDial: string) {
  const cleans = Number(body.packageCleans);
  // Package 1–4 dropdown; legacy free-text name + total still accepted.
  const packageIdRaw = body.packageId;
  const pkg = packageIdRaw !== undefined && packageIdRaw !== null && packageIdRaw !== ''
    ? getPackage(Number(packageIdRaw))
    : undefined;
  return {
    name: String(body.name ?? '').trim() || null,
    phone: normalizePhone(String(body.phone ?? ''), fallbackDial),
    carNumber: String(body.carNumber ?? '').trim().toUpperCase(),
    carModel: String(body.carModel ?? '').trim() || null,
    bay: String(body.bay ?? '').trim() || null,
    whatsappOptIn: asBool01(body.whatsappOptIn, 1),
    notes: String(body.notes ?? '').trim() || null,
    packageName: pkg ? `${pkg.label} · ${pkg.name}` : String(body.packageName ?? '').trim() || null,
    packageCleans: pkg
      ? pkg.waterlessLimit + pkg.interiorLimit + pkg.foamLimit
      : Number.isFinite(cleans) && cleans > 0
        ? Math.round(cleans)
        : null,
    packageId: pkg ? pkg.id : null,
  };
}

/** GET /api/customers?q=&bay=&all= — search by name, phone, car number or bay. */
router.get('/', (req, res) => {
  // The floor never receives phone numbers or private notes. For the bay
  // lookup the NAME stays: when two people share one flat (two phones, two
  // cars), the worker picks between them by name — the only place a name is
  // shown on the floor. Search and list views keep it masked.
  const isWorker = req.user?.role === 'worker';
  const maskName = (rows: Record<string, unknown>[]) =>
    isWorker ? rows.map(({ phone: _phone, name: _name, notes: _notes, ...rest }) => rest) : rows;
  const maskForPicker = (rows: Record<string, unknown>[]) =>
    isWorker ? rows.map(({ phone: _phone, notes: _notes, ...rest }) => rest) : rows;

  const bay = String(req.query.bay ?? '').trim();
  if (bay) {
    const rows = db
      .prepare(`SELECT ${CUSTOMER_COLS} FROM customers WHERE bay = ? COLLATE NOCASE ORDER BY car_number LIMIT 200`)
      .all(bay) as Record<string, unknown>[];
    return res.json({ customers: maskForPicker(rows) });
  }

  const q = String(req.query.q ?? '').trim();
  if (q) {
    const like = `%${q}%`;
    const rows = isWorker
      ? // A worker matching by owner name would reveal who a car belongs to;
        // the floor searches plates and bays, nothing else.
        db
          .prepare(`SELECT ${CUSTOMER_COLS} FROM customers WHERE car_number LIKE ? OR bay LIKE ? ORDER BY car_number LIMIT 20`)
          .all(like, like)
      : db
          .prepare(
            `SELECT ${CUSTOMER_COLS} FROM customers
             WHERE name LIKE ? OR phone LIKE ? OR car_number LIKE ? OR bay LIKE ?
             ORDER BY updated_at DESC LIMIT 20`,
          )
          .all(like, like, like, like);
    return res.json({ customers: maskName(rows as Record<string, unknown>[]) });
  }
  const all = req.query.all === '1';
  const rows = db
    .prepare(`SELECT ${CUSTOMER_COLS} FROM customers ORDER BY updated_at DESC LIMIT ?`)
    .all(all ? 500 : 100) as Record<string, unknown>[];
  res.json({ customers: maskName(rows) });
});

/** POST /api/customers */
router.post('/', (req, res) => {
  const dial = process.env.DEFAULT_DIAL_CODE ?? '91';
  const data = readBody(req.body ?? {}, dial);
  // A car number can wait: the book often starts as flat + phone, plates get
  // added later from the customer sheet.
  if (!isValidPhone(data.phone)) {
    return res.status(400).json({ error: 'Enter a valid phone number, e.g. +91 98765 43210' });
  }
  const info = db
    .prepare(
      `INSERT INTO customers (name, phone, car_number, car_model, bay, whatsapp_opt_in, notes, package_name, package_cleans, package_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(data.name, data.phone, data.carNumber, data.carModel, data.bay, data.whatsappOptIn, data.notes, data.packageName, data.packageCleans, data.packageId);
  const customer = db.prepare(`SELECT ${CUSTOMER_COLS} FROM customers WHERE id = ?`).get(info.lastInsertRowid);
  res.status(201).json({ customer });
});

/** PUT /api/customers/:id */
router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM customers WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Customer not found' });
  const dial = process.env.DEFAULT_DIAL_CODE ?? '91';
  const data = readBody(req.body ?? {}, dial);
  if (!isValidPhone(data.phone)) {
    return res.status(400).json({ error: 'Enter a valid phone number, e.g. +91 98765 43210' });
  }
  db.prepare(
    `UPDATE customers SET name = ?, phone = ?, car_number = ?, car_model = ?, bay = ?, whatsapp_opt_in = ?, notes = ?,
      package_name = ?, package_cleans = ?, package_id = ?, updated_at = datetime('now')
     WHERE id = ?`,
  ).run(data.name, data.phone, data.carNumber, data.carModel, data.bay, data.whatsappOptIn, data.notes, data.packageName, data.packageCleans, data.packageId, id);
  const customer = db.prepare(`SELECT ${CUSTOMER_COLS} FROM customers WHERE id = ?`).get(id);
  res.json({ customer });
});

/** DELETE /api/customers/:id */
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'Customer not found' });
  res.json({ ok: true });
});

export default router;
