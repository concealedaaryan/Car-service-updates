import crypto from 'node:crypto';
import express, { Router } from 'express';
import db from '../db.js';
import { getWhatsappConfig } from '../settings.js';

const router = Router();

/**
 * GET /api/whatsapp/webhook — Meta's verification handshake.
 * Paste this URL (plus the verify token) into the WhatsApp Cloud API
 * webhook configuration screen.
 */
router.get('/webhook', (req, res) => {
  const cfg = getWhatsappConfig();
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && cfg.verifyToken && token === cfg.verifyToken) {
    return res.status(200).send(String(challenge ?? ''));
  }
  return res.sendStatus(403);
});

interface StatusPayload {
  id: string;
  status: string;
  errors?: { title?: string; message?: string }[];
}
interface InboundPayload {
  id: string;
  from: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
}

/**
 * POST /api/whatsapp/webhook — delivery receipts and customer replies.
 * Always answered with 200 (Meta retries otherwise); processing is best effort.
 *
 * When WHATSAPP_APP_SECRET is set, the X-Hub-Signature-256 header is verified
 * against the untouched request bytes, so only Meta's servers are accepted.
 */
router.post('/webhook', (req, res) => {
  try {
    const secret = process.env.WHATSAPP_APP_SECRET?.trim();
    if (secret) {
      const raw = (req as express.Request & { rawBody?: Buffer }).rawBody;
      const header = String(req.get('x-hub-signature-256') ?? '');
      const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(raw ?? '').digest('hex');
      const a = Buffer.from(header);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).send('Invalid webhook signature');
      }
    }

    const body = req.body as {
      object?: string;
      entry?: {
        changes?: {
          value?: {
            statuses?: StatusPayload[];
            messages?: InboundPayload[];
          };
        }[];
      }[];
    };
    if (body?.object !== 'whatsapp_business_account') return res.sendStatus(200);

    const updateStatus = db.prepare(
      `UPDATE messages SET state = ?, error = COALESCE(?, error), updated_at = datetime('now') WHERE wamid = ?`,
    );
    const findCustomer = db.prepare(
      'SELECT id, name FROM customers WHERE phone = ? ORDER BY id DESC LIMIT 1',
    );
    const insertInbound = db.prepare(
      `INSERT INTO messages (customer_id, phone, to_name, body, template, params, mode, direction, state, wamid)
       VALUES (?, ?, ?, ?, 'inbound', '[]', 'live', 'in', 'delivered', ?)`,
    );

    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value ?? {};

        for (const status of value.statuses ?? []) {
          const state = ['sent', 'delivered', 'read', 'failed'].includes(status.status) ? status.status : 'sent';
          const errorMessage = status.errors?.[0]?.title ?? status.errors?.[0]?.message ?? null;
          updateStatus.run(state, errorMessage, status.id);
        }

        for (const message of value.messages ?? []) {
          const text =
            message.text?.body ??
            message.button?.text ??
            message.interactive?.button_reply?.title ??
            message.interactive?.list_reply?.title ??
            `[${message.type ?? 'unknown'} message]`;
          const phone = `+${String(message.from).replace(/\D/g, '')}`;
          const customer = findCustomer.get(phone) as { id: number; name: string | null } | undefined;
          const exists = db.prepare('SELECT id FROM messages WHERE wamid = ?').get(message.id);
          if (!exists) {
            insertInbound.run(customer?.id ?? null, phone, customer?.name ?? null, text, message.id);
          }
        }
      }
    }
  } catch (err) {
    console.error('[webhook] processing error:', err);
  }
  res.sendStatus(200);
});

export default router;
