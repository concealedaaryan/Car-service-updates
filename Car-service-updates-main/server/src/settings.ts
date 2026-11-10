import db from './db.js';

export interface WhatsappConfig {
  mode: 'simulator' | 'live';
  phoneNumberId: string | null;
  accessToken: string | null;
  graphVersion: string | null;
  templateName: string | null;
  templateLang: string | null;
  verifyToken: string | null;
  configured: boolean;
  needsSetup: boolean;
}

const SETTING_KEYS = [
  'whatsapp_mode',
  'whatsapp_phone_number_id',
  'whatsapp_access_token',
  'whatsapp_graph_version',
  'whatsapp_template_name',
  'whatsapp_template_lang',
  'whatsapp_verify_token',
] as const;

type SettingRow = { key: string; value: string | null };

function readSettings(): Record<string, string> {
  const rows = db.prepare(`SELECT key, value FROM settings`).all() as SettingRow[];
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value ?? '';
  return out;
}

/**
 * Effective WhatsApp config. Environment variables win (production deploys
 * should keep secrets in the environment); the database is used as a fallback
 * so the studio can finish setup from the app's Settings page.
 */
export function getWhatsappConfig(): WhatsappConfig {
  const s = readSettings();
  const pick = (env: string | undefined, key: string): string | null => {
    const value = (env && env.trim()) || s[key] || '';
    return value ? value.trim() : null;
  };

  const mode = (process.env.WHATSAPP_MODE?.trim() || s.whatsapp_mode || 'simulator') as 'simulator' | 'live';
  const cfg: WhatsappConfig = {
    mode: mode === 'live' ? 'live' : 'simulator',
    phoneNumberId: pick(process.env.WHATSAPP_PHONE_NUMBER_ID, 'whatsapp_phone_number_id'),
    accessToken: pick(process.env.WHATSAPP_ACCESS_TOKEN, 'whatsapp_access_token'),
    graphVersion: pick(process.env.WHATSAPP_GRAPH_VERSION, 'whatsapp_graph_version') ?? 'v21.0',
    templateName: pick(process.env.WHATSAPP_TEMPLATE, 'whatsapp_template_name'),
    templateLang: pick(process.env.WHATSAPP_TEMPLATE_LANG, 'whatsapp_template_lang') ?? 'en',
    verifyToken: pick(process.env.WHATSAPP_VERIFY_TOKEN, 'whatsapp_verify_token'),
    configured: false,
    needsSetup: false,
  };
  cfg.configured = Boolean(cfg.phoneNumberId && cfg.accessToken && cfg.templateName);
  cfg.needsSetup = !cfg.phoneNumberId && !cfg.accessToken && !cfg.templateName;
  return cfg;
}

/** Public view of the config — never exposes the access token. */
export function publicWhatsappConfig() {
  const c = getWhatsappConfig();
  return {
    mode: c.mode,
    phoneNumberId: c.phoneNumberId,
    tokenSaved: Boolean(c.accessToken),
    graphVersion: c.graphVersion,
    templateName: c.templateName,
    templateLang: c.templateLang,
    verifyToken: c.verifyToken,
    configured: c.configured,
    needsSetup: c.needsSetup,
  };
}

export interface ConfigPatch {
  mode?: string;
  phoneNumberId?: string;
  accessToken?: string;
  graphVersion?: string;
  templateName?: string;
  templateLang?: string;
  verifyToken?: string;
}

/** Update the DB-backed config. Only non-empty values overwrite. */
export function updateWhatsappConfig(patch: ConfigPatch) {
  const map: Record<keyof ConfigPatch, string> = {
    mode: 'whatsapp_mode',
    phoneNumberId: 'whatsapp_phone_number_id',
    accessToken: 'whatsapp_access_token',
    graphVersion: 'whatsapp_graph_version',
    templateName: 'whatsapp_template_name',
    templateLang: 'whatsapp_template_lang',
    verifyToken: 'whatsapp_verify_token',
  };
  const upsert = db.prepare(
    `INSERT INTO settings (key, value) VALUES (@key, @value)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );
  const tx = db.transaction(() => {
    for (const [field, key] of Object.entries(map) as [keyof ConfigPatch, string][]) {
      const raw = patch[field];
      if (raw === undefined) continue;
      if (field === 'mode') {
        const value = String(raw) === 'live' ? 'live' : 'simulator';
        upsert.run({ key, value });
        continue;
      }
      const value = String(raw).trim();
      if (value) upsert.run({ key, value });
    }
  });
  tx();
}

export { SETTING_KEYS };
