import { Router } from 'express';
import db from '../db.js';
import { retryMessage } from '../send.js';
import { getWhatsappConfig } from '../settings.js';
import { MESSAGE_COLS } from '../util.js';

const router = Router();

const LIST_SELECT = `
  SELECT m.id, m.job_id AS jobId, m.customer_id AS customerId, m.phone, m.to_name AS toName,
    m.body, m.template, m.params, m.mode, m.direction, m.state, m.error, m.wamid,
    m.created_at AS createdAt, m.updated_at AS updatedAt,
    c.car_number AS carNumber, c.bay AS bay, c.name AS customerName,
    s.name AS serviceName
  FROM messages m
  LEFT JOIN customers c ON c.id = m.customer_id
  LEFT JOIN jobs j ON j.id = m.job_id
  LEFT JOIN services s ON s.id = j.service_id
`;

/** GET /api/messages?direction=out|in&state=failed&q=&limit= */
router.get('/', (req, res) => {
  const clauses: string[] = [];
  const params: unknown[] = [];

  const direction = String(req.query.direction ?? 'out');
  clauses.push('m.direction = ?');
  params.push(direction === 'in' ? 'in' : 'out');

  const state = String(req.query.state ?? '').trim();
  if (state) {
    clauses.push('m.state = ?');
    params.push(state);
  }
  const q = String(req.query.q ?? '').trim();
  if (q) {
    const like = `%${q}%`;
    clauses.push('(m.phone LIKE ? OR m.to_name LIKE ? OR c.car_number LIKE ?)');
    params.push(like, like, like);
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 300);
  params.push(limit);

  const messages = db
    .prepare(`${LIST_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY m.id DESC LIMIT ?`)
    .all(...params);
  res.json({ messages });
});

/**
 * GET /api/messages/worker — the floor's own view. Flat number, status, time
 * and the message text only: no customer names, no phone numbers, no car
 * numbers. The studio floor needs to know whether an update went out.
 */
router.get('/worker', (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const where = q ? 'AND c.bay LIKE ?' : '';
  const params = q ? [`%${q}%`] : [];
  const rows = db
    .prepare(
      `SELECT m.id, c.bay AS bay, m.state AS state, m.body AS body, m.error AS error,
              m.created_at AS createdAt
       FROM messages m
       LEFT JOIN customers c ON c.id = m.customer_id
       WHERE m.direction = 'out' ${where}
       ORDER BY m.id DESC LIMIT 100`,
    )
    .all(...params);
  res.json({ messages: rows });
});

/** GET /api/messages/:id */
router.get('/:id', (req, res) => {
  const row = db.prepare(`${LIST_SELECT} WHERE m.id = ?`).get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Message not found' });
  res.json({ message: row });
});

/** POST /api/messages/:id/retry — re-send a failed message. */
router.post('/:id/retry', async (req, res) => {
  try {
    const result = await retryMessage(Number(req.params.id));
    const message = db.prepare(`SELECT ${MESSAGE_COLS} FROM messages WHERE id = ?`).get(result.messageId);
    res.json({ ok: result.ok, error: result.error, message });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not retry this message' });
  }
});

/**
 * POST /api/messages/simulate-inbound — testing helper (simulator mode only).
 * Fakes a customer reply so the studio can see how replies land in the app
 * before the webhook is connected to Meta.
 */
router.post('/simulate-inbound', (req, res) => {
  const cfg = getWhatsappConfig();
  if (cfg.mode === 'live') {
    return res.status(400).json({ error: 'Inbound simulation is only available in simulator mode.' });
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const customerId = Number(body.customerId);
  const text = String(body.text ?? '').trim() || 'Thank you! 👍';
  const customer = db
    .prepare('SELECT id, name, phone, car_number AS carNumber FROM customers WHERE id = ?')
    .get(customerId) as { id: number; name: string | null; phone: string; carNumber: string } | undefined;
  if (!customer) return res.status(400).json({ error: 'Customer not found' });

  const info = db
    .prepare(
      `INSERT INTO messages (job_id, customer_id, phone, to_name, body, template, params, mode, direction, state)
       VALUES (NULL, ?, ?, ?, ?, 'inbound', '[]', 'simulator', 'in', 'delivered')`,
    )
    .run(customer.id, customer.phone, customer.name, text);
  const message = db.prepare(`SELECT ${MESSAGE_COLS} FROM messages WHERE id = ?`).get(info.lastInsertRowid);
  res.status(201).json({ message });
});

export default router;
