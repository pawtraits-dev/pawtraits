/** Compound designs admin: small fetch helper and shared text. Client-safe. */
export const MIGRATION_MESSAGE = 'Run db/migrations/2026-12-04-compound-designs.sql in Supabase first.';

export interface ApiResult<T = any> { ok: boolean; status: number; data: T; unavailable: boolean }

/** Calls an admin compound route; never throws. */
export async function callApi<T = any>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const r = await fetch(url, init);
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data, unavailable: !!(data && data.unavailable) };
  } catch (e) {
    return { ok: false, status: 0, data: { error: e instanceof Error ? e.message : 'Could not reach the server' } as any, unavailable: false };
  }
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Turns an error response into lines of text for the screen. */
export function errorLines(data: any): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === 'object') {
      const m = (v as any).message;
      if (typeof m === 'string') out.push(m);
      else Object.entries(v).forEach(([k, x]) => out.push(`${k}: ${typeof x === 'string' ? x : JSON.stringify(x)}`));
    }
  };
  if (data?.error) add(data.error);
  if (data?.errors) add(data.errors);
  if (data?.problems) add(data.problems);
  return out.length ? out : ['Something went wrong. Try again.'];
}
