export interface Service {
  id: number;
  name: string;
  description: string | null;
  active: number;
  sort: number;
}

export interface Customer {
  id: number;
  name: string | null;
  phone: string;
  carNumber: string;
  bay: string | null;
  whatsappOptIn: number;
  notes: string | null;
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
  status: string;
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
