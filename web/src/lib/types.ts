export interface Service {
  id: number;
  name: string;
  description: string | null;
  active: number;
  sort: number;
  /** Counted package key: waterless | foam | interior. Custom stays null. */
  code: string | null;
  /** How many times this service was done — only when the counts are asked for. */
  count?: number;
}

export interface Customer {
  id: number;
  name: string | null;
  /** Hidden from worker accounts — the server keeps the number to itself. */
  phone?: string;
  carNumber: string;
  /** Free text, e.g. "Swift VXi" — shown under the plate. */
  carModel: string | null;
  bay: string | null;
  whatsappOptIn: number;
  notes: string | null;
  packageName: string | null;
  packageCleans: number | null;
  /** Package 1–4 the customer is signed on to. */
  packageId?: number | null;
  createdAt: string;
  updatedAt: string;
}

/** One of the four packages the owner picks from by number. */
export interface Package {
  id: number;
  sort: number;
  label: string;
  name: string;
  description: string | null;
  waterlessLimit: number;
  interiorLimit: number;
  foamLimit: number;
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
  package:
    | { id: number; label: string; name: string; description: string | null; cleans: number }
    | { id?: number; label?: string; name: string | null; description?: string | null; cleans: number | null }
    | null;
  limits: { waterless: number; interior: number; foam: number } & Record<string, number>;
  remainingByService: Record<string, number | null>;
  remaining: number | null;
}

/** Job and batch: one visit can carry several services at once. */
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
  /** All job rows of one visit share this id. */
  batchId?: string | null;
  createdAt: string;
  customerName: string | null;
  customerPhone: string;
  carNumber: string;
  /** The car's model, e.g. "Swift VXi" — shown under the plate. */
  carModel: string | null;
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
  packages: Package[];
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
  jobs: Job[];
  customer: Customer;
  service: { id: number; name: string; code: string | null };
  services: string[];
  message: Message | null;
  warning: string | null;
}

/* ---- database / ledger ---- */

export interface LedgerRow {
  name: string;
  /** The book's shorthand — WWW, Foam wash, Interior. */
  label: string;
  code: string | null;
  counts: Record<string, number>;
  total: number;
  limit: number | null;
  left: number | null;
}

export interface LedgerCar {
  id: number;
  carNumber: string;
  /** The owner of this plate. */
  name: string | null;
  phone: string | null;
  carModel: string | null;
  notes: string | null;
  package: { id: number; label: string; name: string; description: string | null } | null;
  rows: LedgerRow[];
}

/** One flat — every car parked in it. */
export interface LedgerBlock {
  key: string;
  /** The flat number; null when the car has no flat on file. */
  bay: string | null;
  cars: LedgerCar[];
  total: number;
}

export interface LedgerData {
  month: string;
  days: number;
  blocks: LedgerBlock[];
}

/** An uploaded screenshot of one kind of sheet the studio works from. */
export interface SheetRow {
  id: number;
  serviceType: string;
  path: string;
  uploadedBy: string | null;
  createdAt: string;
}

export interface ImportResult {
  inserted: { customers: number; cars: number };
  updated: number;
  skipped: { row: number; reason: string }[];
  warnings?: { row: number; text: string }[];
  /** The workbook tab the rows came from. */
  sheet?: string;
  count: number;
}

/** One tab of an uploaded workbook, as the dry run describes it. */
export interface ImportSheetInfo {
  name: string;
  rows: number;
  kind: 'cars' | 'plate-less' | 'phone-flat' | 'unrecognized';
  headerRow: number | null;
}

export interface CustomerVisit {
  day: string;
  at: string;
  services: string;
  worker: string | null;
  photoPath: string | null;
  state: string | null;
}

/** Who is signed in on this phone. */
export interface SessionUser {
  id: number;
  name: string;
  role: 'admin' | 'worker';
}

/** A sign-in account, as the owner sees it in Settings → Team. */
export interface StudioUser extends SessionUser {
  /** How the account signs in — a username, or the ten digits of its phone. */
  username: string | null;
  /** The ten digits this account signs in with, when it has no username. */
  phone: string | null;
  active: number;
  createdAt: string;
}
