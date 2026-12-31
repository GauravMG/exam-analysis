export interface ErrorDetail {
  path?: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: ErrorDetail[] | Record<string, unknown>,
  ) {
    super(message);
  }
  /** Field errors keyed by path (for forms). */
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    if (Array.isArray(this.details)) for (const d of this.details) if (d.path && !out[d.path]) out[d.path] = d.message;
    return out;
  }
  get detailMessages(): string[] {
    return Array.isArray(this.details) ? this.details.map((d) => d.message) : [];
  }
}

function csrfToken() {
  const m = document.cookie.match(/(?:^|;\s*)csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

let csrfReady: Promise<void> | null = null;
async function ensureCsrf() {
  if (csrfToken()) return;
  csrfReady ??= fetch('/api/auth/me', { credentials: 'include' }).then(() => undefined);
  await csrfReady;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  keepalive?: boolean;
}

export async function request<T = unknown>(url: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  if (method !== 'GET') await ensureCsrf();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30000);
  opts.signal?.addEventListener('abort', () => controller.abort());
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      credentials: 'include',
      keepalive: opts.keepalive,
      signal: controller.signal,
      headers: {
        ...(isForm || opts.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(method !== 'GET' ? { 'X-CSRF-Token': csrfToken() } : {}),
        ...opts.headers,
      },
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
    });
  } catch (e) {
    clearTimeout(timeout);
    throw new ApiError(0, (e as Error).name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR', 'Unable to reach the server. Check your internet connection.');
  }
  clearTimeout(timeout);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const err = (json as { error?: { code: string; message: string; details?: ErrorDetail[] } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Request failed (${res.status}).`, err?.details);
  }
  return json as T;
}

export const api = {
  get: <T>(url: string, opts?: RequestOptions) => request<{ data: T; meta?: PageMeta; summary?: unknown }>(url, opts),
  post: <T>(url: string, body?: unknown, opts?: RequestOptions) => request<{ data: T }>(url, { ...opts, method: 'POST', body }),
  put: <T>(url: string, body?: unknown, opts?: RequestOptions) => request<{ data: T }>(url, { ...opts, method: 'PUT', body }),
  patch: <T>(url: string, body?: unknown, opts?: RequestOptions) => request<{ data: T }>(url, { ...opts, method: 'PATCH', body }),
  delete: (url: string) => request<void>(url, { method: 'DELETE' }),
};

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function qs(params: Record<string, unknown>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Downloads a file from an authenticated endpoint. */
export async function download(url: string, filename?: string) {
  const res = await fetch(`/api${url}`, { credentials: 'include' });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      msg = (await res.json()).error.message;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, 'DOWNLOAD_FAILED', msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const name = filename ?? cd.match(/filename="?([^"]+)"?/)?.[1] ?? 'download';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong.');
