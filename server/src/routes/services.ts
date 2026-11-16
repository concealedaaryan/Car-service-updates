import { Router } from 'express';
import db from '../db.js';
import { SERVICE_COLS, asBool01 } from '../util.js';

const router = Router();

/** GET /api/services?all=1 — active services for the dropdown (all=1 includes disabled). */
router.get('/', (req, res) => {
  const all = req.query.all === '1';
  const wantCounts = req.query.counts === '1';
  const countCols = wantCounts ? ', COALESCE(cnt.c, 0) AS count' : '';
  const countJoin = wantCounts
    ? 'LEFT JOIN (SELECT service_id, COUNT(*) AS c FROM jobs GROUP BY service_id) cnt ON cnt.service_id = s.id'
    : '';
  const cols = wantCounts
    ? `${SERVICE_COLS.split(',').map((c) => `s.${c.trim()}`).join(', ')}${countCols}`
    : SERVICE_COLS;
  const from = wantCounts ? `services s ${countJoin}` : 'services';
  const rows = all
    ? db.prepare(`SELECT ${cols} FROM ${from} ORDER BY sort, name`).all()
    : db.prepare(`SELECT ${cols} FROM ${from} WHERE active = 1 ORDER BY sort, name`).all();
  res.json({ services: rows });
});

/** POST /api/services */
router.post('/', (req, res) => {
  const body = req.body ?? {};
  const name = String(body.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Service name is required' });
  const max = db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM services').get() as { m: number };
  const info = db
    .prepare('INSERT INTO services (name, description, active, sort) VALUES (?, ?, ?, ?)')
    .run(name, String(body.description ?? '').trim() || null, asBool01(body.active, 1), max.m + 1);
  const service = db.prepare(`SELECT ${SERVICE_COLS} FROM services WHERE id = ?`).get(info.lastInsertRowid);
  res.status(201).json({ service });
});

/** PUT /api/services/:id */
router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM services WHERE id = ?').get(id) as { id: number } | undefined;
  if (!existing) return res.status(404).json({ error: 'Service not found' });
  const body = req.body ?? {};
  const name = String(body.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Service name is required' });
  db.prepare('UPDATE services SET name = ?, description = ?, active = ? WHERE id = ?').run(
    name,
    String(body.description ?? '').trim() || null,
    asBool01(body.active, 1),
    id,
  );
  const service = db.prepare(`SELECT ${SERVICE_COLS} FROM services WHERE id = ?`).get(id);
  res.json({ service });
});

/** DELETE /api/services/:id — refuses when the service has job history. */
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const used = db.prepare('SELECT COUNT(*) AS c FROM jobs WHERE service_id = ?').get(id) as { c: number };
  if (used.c > 0) {
    return res.status(409).json({
      error: `This service was used in ${used.c} job(s) — disable it instead of deleting, so old messages stay accurate.`,
    });
  }
  const info = db.prepare('DELETE FROM services WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'Service not found' });
  res.json({ ok: true });
});

export default router;
