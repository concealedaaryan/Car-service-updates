/**
 * Shared domain types for the API.
 */

export type WhatsappMode = 'simulator' | 'live';

export type MessageState = 'sent' | 'delivered' | 'read' | 'failed';

export interface Service {
  id: number;
  name: string;
  description: string | null;
  active: number; // 0 | 1 (SQLite boolean)
  sort: number;
  /** Counted package key: waterless | foam | interior. Custom stays null. */
  code: string | null;
  createdAt?: string;
}

export interface Customer {
  id: number;
  name: string | null;
  phone: string; // E.164, e.g. +919876543210
  carNumber: string;
  /** Free text, e.g. "Swift VXi" — the model shown under the plate. */
  carModel: string | null;
  bay: string | null;
  whatsappOptIn: number; // 0 | 1
  notes: string | null;
  packageName: string | null;
  packageCleans: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface Job {
  id: number;
  customerId: number;
  serviceId: number;
  serviceName: string;
  worker: string | null;
  photoPath: string | null;
  status: 'completed';
  messageId: number | null;
  /** Typed label for the Custom tile — counts as its own row. */
  customLabel: string | null;
  createdAt: string;
}

export interface Message {
  id: number;
  jobId: number | null;
  customerId: number | null;
  phone: string;
  toName: string | null;
  body: string;
  template: string;
  params: string; // JSON array
  mode: WhatsappMode;
  state: MessageState;
  error: string | null;
  wamid: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappConfig {
  mode: WhatsappMode;
  phoneNumberId: string | null;
  accessToken: string | null;
  graphVersion: string | null;
  templateName: string | null;
  templateLang: string | null;
  verifyToken: string | null;
  configured: boolean;
  /** true when none of the credentials are filled in (still in setup). */
  needsSetup: boolean;
}
