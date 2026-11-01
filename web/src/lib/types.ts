export interface Service {
  id: number;
  name: string;
  description: string | null;
  active: number;
  sort: number;
  /** Counted package key: waterless | foam | interior. Custom stays null. */
  code: string | null;
}

export interface Customer {
  id: number;
  name: string | null;
  /** Hidden from worker accounts — the server keeps the number to itself. */
  phone?: string;
  carNumber: string;
  bay: string | null;
  whatsappOptIn: number;
  notes: string | null;
  packageName: string | null;
  packageCleans: number | null;
  createdAt: string;
  updatedAt: string;
}

/** A bay row for the picker: the label and how many cars sit in it. */
export interface Bay {
  bay: string;
  cars: number;
}

/** One row of the wash-count sheet. */
export interface CountsRow {
  name: string;
  code: string | null;
  counts: Record<string, number>;
}

/** One car's count sheet for a month — the package spreadsheet. */
export interface CountsSheet {
  customerId: number;
  month: string;
  days: number;
  rows: CountsRow[];
  totals: Record<string, number>;
  used: number;
  package: { name: string | null; cleans: number | null } | null;
  remaining: number | null;
}

export interface Job {
  id: number;
  customerId: number;
  serviceId: number;
  serviceName: string;
  worker: string | null;
  photoPath: string | null;
  status: string;
  /** Typed label for the Custom service — shows instead of "Custom". */
  customLabel?: string | null;
  createdAt: string;
  customerName: string | null;
  customerPhone: string;
  carNumber: string;
  bay: string | null;
  messageState: string | null;
  messageId: number | null;
}

export interface Message {
  id: number;
  jobId: number | null;
  customerId: number | null;
  phone: string;
  toName: string | null;
  body: string;
  template: string;
  params: string;
  mode: string;
  direction: 'out' | 'in';
  state: string;
  error: string | null;
  wamid: string | null;
  createdAt: string;
  updatedAt: string;
  carNumber?: string | null;
  bay?: string | null;
  customerName?: string | null;
  serviceName?: string | null;
}

export interface WhatsappPublic {
  mode: 'simulator' | 'live';
  phoneNumberId: string | null;
  tokenSaved: boolean;
  graphVersion: string | null;
  templateName: string | null;
  templateLang: string | null;
  verifyToken: string | null;
  configured: boolean;
  needsSetup: boolean;
}

export interface BootstrapData {
  studio: { name: string };
  whatsapp: WhatsappPublic;
  services: Service[];
  defaultDialCode: string;
  counters: { unsentJobs: number };
}

export interface Stats {
  jobsToday: number;
  jobsTotal: number;
  customers: number;
  failedMessages: number;
  unsentJobs: number;
}

export interface CreateJobResult {
  job: Job;
  customer: Customer;
  service: Service;
  message: Message | null;
  warning: string | null;
}

/** Who is signed in on this phone. */
export interface SessionUser {
  id: number;
  name: string;
  role: 'admin' | 'worker';
}

/** A sign-in account, as the owner sees it in Settings → Team. */
export interface StudioUser extends SessionUser {
  /** The ten digits this account signs in with. */
  phone: string | null;
  active: number;
  createdAt: string;
}
