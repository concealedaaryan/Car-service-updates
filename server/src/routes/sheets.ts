import { Router } from 'express';
import db from '../db.js';
import { PhotoError, deletePhoto, saveSheetFromDataUrl } from '../photos.js';

const router = Router();

/** The three kinds of sheet the owner uploads — the floor's monthly lists. */
export const SHEET_TYPES = ['waterless', 'interior', 'foam'] as const;
export type SheetType = (typeof SHEET_TYPES)[number];

export interface SheetRow {
  id: number;
  serviceType: string;
  path: string;
  uploadedBy: string | null;
  createdAt: string;
}

const COLS = `id, service_type AS serviceType, path, uploaded_by AS uploadedBy, created_at AS createdAt`;

/** The newest upload per kind — this is what the wall shows. */
router.get('/', (_req, res) => {
  const rows: SheetRow[] = [];
  for (const type of SHEET_TYPES) {
    const row = db
      .prepare(`SELECT ${COLS} FROM service_lists WHERE service_type = ? ORDER BY id DESC LIMIT 1`)
      .get(type);
    if (row) rows.push(row as SheetRow);
  }
  res.json({ sheets: rows });
});

/** Everything ever uploaded, newest first — the owner's date-wise history. */
router.get('/history', (req, res) => {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const type = String(req.query.type ?? '').trim();
  if (type && (SHEET_TYPES as readonly string[]).includes(type)) {
    clauses.push('service_type = ?');
    params.push(type);
  }
  const day = String(req.query.date ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    clauses.push(`date(created_at, 'localtime') = ?`);
    params.push(day);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
  const sheets = db
    .prepare(`SELECT ${COLS} FROM service_lists ${where} ORDER BY id DESC LIMIT ?`)
    .all(...params, limit);
  res.json({ sheets });
});

/**
 * POST /api/sheets — the owner uploads one screenshot per kind of service.
 * { serviceType: 'waterless' | 'interior' | 'foam', image: dataURL }
 */
router.post('/', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const type = String(body.serviceType ?? '').trim().toLowerCase();
  if (!(SHEET_TYPES as readonly string[]).includes(type)) {
    return res.status(400).json({ error: 'Pick which list this is: waterless, interior or foam.' });
  }
  const image = typeof body.image === 'string' ? body.image : '';
  if (!image) return res.status(400).json({ error: 'Pick the screenshot before uploading.' });
  const uploadedBy = req.user?.name ?? null;
  try {
    const path = saveSheetFromDataUrl(image, type);
    // Always keep the file that backs an old row reachable — history is the point.
    const info = db
      .prepare(`INSERT INTO service_lists (service_type, path, uploaded_by) VALUES (?, ?, ?)`)
      .run(type, path, uploadedBy);
    const sheet = db.prepare(`SELECT ${COLS} FROM service_lists WHERE id = ?`).get(Number(info.lastInsertRowid));
    res.status(201).json({ sheet });
  } catch (err) {
    if (err instanceof PhotoError) return res.status(400).json({ error: err.message });
    throw err;
  }
});

/** DELETE /api/sheets/:id — remove one upload from the history (and its file). */
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare(`SELECT id, path FROM service_lists WHERE id = ?`).get(id) as
    | { id: number; path: string }
    | undefined;
  if (!row) return res.status(404).json({ error: 'Upload not found' });
  deletePhoto(row.path);
  db.prepare('DELETE FROM service_lists WHERE id = ?').run(id);
  res.json({ ok: true });
});

export default router;
