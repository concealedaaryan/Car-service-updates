/** Formatting helpers. Server timestamps are UTC "YYYY-MM-DD HH:MM:SS". */

export function parseServerDate(value: string | null | undefined): Date {
  if (!value) return new Date(NaN);
  if (value.includes('T')) return new Date(value.endsWith('Z') ? value : `${value}Z`);
  return new Date(`${value.replace(' ', 'T')}Z`);
}

export function timeAgo(value: string | null | undefined): string {
  const date = parseServerDate(value);
  if (Number.isNaN(date.getTime())) return '';
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function formatDateTime(value: string | null | undefined): string {
  const date = parseServerDate(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatTime(value: string | null | undefined): string {
  const date = parseServerDate(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function isToday(value: string | null | undefined): boolean {
  const date = parseServerDate(value);
  if (Number.isNaN(date.getTime())) return false;
  const now = new Date();
  return (
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear()
  );
}

/** Keeps digits while the worker types; the server normalises to E.164. */
export function cleanPhoneInput(value: string): string {
  return value.replace(/[^\d+\- ]/g, '').slice(0, 18);
}

export function prettyPhone(phone: string): string {
  const match = /^\+(\d{1,3})(\d+)$/.exec(phone);
  if (!match) return phone;
  const [, cc, rest] = match;
  if (cc === '91' && rest.length === 10) return `+91 ${rest.slice(0, 5)} ${rest.slice(5)}`;
  const groups = rest.replace(/(\d{3})(?=\d)/g, '$1 ').trim();
  return `+${cc} ${groups}`;
}

export function carPlate(carNumber: string): string {
  return carNumber.trim().toUpperCase();
}

/** "Ravi Kumar" → "RK" — for the small avatar chips. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/** How an account is described to the studio. */
export function roleLabel(role: 'admin' | 'worker'): string {
  return role === 'admin' ? 'Owner' : 'Floor staff';
}
