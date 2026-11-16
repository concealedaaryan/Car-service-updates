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
<<<<<<< HEAD
 * Message body — the Meta-approved template (English), word for word. Every
 * customer receives this exact text; the only slot is {{SERVICE}}, filled
 * with the service(s) done on this visit.
 */
export const MESSAGE_TEMPLATE_TEXT = `Good Morning,
{{SERVICE}} is complete for your car and it is ready for you.
Wishing you a safe drive and a great day ahead.`;
=======
 * Message body — the Meta-approved "waterless" template (English), word for
 * word. It carries no variables: every customer receives this exact text with
 * the job's photo as the header image and the studio website button.
 */
export const MESSAGE_TEMPLATE_TEXT = `Good Morning 🌞,
Your car 🚗 got our full care and attention today, and it's looking spotless.
✨ Hand-polished for a deep, mirror-like shine
💧 Waterless wash that protected your paint and saved 200 litres of water
🛡️ Swirl-free finish, gentle on your paint
Wishing you a safe drive and a great day ahead! 🙏`;

/**
 * A car can sit on file before the owner has typed its plate; the plate no
 * longer appears in the message (the approved template has no slots), but the
 * helper stays for the previews and labels that mention the car.
 */
export function messageCarNumber(carNumber: string | null | undefined): string {
  return carNumber && carNumber.trim() ? carNumber.trim() : ' ';
}
>>>>>>> origin/main

export function fillTemplate(text: string, p: SendParams): string {
  return text
    .replaceAll('{{CAR_NUMBER}}', messageCarNumber(p.carNumber))
    .replaceAll('{{BAY}}', p.bay && p.bay.trim() ? p.bay.trim() : 'your bay')
    .replaceAll('{{SERVICE}}', p.serviceName)
    .replaceAll('{{CUSTOMER_NAME}}', p.name?.trim() || 'Customer');
}

<<<<<<< HEAD
/** One body parameter — the service string (one service or several joined with " & "). */
export function templateParams(p: SendParams): string[] {
  return [p.serviceName];
=======
/** The approved template has no body variables — nothing is filled in. */
export function templateParams(_p: SendParams): string[] {
  return [];
>>>>>>> origin/main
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
<<<<<<< HEAD
  // The body carries one parameter — the service string — and the image header
  // carries the after-service photo. Meta rejects the send when the parameter
  // count does not match the approved template, so exactly one body parameter
  // goes out every time.
  const components: Record<string, unknown>[] = [
    { type: 'body', parameters: params.map((text) => ({ type: 'text', text })) },
  ];
=======
  // The approved template's only variable part is the image header — the car
  // photo. Its link must be sent every time, otherwise Meta answers
  // "header: Format mismatch". The body text and website button live in the
  // template itself and are sent by Meta unchanged.
  const components: Record<string, unknown>[] = [];
>>>>>>> origin/main
  if (p.photoUrl) components.push({ type: 'header', parameters: [{ type: 'image', image: { link: p.photoUrl } }] });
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
