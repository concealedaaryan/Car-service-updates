import { api, type CreateJobPayload } from './api';

/**
 * Offline spool: when a worker finishes a car in a spot with no signal, the
 * job (photo included) is stored on the phone and pushed to the server the
 * moment it comes back. Nothing about the send-the-customer-a-message flow
 * changes — the job is created exactly as if it had gone through the screen.
 */

const KEY = 'dsu.pendingJobs.v1';

export interface QueuedJob {
  id: string;
  queuedAt: number;
  attempts: number;
  lastError?: string;
  customerLabel: string;
  serviceName: string;
  payload: CreateJobPayload;
}

function read(): QueuedJob[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedJob[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(items: QueuedJob[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new Event('dsu:pending'));
}

export function pendingJobs(): QueuedJob[] {
  return read();
}

export function queueJob(item: Omit<QueuedJob, 'id' | 'queuedAt' | 'attempts'>): QueuedJob {
  const entry: QueuedJob = { ...item, id: crypto.randomUUID(), queuedAt: Date.now(), attempts: 0 };
  write([...read(), entry]);
  return entry;
}

export function removeQueuedJob(id: string) {
  write(read().filter((job) => job.id !== id));
}

export function updateQueuedJob(id: string, patch: Partial<QueuedJob>) {
  write(read().map((job) => (job.id === id ? { ...job, ...patch } : job)));
}

export interface FlushResult {
  sent: number;
  failed: number;
  remaining: number;
}

/** Pushes everything queued. Safe to call often — it no-ops when empty. */
export async function flushPendingJobs(
  onResult?: (result: { ok: boolean; job: QueuedJob; error?: string }) => void,
): Promise<FlushResult> {
  const items = read();
  let sent = 0;
  let failed = 0;

  for (const item of items) {
    try {
      await api.createJob(item.payload);
      removeQueuedJob(item.id);
      sent += 1;
      onResult?.({ ok: true, job: item });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      const offline = typeof err === 'object' && err !== null && 'isOffline' in err && (err as { isOffline: boolean }).isOffline;
      if (offline) {
        // still no connection — keep everything for the next attempt
        failed += 1;
        break;
      }
      updateQueuedJob(item.id, { attempts: item.attempts + 1, lastError: message });
      failed += 1;
      onResult?.({ ok: false, job: item, error: message });
    }
  }

  const remaining = read().length;
  if (sent) window.dispatchEvent(new Event('dsu:pending'));
  return { sent, failed, remaining };
}
