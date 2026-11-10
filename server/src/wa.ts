import crypto from 'node:crypto';
import { getWhatsappConfig } from './settings.js';

export interface SendResult {
  ok: boolean;
  messageId: string | null;
  error: string | null;
  mode: 'simulator' | 'live';
  /** true when a simulator message was generated (no network call). */
  simulated: boolean;
}

export interface SendParams {
  phone: string; // E.164
  name?: string | null;
  carNumber: string;
  bay?: string | null;
  serviceName: string;
  jobId?: number | null;
  /** Public URL Meta fetches for the template's image header (the after-service photo). */
  photoUrl?: string | null;
}

/**
 * Message body — must match the Meta-approved template exactly.
 * The three {{...}} placeholders map 1:1 to the WhatsApp template variables,
 * in this order:  {{1}} car number, {{2}} bay, {{3}} service.
 */
export const MESSAGE_TEMPLATE_TEXT =
  'Dear customer,\n\nYour car {{CAR_NUMBER}} parked in {{BAY}} - service {{SERVICE}} has been completed.';

/**
 * The plate the customer sees in the message. Cars can sit on file before the
 * owner has typed their plates (the book starts with flats and phones); the
 * approved template always carries the three slots, so a missing plate sends
 * a single space — the slot renders blank, never an API error.
 */
export function messageCarNumber(carNumber: string | null | undefined): string {
  return carNumber && carNumber.trim() ? carNumber.trim() : ' ';
}

export function fillTemplate(text: string, p: SendParams): string {
  return text
    .replaceAll('{{CAR_NUMBER}}', messageCarNumber(p.carNumber))
    .replaceAll('{{BAY}}', p.bay && p.bay.trim() ? p.bay.trim() : 'your bay')
    .replaceAll('{{SERVICE}}', p.serviceName)
    .replaceAll('{{CUSTOMER_NAME}}', p.name?.trim() || 'Customer');
}

/** The ordered template parameters sent to the Cloud API. */
export function templateParams(p: SendParams): string[] {
  return [messageCarNumber(p.carNumber), p.bay && p.bay.trim() ? p.bay.trim() : 'your bay', p.serviceName];
}

/**
 * Send the "service completed" message.
 *
 * In `simulator` mode no network call is made — the caller stores the message
 * so it shows up in the app's Messages screen (and the worker can still demo
 * the whole flow while Meta approval is pending).
 *
 * In `live` mode this calls the official WhatsApp Cloud API using the
 * approved message template.
 */
export async function sendTheMessage(p: SendParams): Promise<SendResult> {
  const cfg = getWhatsappConfig();
  const params = templateParams(p);

  if (cfg.mode === 'simulator') {
    return {
      ok: true,
      messageId: `sim.${crypto.randomUUID()}`,
      error: null,
      mode: 'simulator',
      simulated: true,
    };
  }

  if (!cfg.configured) {
    return {
      ok: false,
      messageId: null,
      error:
        'WhatsApp is in live mode but not fully configured. Add the Phone number ID, access token and template name in Settings → WhatsApp.',
      mode: 'live',
      simulated: false,
    };
  }

  const url = `https://graph.facebook.com/${cfg.graphVersion}/${cfg.phoneNumberId}/messages`;
  const components: Record<string, unknown>[] = [
    { type: 'body', parameters: params.map((text) => ({ type: 'text', text })) },
  ];
  // The approved template carries an image header — its photo must be sent
  // every time, otherwise Meta answers "header: Format mismatch".
  if (p.photoUrl) components.unshift({ type: 'header', parameters: [{ type: 'image', image: { link: p.photoUrl } }] });
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: p.phone.replace(/^\+/, ''),
    type: 'template',
    template: {
      name: cfg.templateName,
      language: { code: cfg.templateLang ?? 'en' },
      components,
    },
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      messages?: { id: string }[];
      error?: { message?: string; code?: number; error_data?: { details?: string } };
    };
    if (!res.ok || !data.messages?.length) {
      const detail =
        data.error?.error_data?.details ?? data.error?.message ?? `WhatsApp API responded with ${res.status}`;
      return { ok: false, messageId: null, error: detail, mode: 'live', simulated: false };
    }
    return { ok: true, messageId: data.messages[0].id, error: null, mode: 'live', simulated: false };
  } catch (err) {
    return {
      ok: false,
      messageId: null,
      error: err instanceof Error ? err.message : 'Network error while calling the WhatsApp API',
      mode: 'live',
      simulated: false,
    };
  }
}
