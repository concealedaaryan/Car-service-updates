import { Router } from 'express';
import crypto from 'node:crypto';
import db from '../db.js';
import { buildWorkbook, csvOf, type Cell, type SheetBuild } from '../xlsx.js';
import { ledgerForMonth } from './ledger.js';
import { requireAdmin, requireAuth } from '../auth.js';

const router = Router();

const TOKEN_KEY = 'export_token';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

interface PackageRow {
  id: number;
  sort: number;
  label: string;
  name: string;
  description: string | null;
  waterless: number;
  interior: number;
  foam: number;
}

/** The share token: rotateable, kept in settings, read by URL ?token=. */
function peekToken(): string {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(TOKEN_KEY) as
    | { value: string | null }
    | undefined;
  if (row?.value) return row.value;
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(TOKEN_KEY, token);
  return token;
}

function rotateToken(): string {
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(TOKEN_KEY, token);
  return token;
}

/**
 * Exports open with a signed-in admin session OR a valid `?token=` URL —
 * the latter for Google Sheets IMPORTDATA and the owner's PC sync script,
 * neither of which can log in with a cookie jar.
 */
router.use((req, res, next) => {
  const given = String(req.query.token ?? '').trim();
  if (given && given === peekToken()) return next();
  requireAuth(req, res, () => requireAdmin(req, res, next));
});

/** GET /api/export/token — show the URL the Google Sheet formula needs. */
router.get('/token', (_req, res) => {
  res.json({ token: peekToken() });
});

/** POST /api/export/token/rotate — void anything ever shared, mint a new one. */
router.post('/token/rotate', (_req, res) => {
  res.json({ token: rotateToken() });
});

function monthLabel(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return `${MONTHS[m - 1]} ${y}`;
}

/**
 * The Monthly sheet printed exactly like the studio's green log book: a green
 * two-row band (weekday names over the day numbers), the client name and flat
 * number merged down their rows, the registration split into two cells, the
 * phone and car mode written once on the first row, and the services as
 * free-form rows (WWW / Interior / Foam wash / anything) receiving the '1'
 * day marks.
 */
function monthlySheet(month: string, days: number, blocks: ReturnType<typeof ledgerForMonth>['blocks']): SheetBuild {
  const firstDayCol = 8; // H — days start after the book's left columns
  const totalCol = firstDayCol + days;
  const leftCol = totalCol + 1;
  const widths: number[] = [18, 10, 10, 10, 15, 16, 13];
  for (let d = 1; d <= days; d++) widths.push(4.5);
  widths.push(7, 9);

  const merges: string[] = [];
  const rows: SheetBuild['rows'] = [];

  // the green band: weekday names over the day numbers
  const bandOne: (Cell | null)[] = [
    { v: 'CLIENT NAME', s: 6 },
    { v: 'FLAT NUMBER', s: 6 },
    { v: 'registration number', s: 6 },
    null,
    { v: 'phone number', s: 6 },
    { v: 'car mode', s: 6 },
    { v: 'service done', s: 6 },
  ];
  for (let d = 1; d <= days; d++) {
    const wd = WEEKDAYS[new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, d).getDay()];
    bandOne.push({ v: wd, s: 7 });
  }
  bandOne.push({ v: 'Total', s: 6 }, { v: 'Left No.', s: 6 });
  rows.push({ h: 22, cells: bandOne });
  const bandTwo: (Cell | null)[] = [null, null, null, null, null, null, null];
  for (let d = 1; d <= days; d++) bandTwo.push({ v: d, s: 7 });
  bandTwo.push(null, null);
  rows.push({ h: 14, cells: bandTwo });

  merges.push('A1:A2', 'B1:B2', 'C1:D2', 'E1:E2', 'F1:F2', 'G1:G2');
  merges.push(
    `${indexToCell(totalCol)}1:${indexToCell(totalCol)}2`,
    `${indexToCell(leftCol)}1:${indexToCell(leftCol)}2`,
  );

  for (const block of blocks) {
    const blockRows: number[] = [];
    for (const car of block.cars) {
      car.rows.forEach((row, rowIdx) => {
        const r = rows.length + 1;
        blockRows.push(r);
        const cells: (Cell | null)[] = [
          rowIdx === 0 ? { v: block.name, s: 8 } : null,
          rowIdx === 0 ? { v: block.bay ?? '', s: 8 } : null,
        ];
        if (rowIdx === 0) {
          const [regOne, regTwo] = splitPlate(car.carNumber);
          cells.push({ v: regOne, s: 8 }, regTwo ? { v: regTwo, s: 8 } : null);
          cells.push({ v: block.phone ? block.phone.replace(/\+/g, '') : '', s: 8 });
          cells.push({ v: car.notes ?? '', s: 8 });
        } else {
          cells.push(null, null, null, null);
        }
        cells.push({ v: labelOf(row), s: 9 });
        for (let d = 1; d <= days; d++) {
          const n = row.counts[String(d)] ?? 0;
          cells.push(n ? { v: n, s: 9 } : { s: 9 });
        }
        cells.push(row.total ? { v: row.total, s: 9 } : { s: 9 });
        cells.push(row.left === null || row.left === undefined || row.limit === null ? { s: 9 } : { v: row.left, s: 9 });
        rows.push({ cells });
      });
    }
    // the client's tiled name and flat number spill over all of their rows
    const first = blockRows[0];
    const last = blockRows[blockRows.length - 1] ?? first;
    merges.push(`A${first}:A${last}`, `B${first}:B${last}`);
    rows.push({ h: 6, cells: [] }); // spacer row between blocks
  }

  return { name: `Monthly ${monthLabel(month)}`.slice(0, 31), widths, rows, merges, freezeRows: 2, freezeCols: 7 };
}

/** "HR98C 6293" prints as two registration cells, like the paper book. */
function splitPlate(carNumber: string): [string, string] {
  const parts = carNumber.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return [parts[0], parts.slice(1).join('')];
  return [carNumber.trim(), ''];
}

/** The book's shorthand: WWW for the waterless wash, plain words otherwise. */
function labelOf(row: { name: string; code: string | null }): string {
  if (row.code === 'waterless') return 'WWW';
  if (row.code === 'interior') return 'Interior';
  if (row.code === 'foam') return 'Foam wash';
  return row.name;
}

function indexToCell(n: number): string {
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function carsSheet(): SheetBuild {
  const customers = db
    .prepare(
      `SELECT c.car_number, c.name, c.phone, c.bay, c.notes, p.label AS package
       FROM customers c LEFT JOIN packages p ON p.id = c.package_id
       ORDER BY CASE WHEN c.bay IS NULL OR c.bay = '' THEN 1 ELSE 0 END, c.bay COLLATE NOCASE, c.car_number COLLATE NOCASE`,
    )
    .all() as { car_number: string; name: string | null; phone: string; bay: string | null; notes: string | null; package: string | null }[];
  const rows: SheetBuild['rows'] = [
    {
      cells: [
        { v: 'Parking / Flat', s: 1 },
        { v: 'Car Number', s: 1 },
        { v: 'Owner Name', s: 1 },
        { v: 'Phone', s: 1 },
        { v: 'Package', s: 1 },
        { v: 'Notes', s: 1 },
      ],
    },
    ...customers.map((c) => ({
      cells: [
        { v: c.bay ?? '' },
        { v: c.car_number },
        { v: c.name ?? '' },
        { v: c.phone },
        { v: c.package ?? '' },
        { v: c.notes ?? '' },
      ] as (Cell | null)[],
    })),
  ];
  return { name: 'Cars', widths: [16, 16, 22, 16, 22, 30], rows, freezeRows: 1 };
}

function packageSheet(): SheetBuild {
  const pkgs = db
    .prepare(
      `SELECT label, name, description, waterless_limit AS waterless, interior_limit AS interior, foam_limit AS foam
       FROM packages ORDER BY sort`,
    )
    .all() as PackageRow[];
  const rows: SheetBuild['rows'] = [
    {
      cells: [
        { v: 'Package', s: 1 },
        { v: 'Includes', s: 1 },
        { v: 'Waterless wash / month', s: 1 },
        { v: 'Interior cleaning / month', s: 1 },
        { v: 'Triple foam / month', s: 1 },
      ],
    },
    ...pkgs.map((p) => ({
      cells: [
        { v: `${p.label} · ${p.name}`, s: 2 },
        { v: p.description ?? '', s: 3 },
        { v: p.waterless },
        { v: p.interior },
        { v: p.foam },
      ],
    })),
  ];
  return { name: 'Package key', widths: [26, 46, 20, 20, 18], rows };
}

/**
 * GET /api/export/all-counts.xlsx — every customer on one sheet with the
 * services they have had and how many times each was done.
 */
router.get('/all-counts.xlsx', async (_req, res, next) => {
  try {
    const services = db
      .prepare(`SELECT id, name FROM services ORDER BY sort, name`)
      .all() as { id: number; name: string }[];
    const customers = db
      .prepare(
        `SELECT c.id, c.name, c.car_number AS carNumber, c.bay, c.phone
         FROM customers c
         ORDER BY CASE WHEN c.bay IS NULL OR c.bay = '' THEN 1 ELSE 0 END,
                  c.bay COLLATE NOCASE, c.car_number COLLATE NOCASE`,
      )
      .all() as { id: number; name: string | null; carNumber: string; bay: string | null; phone: string | null }[];
    const counts = db
      .prepare(
        `SELECT j.customer_id AS customerId, j.service_id AS serviceId, COUNT(*) AS n
         FROM jobs j GROUP BY j.customer_id, j.service_id`,
      )
      .all() as { customerId: number; serviceId: number; n: number }[];

    const byCustomer = new Map<number, Map<number, number>>();
    for (const c of counts) {
      const row = byCustomer.get(c.customerId) ?? new Map<number, number>();
      row.set(c.serviceId, c.n);
      byCustomer.set(c.customerId, row);
    }

    const header = ['Customer', 'Flat', 'Car Number', 'Phone', ...services.map((s) => s.name), 'Total'];
    const body = customers.map((c) => {
      const row = byCustomer.get(c.id) ?? new Map<number, number>();
      const total = [...row.values()].reduce((sum, n) => sum + n, 0);
      return [c.name ?? '', c.bay ?? '', c.carNumber, c.phone ?? '', ...services.map((s) => row.get(s.id) ?? 0), total];
    });
    const serviceTotals = services.map(
      (s) => counts.filter((c) => c.serviceId === s.id).reduce((sum, c) => sum + c.n, 0),
    );
    const grandTotal = serviceTotals.reduce((sum, n) => sum + n, 0);

    const buf = await buildWorkbook([
      {
        name: 'All customer counts',
        widths: [22, 16, 16, 14, ...services.map(() => 14), 10],
        rows: [
          { cells: header.map((v) => ({ v, s: 1 })) },
          ...body.map((r) => ({ cells: r.map((v) => ({ v })) })),
          {
            cells: [
              { v: 'Total', s: 2 },
              null,
              null,
              null,
              ...serviceTotals.map((v) => ({ v, s: 2 })),
              { v: grandTotal, s: 2 },
            ] as (Cell | null)[],
          },
        ],
        freezeRows: 1,
      },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="All customer counts.xlsx"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

/** GET /api/export/ledger.xlsx?month=YYYY-MM — the live workbook. */
router.get('/ledger.xlsx', async (req, res, next) => {
  try {
    const data = ledgerForMonth(String(req.query.month ?? ''));
    const buf = await buildWorkbook([monthlySheet(data.month, data.days, data.blocks), carsSheet(), packageSheet()]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Cars database (live).xlsx"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

/** Flat CSV of the same ledger for Google Sheets IMPORTDATA. */
router.get('/ledger.csv', (req, res) => {
  const data = ledgerForMonth(String(req.query.month ?? ''));
  const header = ['Parking/Flat', 'Customer', 'Phone', 'Car Number', 'Service', 'Limit/mo'];
  for (let d = 1; d <= data.days; d++) header.push(String(d));
  header.push('Total', 'Left');
  const rows: (string | number | null)[][] = [];
  for (const block of data.blocks) {
    for (const car of block.cars) {
      for (const row of car.rows) {
        const line: (string | number | null)[] = [
          block.bay ?? '',
          block.name,
          block.phone ?? '',
          car.carNumber,
          row.name,
          row.limit ?? '',
        ];
        for (let d = 1; d <= data.days; d++) line.push(row.counts[String(d)] ?? '');
        line.push(row.total, row.left ?? '');
        rows.push(line);
      }
    }
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.send(csvOf(header, rows));
});

/** One customer's history: visits log + service totals for the range. */
function customerHistory(customerId: number, from: string, to: string) {
  const customer = db
    .prepare(`SELECT id, car_number, name, phone, bay FROM customers WHERE id = ?`)
    .get(customerId) as { id: number; car_number: string; name: string | null; phone: string; bay: string | null } | undefined;
  if (!customer) return null;
  const jobs = db
    .prepare(
      `SELECT j.id, j.batch_id, j.custom_label AS customLabel, j.worker, j.photo_path AS photoPath,
              j.status, m.state AS messageState, m.updated_at AS messageTime,
              date(j.created_at, 'localtime') AS day,
              time(j.created_at, 'localtime') AS at,
              s.code AS code, s.name AS service
       FROM jobs j
       JOIN services s ON s.id = j.service_id
       LEFT JOIN messages m ON m.id = j.message_id
       WHERE j.customer_id = ? AND date(j.created_at, 'localtime') BETWEEN ? AND ?
       ORDER BY j.created_at, j.id`,
    )
    .all(customerId, from, to) as {
    id: number;
    batch_id: string;
    customLabel: string | null;
    worker: string | null;
    photoPath: string | null;
    status: string;
    messageTime: string | null;
    messageState: string | null;
    day: string;
    at: string;
    code: string | null;
    service: string;
  }[];
  return { customer, jobs };
}

/** Group the job rows into visits (one visit = one batch = one message). */
function visitGroups(
  jobs: { id: number; batch_id: string; customLabel: string | null; worker: string | null; photoPath: string | null; status: string; messageTime: string | null; messageState: string | null; day: string; at: string; code: string | null; service: string }[],
): { day: string; at: string; services: string; worker: string | null; photoPath: string | null; state: string | null }[] {
  const groups: { key: string; day: string; at: string; labels: string[]; worker: string | null; photoPath: string | null; state: string | null }[] = [];
  for (const j of jobs) {
    const label = j.customLabel ?? j.service;
    const key = `${j.day}|${j.at}|${j.batch_id}`;
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, day: j.day, at: j.at, labels: [], worker: j.worker, photoPath: j.photoPath, state: j.messageState };
      groups.push(g);
    }
    if (!g.labels.includes(label)) g.labels.push(label);
    if (!g.worker && j.worker) g.worker = j.worker;
    if (!g.photoPath && j.photoPath) g.photoPath = j.photoPath;
  }
  return groups.map((g) => ({
    day: g.day,
    at: g.at,
    services: g.labels.join(' + '),
    worker: g.worker,
    photoPath: g.photoPath,
    state: g.state,
  }));
}

function totalsInRange(jobs: { id: number; code: string | null; customLabel: string | null; service: string }[]) {
  const totals: Record<string, number> = {};
  for (const j of jobs) {
    const key = j.code ?? `custom:${j.customLabel ?? j.service}`;
    totals[key] = (totals[key] ?? 0) + 1;
  }
  return totals;
}

/** GET /api/export/customer/:id.xlsx?from=YYYY-MM-DD&to=YYYY-MM-DD */
router.get('/customer/:id.xlsx', async (req, res, next) => {
  try {
    const from = String(req.query.from ?? '').slice(0, 10) || '0000-01-01';
    const to = String(req.query.to ?? '').slice(0, 10) || '9999-12-31';
    const data = customerHistory(Number(req.params.id), from, to);
    if (!data) return res.status(404).json({ error: 'No such customer' });
    const visits = visitGroups(data.jobs);
    const totals = totalsInRange(data.jobs);
    const summaryRows: SheetBuild['rows'] = [
      { cells: [{ v: 'Service', s: 1 }, { v: 'Times done', s: 1 }] },
      ...Object.entries(totals).map(([code, n]) => ({ cells: [{ v: code.replace(/^custom:/, '') }, { v: n }] })),
      { cells: [{ v: 'Total', s: 2 }, { v: jobsCount(data.jobs) }] },
    ];
    const buf = await buildWorkbook([
      {
        name: 'Visits',
        widths: [12, 9, 40, 14, 12],
        rows: [
          { cells: [{ v: 'Date', s: 1 }, { v: 'Time', s: 1 }, { v: 'Services done', s: 1 }, { v: 'By', s: 1 }, { v: 'WhatsApp', s: 1 }] },
          ...visits.map((v) => ({
            cells: [
              { v: v.day },
              { v: v.at },
              { v: v.services, s: 3 },
              { v: v.worker ?? '' },
              { v: v.state ?? 'delivered' },
            ] as (Cell | null)[],
          })),
        ],
        freezeRows: 1,
      },
      { name: 'Totals', widths: [26, 14], rows: summaryRows },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${customerFileLabel(data.customer)}.xlsx"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

function jobsCount(jobs: { id: number }[]): number {
  return jobs.length;
}

function customerFileLabel(c: { car_number: string; name: string | null }): string {
  const name = (c.name ?? '').replace(/[^a-z0-9 ]/gi, '').trim().replace(/\s+/g, ' ') || 'Customer';
  return `${name} (car ${c.car_number})`.replace(/[^\w ()-]/g, '').slice(0, 60);
}

/** GET /api/export/customer/:id.csv — same data for spreadsheets. */
router.get('/customer/:id.csv', (req, res) => {
  const from = String(req.query.from ?? '').slice(0, 10) || '0000-01-01';
  const to = String(req.query.to ?? '').slice(0, 10) || '9999-12-31';
  const data = customerHistory(Number(req.params.id), from, to);
  if (!data) return res.status(404).json({ error: 'No such customer' });
  const visits = visitGroups(data.jobs);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.send(
    csvOf(
      ['Date', 'Time', 'Services', 'By', 'WhatsApp'],
      visits.map((v) => [v.day, v.at, v.services, v.worker ?? '', v.state ?? 'delivered']),
    ),
  );
});

/** GET /api/export/customers-template.xlsx — the sheet the owner fills out. */
router.get('/customers-template.xlsx', async (_req, res, next) => {
  try {
    const buf = await buildWorkbook([
      {
        name: 'Customers',
        widths: [16, 18, 24, 16, 14, 10, 30],
        rows: [
          { cells: [{ v: 'Parking/Flat Legion 2 & Block C', s: 1 }, { v: 'Car Number', s: 1 }, { v: 'Owner Name', s: 1 }, { v: 'Phone', s: 1 }, { v: 'Package (1-4)', s: 1 }, { v: 'Time', s: 1 }, { v: 'Notes', s: 1 }] },
          { cells: [{ v: 'B1-C204' }, { v: 'HR 26 FD 1234' }, { v: 'Rahul Sharma' }, { v: '9810011111' }, { v: 2 }, { v: '6-8 AM' }, { v: 'Toyota' }] },
          {
            cells: [
              { v: 'One row per car. Same parking, owner, phone and package for all cars of one customer. Package numbers: Package 1 Premium Monthly, Package 2 Combo Super Saver, Package 3 Combo Bestselling, Package 4 King\'s.', s: 3 },
            ],
          },
        ],
        freezeRows: 1,
      },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Customers (fill this).xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

export default router;
