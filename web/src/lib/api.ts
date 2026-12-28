import type {
  Bay,
  BootstrapData,
  CountsSheet,
  CreateJobResult,
  Customer,
  ImportResult,
  ImportSheetInfo,
  Job,
  LedgerData,
  Message,
  Package,
  Service,
  SessionUser,
  SheetRow,
  Stats,
  StudioUser,
  WhatsappPublic,
} from './types';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }

  /** true when the request never reached the server (offline, Wi-Fi dropped). */
  get isOffline(): boolean {
    return this.status === 0;
  }
}

const TOKEN_KEY = 'dsu.token';

/**
 * Where the API lives. Empty means "the same origin as this page" — how the
 * app runs when the server serves the built web app itself (start.bat opens
 * http://localhost:4000, and the API is right there). The Vercel build sets
 * VITE_API_BASE (see web/vercel.json) to point at the hosted API.
 */
export const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/+$/, '');

/** An absolute URL for a file the API serves — the job photos live under /uploads. */
export function mediaUrl(path: string | null | undefined): string {
  if (!path) return '';
  if (/^https?:/i.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

/** Fired when the server says the session is over, so the app can show the lock screen. */
const SIGNED_OUT_EVENT = 'dsu:signed-out';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(options.headers as Record<string, string> | undefined) };
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new ApiError(0, "Can't reach the studio server. Check the Wi-Fi and try again.");
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    // An expired or revoked session sends everyone back to the lock screen.
    if (res.status === 401 && !path.startsWith('/api/auth/login')) {
      setToken(null);
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    }
    throw new ApiError(res.status, typeof data.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export interface CreateJobPayload {
  /** The car on file — absent when the worker typed a plate by hand. */
  customerId?: number;
  /** A plate typed by hand (temp plate or a car not on file): plate + bay. */
  manualCar?: { carNumber: string; bay?: string | null };
  /** One visit can carry several services — the server batches and sends ONE message. */
  services?: { serviceId: number; customLabel?: string | null }[];
  worker?: string;
  photo?: string | null;
  /** The bay picked in the flow — keeps the customer book current. */
  bay?: string | null;
  /** Typed label for the Custom service — counts as its own row. */
  customLabel?: string | null;
}

/** The API accepts booleans or 0/1 for the flag fields. */
export interface CustomerInput {
  name?: string | null;
  phone?: string;
  carNumber?: string;
  carModel?: string | null;
  bay?: string | null;
  whatsappOptIn?: number | boolean;
  notes?: string | null;
  packageName?: string | null;
  packageCleans?: number | null;
  /** Package 1–4 from the dropdown. */
  packageId?: number | null;
}

export interface ServiceInput {
  name?: string;
  description?: string | null;
  active?: number | boolean;
}

export const api = {
  auth: {
    /** The username and password are the whole sign-in — the server decides the role. */
    login: (username: string, pin: string) =>
      request<{ token: string; user: SessionUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, pin }),
      }),
    me: () => request<{ user: SessionUser }>('/api/auth/me'),
    logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  },

  users: {
    list: () => request<{ users: StudioUser[] }>('/api/users'),
    create: (body: { name: string; role: SessionUser['role']; username?: string; phone?: string; pin: string }) =>
      request<{ user: StudioUser }>('/api/users', { method: 'POST', body: JSON.stringify(body) }),
    update: (
      id: number,
      body: {
        name?: string;
        role?: SessionUser['role'];
        username?: string;
        phone?: string;
        pin?: string;
        active?: boolean;
      },
    ) => request<{ user: StudioUser }>(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    remove: (id: number) => request<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),
  },

  bootstrap: () => request<BootstrapData>('/api/bootstrap'),
  stats: () => request<{ stats: Stats; recentJobs: Job[] }>('/api/jobs/stats'),

  // services
  services: (all = false, counts = false) => {
    const search = new URLSearchParams();
    if (all) search.set('all', '1');
    if (counts) search.set('counts', '1');
    const qs = search.toString();
    return request<{ services: Service[] }>(`/api/services${qs ? `?${qs}` : ''}`);
  },
  createService: (body: ServiceInput) =>
    request<{ service: Service }>('/api/services', { method: 'POST', body: JSON.stringify(body) }),
  updateService: (id: number, body: ServiceInput) =>
    request<{ service: Service }>(`/api/services/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteService: (id: number) => request<{ ok: boolean }>(`/api/services/${id}`, { method: 'DELETE' }),

  // customers
  customers: (q?: string) =>
    request<{ customers: Customer[] }>(`/api/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  /** The cars parked in one bay — how the floor picks the right car. */
  customersByBay: (bay: string) =>
    request<{ customers: Customer[] }>(`/api/customers?bay=${encodeURIComponent(bay)}`),
  bays: () => request<{ bays: Bay[] }>('/api/bays'),
  createCustomer: (body: CustomerInput) =>
    request<{ customer: Customer }>('/api/customers', { method: 'POST', body: JSON.stringify(body) }),
  updateCustomer: (id: number, body: CustomerInput) =>
    request<{ customer: Customer }>(`/api/customers/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteCustomer: (id: number) => request<{ ok: boolean }>(`/api/customers/${id}`, { method: 'DELETE' }),

  // jobs
  jobs: (params: { q?: string; date?: 'today'; unsent?: boolean; limit?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set('q', params.q);
    if (params.date) search.set('date', params.date);
    if (params.unsent) search.set('unsent', '1');
    if (params.limit) search.set('limit', String(params.limit));
    const qs = search.toString();
    return request<{ jobs: Job[] }>(`/api/jobs${qs ? `?${qs}` : ''}`);
  },
  job: (id: number) =>
    request<{ job: Job; customer: Customer; service: Service; messages: Message[] }>(`/api/jobs/${id}`),
  /** The car's count sheet: rows = services, columns = days of the month. */
  counts: (customerId: number, month?: string) => {
    const qs = month ? `&month=${encodeURIComponent(month)}` : '';
    return request<CountsSheet>(`/api/jobs/counts?customerId=${customerId}${qs}`);
  },
  createJob: (payload: CreateJobPayload) =>
    request<CreateJobResult>('/api/jobs', { method: 'POST', body: JSON.stringify(payload) }),
  deleteJob: (id: number) => request<{ ok: boolean }>(`/api/jobs/${id}`, { method: 'DELETE' }),

  // messages
  messages: (params: { direction?: 'out' | 'in'; state?: string; q?: string; limit?: number } = {}) => {
    const search = new URLSearchParams();
    search.set('direction', params.direction ?? 'out');
    if (params.state) search.set('state', params.state);
    if (params.q) search.set('q', params.q);
    if (params.limit) search.set('limit', String(params.limit));
    return request<{ messages: Message[] }>(`/api/messages?${search.toString()}`);
  },
  /** The floor's view: flat number, status, time and the body — nothing else. */
  workerMessages: (params: { q?: string } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set('q', params.q);
    const qs = search.toString();
    return request<{ messages: Message[] }>(`/api/messages/worker${qs ? `?${qs}` : ''}`);
  },
  retryMessage: (id: number) =>
    request<{ ok: boolean; error: string | null; message: Message }>(`/api/messages/${id}/retry`, { method: 'POST' }),
  simulateInbound: (customerId: number, text: string) =>
    request<{ message: Message }>('/api/messages/simulate-inbound', {
      method: 'POST',
      body: JSON.stringify({ customerId, text }),
    }),

  // whatsapp settings
  whatsappSettings: () =>
    request<{ whatsapp: WhatsappPublic; webhookUrl: string }>('/api/settings/whatsapp'),
  updateWhatsappSettings: (patch: Record<string, string>) =>
    request<{ whatsapp: WhatsappPublic; webhookUrl: string }>('/api/settings/whatsapp', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  testWhatsapp: (phone: string) =>
    request<{ ok: boolean; error: string | null; mode: string; messageId: number; note?: string }>(
      '/api/settings/whatsapp/test',
      { method: 'POST', body: JSON.stringify({ phone }) },
    ),

  // packages 1–4
  packages: () => request<{ packages: Package[] }>('/api/packages'),

  // the studio's screenshot lists (waterless / interior / foam)
  sheets: () => request<{ sheets: SheetRow[] }>('/api/sheets'),
  sheetsHistory: (params: { type?: string; date?: string; limit?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.type) search.set('type', params.type);
    if (params.date) search.set('date', params.date);
    if (params.limit) search.set('limit', String(params.limit));
    return request<{ sheets: SheetRow[] }>(`/api/sheets/history?${search.toString()}`);
  },
  uploadSheet: (serviceType: string, image: string) =>
    request<{ sheet: SheetRow }>('/api/sheets', {
      method: 'POST',
      body: JSON.stringify({ serviceType, image }),
    }),
  deleteSheet: (id: number) => request<{ ok: boolean }>(`/api/sheets/${id}`, { method: 'DELETE' }),

  // the whole studio's book: every customer across the month
  ledger: (month?: string) =>
    request<LedgerData>(`/api/ledger${month ? `?month=${encodeURIComponent(month)}` : ''}`),

  // the owner's Excel / Google Sheets mirror
  /**
   * A real file download with the signed-in session (xlsx). Returns the blob so
   * the page can save it from JS.
   */
  download: async (path: string): Promise<Blob> => {
    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    let res: Response;
    try {
      res = await fetch(`${API_BASE}${path}`, { headers });
    } catch {
      throw new ApiError(0, "Can't reach the studio server. Check the Wi-Fi and try again.");
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new ApiError(res.status, typeof data.error === 'string' ? data.error : `Download failed (${res.status})`);
    }
    return res.blob();
  },
  exportToken: () => request<{ token: string }>('/api/export/token'),
  rotateExportToken: () => request<{ token: string }>('/api/export/token/rotate', { method: 'POST' }),

  // bring the owner's filled Excel into the database
  importCustomers: (dataUrl: string, sheet?: string) =>
    request<ImportResult>('/api/import/customers', {
      method: 'POST',
      body: JSON.stringify(sheet ? { file: dataUrl, sheet } : { file: dataUrl }),
    }),
  /** Dry run: list the workbook's tabs and what each one looks like, importing nothing. */
  listImportSheets: (dataUrl: string) =>
    request<{ sheets: ImportSheetInfo[] }>('/api/import/customers', {
      method: 'POST',
      body: JSON.stringify({ file: dataUrl, dryRun: true }),
    }),
};
