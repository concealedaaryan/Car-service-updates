import db from './db.js';
import { absoluteUploadUrl } from './photos.js';
import { getWhatsappConfig } from './settings.js';
import { MESSAGE_COLS } from './util.js';
import { MESSAGE_TEMPLATE_TEXT, fillTemplate, sendTheMessage, templateParams, type SendParams } from './wa.js';

export interface SendOutput {
  ok: boolean;
  messageId: number;
  error: string | null;
  mode: 'simulator' | 'live';
}

/**
 * Sends the "service completed" message for a job and records it in the
 * messages table (one row per attempt, linked to the job).
 */
export async function sendServiceMessage(opts: {
  jobId: number | null;
  customerId: number | null;
  phone: string;
  name?: string | null;
  carNumber: string;
  bay?: string | null;
  serviceName: string;
  /** Overrides the job's own photo — used by the Settings test button. */
  photoUrl?: string | null;
}): Promise<SendOutput> {
  const jobPhoto = opts.jobId
    ? (db.prepare(`SELECT photo_path AS photoPath FROM jobs WHERE id = ?`).get(opts.jobId) as
        | { photoPath: string | null }
        | undefined)?.photoPath
    : null;
  const params: SendParams = {
    phone: opts.phone,
    name: opts.name ?? null,
    carNumber: opts.carNumber,
    bay: opts.bay ?? null,
    serviceName: opts.serviceName,
    photoUrl: opts.photoUrl ?? absoluteUploadUrl(jobPhoto),
  };
  const body = fillTemplate(MESSAGE_TEMPLATE_TEXT, params);
  const tplParams = templateParams(params);
  const cfg = getWhatsappConfig();

  const result = await sendTheMessage(params);

  const info = db
    .prepare(
      `INSERT INTO messages (job_id, customer_id, phone, to_name, body, template, params, mode, direction, state, error, wamid)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'out', ?, ?, ?)`,
    )
    .run(
      opts.jobId,
      opts.customerId,
      opts.phone,
      opts.name ?? null,
      body,
      cfg.templateName ?? 'car_service_complete',
      JSON.stringify(tplParams),
      result.mode,
      result.ok ? 'sent' : 'failed',
      result.error,
      result.messageId,
    );

  const messageId = Number(info.lastInsertRowid);
  if (opts.jobId) db.prepare('UPDATE jobs SET message_id = ? WHERE id = ?').run(messageId, opts.jobId);

  return { ok: result.ok, messageId, error: result.error, mode: result.mode };
}

export function getMessageRow(id: number) {
  return db.prepare(`SELECT ${MESSAGE_COLS} FROM messages WHERE id = ?`).get(id);
}

/** Re-send a failed message using the parameters captured at the time. */
export async function retryMessage(messageId: number): Promise<SendOutput> {
  const row = db.prepare(`SELECT ${MESSAGE_COLS} FROM messages WHERE id = ?`).get(messageId) as
    | {
        id: number;
        jobId: number | null;
        customerId: number | null;
        phone: string;
        toName: string | null;
        params: string;
        direction: string;
        state: string;
      }
    | undefined;
  if (!row) throw new Error('Message not found');
  if (row.direction !== 'out') throw new Error('Only outgoing messages can be re-sent');
  if (row.state !== 'failed') throw new Error('This message was already sent — nothing to retry');

  const tplParams = JSON.parse(row.params || '[]') as string[];
  const [serviceName = ''] = tplParams;
  // Older message rows stored [] or [carNumber, bay, serviceName]. The body
  // template only needs the service string now; rebuild it from the job's
  // batch when nothing was stored so a retry still sends the right text.
  let resolvedService = serviceName;
  if (!resolvedService && row.jobId) {
    const batch = db
      .prepare(`SELECT batch_id FROM jobs WHERE id = ?`)
      .get(row.jobId) as { batch_id: string | null } | undefined;
    if (batch?.batch_id) {
      const names = db
        .prepare(`SELECT s.name AS name FROM jobs j JOIN services s ON s.id = j.service_id WHERE j.batch_id = ? ORDER BY j.id`)
        .all(batch.batch_id) as { name: string }[];
      if (names.length) resolvedService = names.map((n) => n.name).join(' & ');
    }
  }
  const jobPhoto = row.jobId
    ? (db.prepare(`SELECT photo_path AS photoPath FROM jobs WHERE id = ?`).get(row.jobId) as
        | { photoPath: string | null }
        | undefined)?.photoPath
    : null;
  const params: SendParams = {
    phone: row.phone,
    name: row.toName,
    carNumber: '',
    bay: null,
    serviceName: resolvedService,
    photoUrl: absoluteUploadUrl(jobPhoto),
  };
  const cfg = getWhatsappConfig();
  const result = await sendTheMessage(params);

  db.prepare(
    `UPDATE messages SET state = ?, error = ?, wamid = ?, mode = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run(result.ok ? 'sent' : 'failed', result.error, result.messageId, result.mode, row.id);

  return { ok: result.ok, messageId: row.id, error: result.error, mode: result.mode };
}
