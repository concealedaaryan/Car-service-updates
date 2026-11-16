import './env.js';
import path from 'node:path';
import cors from 'cors';
import express, { type RequestHandler } from 'express';
import authRouter, { requireAdmin, requireAuth, usersRouter } from './auth.js';
import db from './db.js';
import { uploadsDir, webDistDir } from './paths.js';
import { getWhatsappConfig, publicWhatsappConfig } from './settings.js';
import { verifyPin } from './pins.js';
import baysRouter from './routes/bays.js';
import customersRouter from './routes/customers.js';
import exportRouter from './routes/export.js';
import importRouter from './routes/import.js';
import jobsRouter from './routes/jobs.js';
import ledgerRouter from './routes/ledger.js';
import messagesRouter from './routes/messages.js';
import packagesRouter from './routes/packages.js';
import servicesRouter from './routes/services.js';
import settingsRouter from './routes/settings.js';
import sheetsRouter from './routes/sheets.js';
import webhookRouter from './routes/webhook.js';
import { SERVICE_COLS } from './util.js';

const app = express();
app.disable('x-powered-by');

// CORS: same-origin needs nothing, so the list only matters for pages hosted
// apart from the API — the Vercel build (set CORS_ORIGIN for it) and local
// dev servers, which are always allowed.
const corsOrigins = [
  ...(process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  'http://localhost:4000',
  'http://127.0.0.1:4000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];
app.use(cors(corsOrigins.length ? { origin: corsOrigins } : {}));

// Photos travel as base64 data URLs so the worker flow works offline — hence the generous limit.
// `verify` stashes the untouched bytes so the WhatsApp webhook can check Meta's signature.
app.use(
  express.json({
    limit: '30mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: false, limit: '2mb' }));

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: getWhatsappConfig().mode, time: new Date().toISOString() });
});

/** Everything the app needs on first paint — once someone has signed in. */
app.get('/api/bootstrap', requireAuth, (_req, res) => {
  const services = db.prepare(`SELECT ${SERVICE_COLS} FROM services WHERE active = 1 ORDER BY sort, name`).all();
  const packages = db
    .prepare(
      `SELECT id, sort, label, name, description,
              waterless_limit AS waterlessLimit, interior_limit AS interiorLimit, foam_limit AS foamLimit
       FROM packages ORDER BY sort`,
    )
    .all();
  const unsent = db
    .prepare(
      `SELECT COUNT(*) AS c FROM jobs j
       WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE (m.id = j.message_id OR m.job_id = j.id) AND m.state IN ('sent','delivered','read'))`,
    )
    .get() as { c: number };
  res.json({
    studio: { name: 'Detailing Studio' },
    whatsapp: publicWhatsappConfig(),
    services,
    packages,
    defaultDialCode: process.env.DEFAULT_DIAL_CODE ?? '91',
    counters: { unsentJobs: unsent.c },
  });
});

/**
 * Who may do what. The floor staff (role "worker") get exactly the flow they
 * need: find the car, send the update. Everything the owner does lives behind
 * an admin check — reading included.
 */
/** Services: the worker picks from the list; only the owner changes it. */
const adminForWrites: RequestHandler = (req, res, next) =>
  req.method === 'GET' || req.method === 'HEAD' ? next() : requireAdmin(req, res, next);

/** Customers: searching mid-update is fine; the customer book is the owner's. */
const customerAccess: RequestHandler = (req, res, next) =>
  req.method === 'GET' && (String(req.query.q ?? '').trim() || String(req.query.bay ?? '').trim())
    ? next()
    : requireAdmin(req, res, next);

/** Jobs: sending one — and the count sheet for the car in hand — is the worker's; the rest is the owner's. */
const jobAccess: RequestHandler = (req, res, next) => {
  if (req.method === 'POST') return next();
  if (req.method === 'GET' && req.path === '/counts') return next();
  return requireAdmin(req, res, next);
};

/** Sheet screenshots: the floor reads them every morning; managing them is the owner's. */
const sheetAccess: RequestHandler = (req, res, next) =>
  req.method === 'GET' || req.method === 'HEAD' ? next() : requireAdmin(req, res, next);

app.use('/api/auth', authRouter);
app.use('/api/customers', requireAuth, customerAccess, customersRouter);
app.use('/api/services', requireAuth, adminForWrites, servicesRouter);
app.use('/api/packages', requireAuth, packagesRouter);
app.use('/api/jobs', requireAuth, jobAccess, jobsRouter);
app.use('/api/bays', requireAuth, baysRouter);
app.use('/api/sheets', requireAuth, sheetAccess, sheetsRouter);
app.use('/api/ledger', requireAuth, requireAdmin, ledgerRouter);
app.use('/api/export', exportRouter); // authorizes itself: session OR ?token=
app.use('/api/import', requireAuth, requireAdmin, importRouter);
/**
 * Messages: the floor may read its own status list (flat number, status,
 * time, body) and re-send a message that failed — it already sends them.
 * Everything else (the full list with names and numbers) stays with the owner.
 */
app.use(
  '/api/messages',
  requireAuth,
  (req, res, next) => {
    if (req.path === '/worker') return next();
    if (req.method === 'POST' && /^\/\d+\/retry$/.test(req.path)) return next();
    return requireAdmin(req, res, next);
  },
  messagesRouter,
);
app.use('/api/settings', requireAuth, requireAdmin, settingsRouter);
app.use('/api/users', usersRouter);
app.use('/api/whatsapp', webhookRouter); // Meta calls this one — it stays open

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// ---------------------------------------------------------------------------
// Static files: uploaded photos + the built web app
// ---------------------------------------------------------------------------
app.use('/uploads', express.static(uploadsDir(), { index: false, maxAge: '7d' }));

const dist = webDistDir();
if (dist) {
  app.use(express.static(dist, { index: false }));
  // SPA fallback for client-side routes.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.type('html').send(
      `<h1>API is running</h1><p>The web app has not been built yet. Run <code>npm run build -w web</code> (or use <code>npm run dev:web</code> for development).</p>`,
    );
  });
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
app.use(
  (
    err: { status?: number; statusCode?: number; type?: string; message?: string },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'The photo or request is too large (limit 30 MB).' });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid request body (bad JSON).' });
    }
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error('[server]', err);
    res.status(status).json({ error: err.message ?? 'Something went wrong' });
  },
);

const port = Number(process.env.PORT ?? 4000);
const server = app.listen(port, '0.0.0.0', () => {
  const cfg = getWhatsappConfig();
  // The hint stays until the owner replaces the PIN the studio was seeded with.
  const admin = db
    .prepare(`SELECT pin_hash AS pinHash, username, phone FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`)
    .get() as { pinHash: string; username: string | null; phone: string | null } | undefined;
  const firstRun = admin ? verifyPin('1234', admin.pinHash) : false;
  const lines = [
    '',
    '  Detailing Studio Updates',
    `  API + app:  http://localhost:${port}`,
    `  WhatsApp:   ${cfg.mode}${cfg.mode === 'live' && !cfg.configured ? '  (NOT CONFIGURED — open Settings → WhatsApp)' : ''}`,
    `  Sign in:    ${
      firstRun
        ? `Owner · ${admin?.username ?? (admin?.phone ? `+91 ${admin.phone}` : 'no username yet')} · PIN 1234  (change it in Settings → Team)`
        : 'use a studio account'
    }`,
    `  Data:       ${path.dirname(uploadsDir())}`,
  ];
  if (cfg.mode === 'live') {
    lines.push(`  Webhook:    ${process.env.PUBLIC_URL ?? `http://<your-domain>:` + port}/api/whatsapp/webhook`);
  }
  if (!dist) lines.push('  Web app:    not built yet (npm run build -w web)');
  console.log(lines.join('\n') + '\n');
});

export { app, server };
