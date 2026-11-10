import { Router } from 'express';
import { sendServiceMessage } from '../send.js';
import { absoluteUploadUrl, copySamplePhoto } from '../photos.js';
import { getWhatsappConfig, publicWhatsappConfig, updateWhatsappConfig } from '../settings.js';
import { isValidPhone, normalizePhone } from '../util.js';

const router = Router();

function webhookUrl(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const base = process.env.PUBLIC_URL?.replace(/\/$/, '') ?? `${req.protocol}://${req.get('host')}`;
  return `${base}/api/whatsapp/webhook`;
}

/** GET /api/settings/whatsapp */
router.get('/whatsapp', (req, res) => {
  res.json({ whatsapp: publicWhatsappConfig(), webhookUrl: webhookUrl(req) });
});

/** PUT /api/settings/whatsapp — partial update. */
router.put('/whatsapp', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  updateWhatsappConfig({
    mode: body.mode !== undefined ? String(body.mode) : undefined,
    phoneNumberId: body.phoneNumberId !== undefined ? String(body.phoneNumberId) : undefined,
    accessToken: body.accessToken !== undefined ? String(body.accessToken) : undefined,
    graphVersion: body.graphVersion !== undefined ? String(body.graphVersion) : undefined,
    templateName: body.templateName !== undefined ? String(body.templateName) : undefined,
    templateLang: body.templateLang !== undefined ? String(body.templateLang) : undefined,
    verifyToken: body.verifyToken !== undefined ? String(body.verifyToken) : undefined,
  });
  res.json({ whatsapp: publicWhatsappConfig(), webhookUrl: webhookUrl(req) });
});

/**
 * POST /api/settings/whatsapp/test — sends a sample "service completed"
 * message to the given phone so the studio can confirm the connection.
 */
router.post('/whatsapp/test', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const phone = normalizePhone(String(body.phone ?? ''), process.env.DEFAULT_DIAL_CODE ?? '91');
  if (!isValidPhone(phone)) {
    return res.status(400).json({ error: 'Enter a valid phone number with country code, e.g. +91 98765 43210' });
  }
  const cfg = getWhatsappConfig();
  // The template carries an image header, so the test sends the bundled sample
  // photo exactly as a real job would carry its after-service photo.
  const sampleUrl = absoluteUploadUrl(
    copySamplePhoto(),
    process.env.PUBLIC_URL?.replace(/\/$/, '') ?? `${req.protocol}://${req.get('host')}`,
  );
  const result = await sendServiceMessage({
    jobId: null,
    customerId: null,
    phone,
    name: 'Test customer',
    carNumber: 'KA01AB1234',
    bay: 'Bay 1',
    serviceName: 'Ceramic Coating',
    photoUrl: sampleUrl,
  });
  res.json({
    ok: result.ok,
    error: result.error,
    mode: cfg.mode,
    messageId: result.messageId,
    note:
      cfg.mode === 'simulator'
        ? 'Simulator mode: the test message was recorded. Open Messages to see what the customer would receive.'
        : undefined,
  });
});

export default router;
