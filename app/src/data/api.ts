import type { AuthResponse, ProblemDetails } from '@home/shared';
import { storage } from './storage';

/** 開發時：網頁／iOS 模擬器用 localhost；Android 模擬器用 10.0.2.2；實機用電腦的區網 IP（EXPO_PUBLIC_API_URL） */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

const ACCESS = 'auth.access';
const REFRESH = 'auth.refresh';

export class ApiError extends Error {
  constructor(public readonly problem: ProblemDetails) {
    super(problem.title);
  }
  get status() {
    return this.problem.status;
  }
  /** 欄位錯誤（第一則），直接顯示在欄位下方 */
  field(name: string): string | undefined {
    return this.problem.errors?.[name]?.[0];
  }
}

let accessToken: string | null = null;
let onSignedOut: (() => void) | null = null;

export const tokens = {
  async load() {
    accessToken = await storage.get(ACCESS);
    return accessToken;
  },
  async save(r: Pick<AuthResponse, 'accessToken' | 'refreshToken'>) {
    accessToken = r.accessToken;
    await storage.set(ACCESS, r.accessToken);
    await storage.set(REFRESH, r.refreshToken);
  },
  async clear() {
    accessToken = null;
    await storage.set(ACCESS, null);
    await storage.set(REFRESH, null);
  },
  get access() {
    return accessToken;
  },
  onSignedOut(cb: (() => void) | null) {
    onSignedOut = cb;
  },
};

let refreshing: Promise<boolean> | null = null;
async function refreshTokens(): Promise<boolean> {
  refreshing ??= (async () => {
    const refreshToken = await storage.get(REFRESH);
    if (!refreshToken) return false;
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    }).catch(() => null);
    if (!res?.ok) return false;
    await tokens.save(await res.json());
    return true;
  })().finally(() => (refreshing = null));
  return refreshing;
}

export async function api<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError({ type: 'network', title: '無法連線，請確認網路後再試', status: 0 });
  }
  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refreshTokens()) return api<T>(method, path, body, false);
    await tokens.clear();
    onSignedOut?.();
  }
  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as ProblemDetails | null;
    throw new ApiError(problem ?? { type: 'about:blank', title: '伺服器發生錯誤，請稍後再試', status: res.status });
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
