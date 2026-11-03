import { Router } from 'express';
import db from '../db.js';

const router = Router();

export interface PackageRow {
  id: number;
  sort: number;
  label: string;
  name: string;
  description: string | null;
  waterlessLimit: number;
  interiorLimit: number;
  foamLimit: number;
}

export const PACKAGE_COLS = `id, sort, label, name, description,
  waterless_limit AS waterlessLimit, interior_limit AS interiorLimit, foam_limit AS foamLimit`;

export function getPackage(id: number | null | undefined): PackageRow | null {
  if (!Number.isInteger(Number(id)) || Number(id) <= 0) return null;
  const row = db.prepare(`SELECT ${PACKAGE_COLS} FROM packages WHERE id = ?`).get(Number(id));
  return (row as PackageRow) ?? null;
}

/** The four packages the owner picks from by number. Same list for everyone. */
router.get('/', (_req, res) => {
  const packages = db.prepare(`SELECT ${PACKAGE_COLS} FROM packages ORDER BY sort`).all();
  res.json({ packages });
});

export default router;
