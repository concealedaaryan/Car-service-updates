import { Router } from 'express';
import db from '../db.js';

const router = Router();

/** GET /api/bays — the distinct bays with car counts, for the bay picker. */
router.get('/', (_req, res) => {
  const bays = db
    .prepare(
      `SELECT bay, COUNT(*) AS cars FROM customers
       WHERE bay IS NOT NULL AND TRIM(bay) <> ''
       GROUP BY bay ORDER BY bay LIMIT 100`,
    )
    .all() as { bay: string; cars: number }[];
  res.json({ bays });
});

export default router;
