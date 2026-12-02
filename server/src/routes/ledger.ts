import { Router } from 'express';
import db from '../db.js';
import { CUSTOMER_COLS } from '../util.js';

const router = Router();

interface LedgerRow {
  name: string;
  /** The book's shorthand — WWW, Foam wash, Interior. */
  label: string;
  code: string | null;
  /** counts keyed by day number */
  counts: Record<string, number>;
  total: number;
  limit: number | null;
  left: number | null;
}

interface LedgerCar {
  id: number;
  carNumber: string;
  name: string | null;
  phone: string | null;
  carModel: string | null;
  notes: string | null;
  package: { id: number; label: string; name: string; description: string | null } | null;
  rows: LedgerRow[];
}

/** One flat — every car parked in it, under it. */
interface LedgerBlock {
  key: string;
  bay: string | null;
  cars: LedgerCar[];
  /** Everything done in this flat this month. */
  total: number;
}

const CODES = ['waterless', 'foam', 'interior'] as const;

const BASE_ROWS: Record<string, string> = {
  waterless: 'Waterless Wash',
  foam: 'Triple Foam Wash',
  interior: 'Interior Cleaning',
};

/**
 * The book's shorthand for a counted service — what the log book writes. The
 * screen and the Excel both use this, so the two can never drift apart.
 */
export function bookLabel(code: string | null, name: string): string {
  if (code === 'waterless') return 'WWW';
  if (code === 'interior') return 'Interior';
  if (code === 'foam') return 'Foam wash';
  return name;
}

export interface LedgerData {
  month: string;
  days: number;
  blocks: LedgerBlock[];
}

/** Flats read in the order a person says them: C132 before C381, not C1321. */
function byFlat(a: LedgerBlock, b: LedgerBlock): number {
  if (!a.bay) return 1;
  if (!b.bay) return -1;
  return a.bay.localeCompare(b.bay, undefined, { numeric: true });
}

/** The whole month's ledger, shared by the page and the Excel/CSV exports. */
export function ledgerForMonth(monthParam?: string): LedgerData {
  const month = /^\d{4}-\d{2}$/.test((monthParam ?? '').trim())
    ? (monthParam as string).trim()
    : (db.prepare(`SELECT strftime('%Y-%m', date('now','localtime')) AS m`).get() as { m: string }).m;
  const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();

  for (const s of db.prepare(`SELECT code, name FROM services WHERE code IS NOT NULL`).all() as {
    code: string;
    name: string;
  }[]) {
    BASE_ROWS[s.code] = s.name;
  }

  const customers = db
    .prepare(
      `SELECT ${CUSTOMER_COLS} FROM customers ORDER BY
        CASE WHEN bay IS NULL OR bay = '' THEN 1 ELSE 0 END, bay COLLATE NOCASE, car_number COLLATE NOCASE`,
    )
    .all() as {
    id: number;
    name: string | null;
    phone: string;
    carNumber: string;
    carModel: string | null;
    bay: string | null;
    notes: string | null;
    packageId: number | null;
  }[];

  const pkgRows = db
    .prepare(
      `SELECT id, sort, label, name, description,
              waterless_limit AS waterless, interior_limit AS interior, foam_limit AS foam FROM packages`,
    )
    .all() as { id: number; label: string; name: string; description: string | null; waterless: number; interior: number; foam: number }[];
  const pkgById = new Map(pkgRows.map((p) => [p.id, p]));

  interface CarFill {
    car: LedgerCar;
    byKey: Map<string, LedgerRow>;
    block: LedgerBlock;
  }
  const blocks = new Map<string, LedgerBlock>();
  const byCar = new Map<number, CarFill>();

  // Flat first: one block per flat, and every car of that flat inside it.
  for (const c of customers) {
    const bay = (c.bay ?? '').trim();
    let block = blocks.get(bay);
    if (!block) {
      block = { key: bay, bay: bay || null, cars: [], total: 0 };
      blocks.set(bay, block);
    }
    const pkg = pkgById.get(Number(c.packageId)) ?? null;
    const limits: Record<string, number | null> = pkg
      ? { waterless: pkg.waterless, interior: pkg.interior, foam: pkg.foam }
      : { waterless: null, interior: null, foam: null };
    const byKey = new Map<string, LedgerRow>();
    const car: LedgerCar = {
      id: c.id,
      carNumber: c.carNumber,
      name: c.name,
      phone: c.phone,
      carModel: c.carModel,
      notes: c.notes,
      package: pkg ? { id: pkg.id, label: pkg.label, name: pkg.name, description: pkg.description } : null,
      rows: [],
    };
    // Every plate gets its three rows — waterless, foam, interior — whether or
    // not the service was ever done on it. The book always shows all three.
    for (const code of CODES) {
      const limit = limits[code] ?? null;
      const name = BASE_ROWS[code] ?? code;
      const row: LedgerRow = { name, label: bookLabel(code, name), code, counts: {}, total: 0, limit, left: null };
      byKey.set(code, row);
      car.rows.push(row);
    }
    block.cars.push(car);
    byCar.set(c.id, { car, byKey, block });
  }

  const usages = db
    .prepare(
      `SELECT j.customer_id AS customerId, s.code AS code, j.custom_label AS customLabel,
              CAST(strftime('%d', date(j.created_at, 'localtime')) AS INTEGER) AS day
       FROM jobs j JOIN services s ON s.id = j.service_id
       WHERE strftime('%Y-%m', date(j.created_at, 'localtime')) = ?`,
    )
    .all(month) as { customerId: number; code: string | null; customLabel: string | null; day: number }[];

  for (const u of usages) {
    const fill = byCar.get(u.customerId);
    if (!fill) continue;
    let key: string | null = u.code ?? null;
    if (key && !fill.byKey.has(key)) key = null;
    if (!key && u.customLabel) {
      key = `custom:${u.customLabel}`;
      if (!fill.byKey.has(key)) {
        const row: LedgerRow = {
          name: u.customLabel,
          label: u.customLabel,
          code: null,
          counts: {},
          total: 0,
          limit: null,
          left: null,
        };
        fill.byKey.set(key, row);
        fill.car.rows.push(row);
      }
    }
    if (!key) continue;
    const row = fill.byKey.get(key)!;
    row.counts[u.day] = (row.counts[u.day] ?? 0) + 1;
    row.total += 1;
  }

  const out: LedgerBlock[] = [...blocks.values()];
  for (const block of out) {
    block.cars.sort((a, b) =>
      (a.carNumber || '').localeCompare(b.carNumber || '', undefined, { numeric: true }),
    );
    for (const car of block.cars) {
      for (const row of car.rows) {
        if (row.limit && row.limit > 0) row.left = Math.max(row.limit - row.total, 0);
        else if (row.limit === 0) row.left = null; // this package does not include the service
        block.total += row.total;
      }
    }
  }
  out.sort(byFlat);

  return { month, days, blocks: out };
}

/**
 * GET /api/ledger?month=YYYY-MM — the whole studio's month, flat by flat:
 * one block per flat number, the cars parked in it, and each car's service
 * rows across the days of the month. The daily counters fill themselves from
 * whatever the workers submit — nobody types dates.
 */
router.get('/', (req, res) => {
  res.json(ledgerForMonth(String(req.query.month ?? '')));
});

export default router;
