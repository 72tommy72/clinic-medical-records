/** Thin client for the clinic API. Tokens live in localStorage; a 401 triggers one refresh. */

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api/v1';

const ACCESS_KEY = 'med.accessToken';
const REFRESH_KEY = 'med.refreshToken';

export const tokens = {
  get access() {
    return localStorage.getItem(ACCESS_KEY);
  },
  get refresh() {
    return localStorage.getItem(REFRESH_KEY);
  },
  set(access: string, refresh: string) {
    localStorage.setItem(ACCESS_KEY, access);
    localStorage.setItem(REFRESH_KEY, refresh);
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

export class ApiError extends Error {
  status: number;
  /** The API's machine code, when it sends one; the status is the fallback. */
  code?: string;
  /** Structured context the API attached (which doctors block a close, for instance). */
  details?: unknown;
  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  auth?: boolean;
};

function buildUrl(path: string, query?: Options['query']) {
  const url = new URL(BASE + path, window.location.origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
    }
  }
  return url.pathname + url.search;
}

async function raw(path: string, options: Options): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && tokens.access) headers.Authorization = `Bearer ${tokens.access}`;
  return fetch(buildUrl(path, options.query), {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

async function errorFrom(res: Response): Promise<ApiError> {
  let message = res.statusText;
  let code: string | undefined;
  let details: unknown;
  try {
    const data = await res.json();
    message = Array.isArray(data.message) ? data.message.join(', ') : (data.message ?? message);
    if (typeof data.code === 'string') code = data.code;
    details = data.details;
  } catch {
    /* body was not JSON */
  }
  return new ApiError(res.status, message, code, details);
}

let refreshing: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  const refreshToken = tokens.refresh;
  if (!refreshToken) return false;
  const res = await fetch(buildUrl('/auth/refresh'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) {
    tokens.clear();
    return false;
  }
  const data = (await res.json()) as { accessToken: string; refreshToken: string };
  tokens.set(data.accessToken, data.refreshToken);
  return true;
}

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  let res = await raw(path, options);
  if (res.status === 401 && options.auth !== false) {
    refreshing ??= refreshTokens().finally(() => {
      refreshing = null;
    });
    const ok = await refreshing;
    if (ok) res = await raw(path, options);
  }
  if (!res.ok) throw await errorFrom(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/**
 * Open a server-rendered print page (invoice, receipt, prescription) in a new tab.
 * A plain link would carry no bearer token, so the page is fetched with the session
 * and handed to the browser as a blob; the tab prints it or saves it as PDF.
 * Returns false when the browser blocked the new tab.
 */
export async function openPrintPage(path: string, query?: Options['query']): Promise<boolean> {
  const res = await raw(path, { query });
  if (!res.ok) throw await errorFrom(res);
  const url = URL.createObjectURL(new Blob([await res.text()], { type: 'text/html' }));
  const tab = window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return tab !== null;
}

/**
 * Fetch a file with the session's token and hand it to the browser as a download.
 * A plain link would carry no bearer token, so the API would answer 401.
 */
export async function downloadFile(
  path: string,
  query: Record<string, string | number | boolean | undefined>,
  filename: string,
) {
  const res = await raw(path, { query });
  if (!res.ok) throw await errorFrom(res);
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const api = {
  get: <T>(path: string, query?: Options['query']) => request<T>(path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  /** Raw response for the server-rendered print pages and file downloads. */
  getRaw: (path: string, query?: Options['query']) => raw(path, { query }),
};
