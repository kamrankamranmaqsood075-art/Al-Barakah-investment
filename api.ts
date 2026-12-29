export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(path, {
    method: options.method ?? (options.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export function formatPkr(amount: number): string {
  const n = Number(amount || 0);
  return `PKR ${n.toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-PK', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function formatElapsed(iso: string, nowMs: number = Date.now()): string {
  const start = Date.parse(iso);
  if (!Number.isFinite(start)) return '0s';
  const diffSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function formatCountdownHms(unlockTimeMs: number, nowMs: number = Date.now()): string {
  const remainingSec = Math.max(0, Math.floor((unlockTimeMs - nowMs) / 1000));
  const hrs = String(Math.floor(remainingSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((remainingSec % 3600) / 60)).padStart(2, '0');
  const secs = String(remainingSec % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

export function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Please select a PNG, JPEG, or WebP image file.'));
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      reject(new Error('Image size must be under 3 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function screenshotUrl(filename: string | null | undefined, token: string | null): string | null {
  if (!filename || !token) return null;
  return `/api/uploads/${encodeURIComponent(filename)}?token=${encodeURIComponent(token)}`;
}

export function maskMobileNumber(phone: string): string {
  if (!phone) return '****';
  const clean = phone.replace(/[^\d]/g, '');
  if (clean.length <= 8) {
    return clean.slice(0, 4) + '****';
  }
  const first = clean.slice(0, 4);
  const last = clean.slice(-4);
  return `${first}****${last}`;
}

