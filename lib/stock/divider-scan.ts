/**
 * Breed divider card scans (pure: no database, no network).
 * Printed cards link to /browse?type=dogs|cats&breed=<breed id>&src=divider. Middleware sends exactly that
 * request to /d/<breed id>, which records the scan and lands the shopper on the same breed page.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: string | null | undefined): v is string => !!v && UUID_RE.test(v);

/** Next.js link prefetches and RSC data fetches: not a person arriving, never recorded */
export function isPrefetchRequest(headers: { get(name: string): string | null }): boolean {
  const purpose = `${headers.get('purpose') ?? ''} ${headers.get('sec-purpose') ?? ''}`.toLowerCase();
  return !!headers.get('next-router-prefetch') || !!headers.get('rsc') || purpose.includes('prefetch');
}

/** 'dogs' | 'cats' from the printed link's type, otherwise null */
export function browseTypeParam(v: string | null | undefined): 'dogs' | 'cats' | null {
  return v === 'cats' ? 'cats' : v === 'dogs' ? 'dogs' : null;
}

/**
 * Middleware decision. For a real GET navigation to /browse carrying src=divider and a valid breed id,
 * returns the path and query to redirect to (/d/<id>?type=...). Anything else returns null (untouched).
 */
export function dividerRedirect(url: string | URL, headers: { get(name: string): string | null }, method = 'GET'): string | null {
  try {
    if (method !== 'GET') return null;
    const u = typeof url === 'string' ? new URL(url, 'https://x.invalid') : url;
    if (u.pathname !== '/browse') return null;
    if (u.searchParams.get('src') !== 'divider') return null;
    const breed = u.searchParams.get('breed');
    if (!isUuid(breed)) return null;
    if (isPrefetchRequest(headers)) return null;
    const type = browseTypeParam(u.searchParams.get('type'));
    return `/d/${breed.toLowerCase()}${type ? `?type=${type}` : ''}`;
  } catch {
    return null;
  }
}

/** Where the shopper lands after a scan is recorded: the breed page, without src=divider so it cannot loop */
export function dividerDestination(breedId: string | null, type: 'dogs' | 'cats' | null): string {
  const p = new URLSearchParams();
  if (type) p.set('type', type);
  if (breedId) p.set('breed', breedId);
  if (breedId) { p.set('utm_source', 'stall'); p.set('utm_medium', 'divider'); }
  const q = p.toString();
  return q ? `/browse?${q}` : '/browse';
}

// ---- Report roll-ups -------------------------------------------------------------------------

export interface DividerScanRow {
  breed_id: string | null;
  visitor_id: string | null;
  ip_hash: string | null;
  created_at: string;
}

export interface DividerBreedCount { breed_id: string | null; scans: number; visitors: number; last_at: string | null }

/** Card scans and distinct visitors per breed (visitor id, or the IP hash when there is none) */
export function rollUpDividerScans(rows: DividerScanRow[]): DividerBreedCount[] {
  const byBreed = new Map<string, { breed_id: string | null; scans: number; who: Set<string>; last_at: string | null }>();
  for (const r of rows) {
    const key = r.breed_id ?? '';
    const agg = byBreed.get(key) ?? { breed_id: r.breed_id, scans: 0, who: new Set<string>(), last_at: null };
    agg.scans++;
    if (r.created_at && (!agg.last_at || r.created_at > agg.last_at)) agg.last_at = r.created_at;
    const who = r.visitor_id || r.ip_hash;
    if (who) agg.who.add(who);
    byBreed.set(key, agg);
  }
  return Array.from(byBreed.values())
    .map(a => ({ breed_id: a.breed_id, scans: a.scans, visitors: a.who.size, last_at: a.last_at }))
    .sort((a, b) => b.scans - a.scans || b.visitors - a.visitors || String(b.last_at).localeCompare(String(a.last_at)));
}

/** Card scans per day (UK date), newest first */
export function dividerScansByDay(rows: Array<{ created_at: string }>): Array<{ day: string; scans: number }> {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });
  const byDay = new Map<string, number>();
  for (const r of rows) {
    const t = new Date(r.created_at);
    if (isNaN(t.getTime())) continue;
    const day = fmt.format(t);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }
  return Array.from(byDay.entries()).map(([day, scans]) => ({ day, scans })).sort((a, b) => b.day.localeCompare(a.day));
}
