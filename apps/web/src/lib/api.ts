// Thin API client: server-side health probe plus client-side auth calls
// (Bearer JWT, stored in localStorage).
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  orgId: string | null;
  siteIds: string[];
  active: boolean;
}

export interface LoginResponse {
  token: string;
  user: AuthUser;
}

export async function checkHealth(): Promise<{ status: string }> {
  const res = await fetch(`${API_URL}/health`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`API health check failed: ${res.status}`);
  return (await res.json()) as { status: string };
}

export async function login(email: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (res.status === 401) throw new Error('Invalid email or password.');
  if (res.status === 429) throw new Error('Too many failed attempts. Please wait and try again.');
  if (!res.ok) throw new Error(`Sign in failed (${res.status}).`);
  const data = (await res.json()) as LoginResponse;
  storeToken(data.token);
  return data;
}

export async function getMe(token: string): Promise<AuthUser> {
  const res = await fetch(`${API_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Session check failed (${res.status}).`);
  return (await res.json()) as AuthUser;
}

const TOKEN_KEY = 'mos_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function storeToken(token: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_KEY);
}
