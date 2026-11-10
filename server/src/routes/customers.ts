import { Router } from 'express';
import db from '../db.js';
import { CUSTOMER_COLS, asBool01, isValidPhone, normalizePhone } from '../util.js';

const router = Router();

function readBody(body: Record<string, unknown>, fallbackDial: string) {
  return {
    name: String(body.name ?? '').trim() || null,
    phone: normalizePhone(String(body.phone ?? ''), fallbackDial),
    carNumber: String(body.carNumber ?? '').trim().toUpperCase(),
    bay: String(body.bay ?? '').trim() || null,
    whatsappOptIn: asBool01(body.whatsappOptIn, 1),
    notes: String(body.notes ?? '').trim() || null,
  };
}

/** GET /api/customers?q=&all= — search by name, phone, car number or bay. */
router.get('/', (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q) {
    const like = `%${q}%`;
    const rows = db
      .prepare(
        `SELECT ${CUSTOMER_COLS} FROM customers
         WHERE name LIKE ? OR phone LIKE ? OR car_number LIKE ? OR bay LIKE ?
         ORDER BY updated_at DESC LIMIT 20`,
      )
      .all(like, like, like, like);
    return res.json({ customers: rows });
  }
  const all = req.query.all === '1';
  const rows = db
    .prepare(`SELECT ${CUSTOMER_COLS} FROM customers ORDER BY updated_at DESC LIMIT ?`)
    .all(all ? 500 : 100);
  res.json({ customers: rows });
});

/** POST /api/customers */
router.post('/', (req, res) => {
  const dial = process.env.DEFAULT_DIAL_CODE ?? '91';
  const data = readBody(req.body ?? {}, dial);
  if (!data.carNumber) return res.status(400).json({ error: 'Car number is required' });
  if (!isValidPhone(data.phone)) {
    return res.status(400).json({ error: 'Enter a valid phone number, e.g. +91 98765 43210' });
  }
  const info = db
    .prepare(
      `INSERT INTO customers (name, phone, car_number, bay, whatsapp_opt_in, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(data.name, data.phone, data.carNumber, data.bay, data.whatsappOptIn, data.notes);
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
  if (!data.carNumber) return res.status(400).json({ error: 'Car number is required' });
  if (!isValidPhone(data.phone)) {
    return res.status(400).json({ error: 'Enter a valid phone number, e.g. +91 98765 43210' });
  }
  db.prepare(
    `UPDATE customers SET name = ?, phone = ?, car_number = ?, bay = ?, whatsapp_opt_in = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ?`,
  ).run(data.name, data.phone, data.carNumber, data.bay, data.whatsappOptIn, data.notes, id);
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
