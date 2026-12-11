import { createClient } from '@supabase/supabase-js';
const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const configured = Boolean(url && key);
export const supabase = createClient(url || 'http://localhost', key || 'missing');
const configuredApi = import.meta.env.VITE_API_BASE_URL?.trim();
if (import.meta.env.PROD && (!configuredApi || configuredApi.startsWith('http://localhost') || configuredApi.startsWith('http://127.0.0.1'))) {
  throw new Error('VITE_API_BASE_URL must point to the deployed FastAPI backend in production.');
}
export const API = (configuredApi || 'http://localhost:8000').replace(/\/$/, '');
export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`Could not read the authentication session: ${error.message}`);
  if (!data.session?.access_token) throw new Error('Sign in before using this API.');
  const res = await fetch(`${API}/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}`, ...(init.headers || {}) } });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(typeof b.detail === 'string' ? b.detail : `Request failed (${res.status})`); }
  return res.headers.get('content-type')?.includes('json') ? res.json() : (res.text() as any);
}
export const q = async <T,>(p: PromiseLike<{ data: T | null; error: any }>): Promise<T> => { const { data, error } = await p; if (error) throw new Error(error.message); return data as T; };
