/** Breed divider card scans: middleware decision, destination, report roll-ups. Run: npx tsx scripts/test-divider-scan.ts */
import assert from 'node:assert/strict';
import { dividerRedirect, dividerDestination, isPrefetchRequest, rollUpDividerScans, dividerScansByDay } from '../lib/stock/divider-scan';

export {};
let passed = 0;
const t = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name); throw e; } };
const H = (o: Record<string, string> = {}) => new Headers(o);
const ID = '0b6e3c1a-5d2f-4c8e-9a47-1f2e3d4c5b6a';
const card = (q: string) => `https://www.pawtraits.pics/browse?${q}`;

t('printed dog card link is redirected to /d', () => {
  assert.equal(dividerRedirect(card(`type=dogs&breed=${ID}&src=divider`), H()), `/d/${ID}?type=dogs`);
});
t('printed cat card link keeps its type', () => {
  assert.equal(dividerRedirect(card(`type=cats&breed=${ID}&src=divider`), H()), `/d/${ID}?type=cats`);
});
t('upper-case id is lower-cased', () => {
  assert.equal(dividerRedirect(card(`type=dogs&breed=${ID.toUpperCase()}&src=divider`), H()), `/d/${ID}?type=dogs`);
});
t('no or odd type: still redirected, type left for the route to work out', () => {
  assert.equal(dividerRedirect(card(`breed=${ID}&src=divider`), H()), `/d/${ID}`);
  assert.equal(dividerRedirect(card(`type=themes&breed=${ID}&src=divider`), H()), `/d/${ID}`);
});
t('prefetch and data fetches are not redirected or recorded', () => {
  const u = card(`type=dogs&breed=${ID}&src=divider`);
  assert.equal(dividerRedirect(u, H({ 'next-router-prefetch': '1' })), null);
  assert.equal(dividerRedirect(u, H({ purpose: 'prefetch' })), null);
  assert.equal(dividerRedirect(u, H({ 'sec-purpose': 'prefetch;prerender' })), null);
  assert.equal(dividerRedirect(u, H({ rsc: '1' })), null);
  assert.equal(isPrefetchRequest(H()), false);
});
t('HEAD and other methods are not redirected', () => {
  assert.equal(dividerRedirect(card(`type=dogs&breed=${ID}&src=divider`), H(), 'HEAD'), null);
  assert.equal(dividerRedirect(card(`type=dogs&breed=${ID}&src=divider`), H(), 'POST'), null);
});
t('no src, other src, other path, bad or missing breed: untouched', () => {
  assert.equal(dividerRedirect(card(`type=dogs&breed=${ID}`), H()), null);
  assert.equal(dividerRedirect(card(`type=dogs&breed=${ID}&src=qr`), H()), null);
  assert.equal(dividerRedirect(`https://www.pawtraits.pics/customise?breed=${ID}&src=divider`, H()), null);
  assert.equal(dividerRedirect(card('type=dogs&breed=not-a-uuid&src=divider'), H()), null);
  assert.equal(dividerRedirect(card('type=dogs&src=divider'), H()), null);
  assert.equal(dividerRedirect('::not a url::', H()), null);
});
t('a URL object works too', () => {
  assert.equal(dividerRedirect(new URL(card(`type=dogs&breed=${ID}&src=divider`)), H()), `/d/${ID}?type=dogs`);
});
t('final destination: breed page, same names, no src=divider', () => {
  const d = dividerDestination(ID, 'cats');
  assert.equal(d, `/browse?type=cats&breed=${ID}&utm_source=stall&utm_medium=divider`);
  assert.ok(!d.includes('src=divider'));
  assert.equal(dividerDestination(ID, null), `/browse?breed=${ID}&utm_source=stall&utm_medium=divider`);
  assert.equal(dividerDestination(null, 'dogs'), '/browse?type=dogs');
  assert.equal(dividerDestination(null, null), '/browse');
  // the destination is never redirected again
  assert.equal(dividerRedirect(`https://x.test${d}`, H()), null);
});
t('roll-up: scans and distinct visitors per breed, ip hash when no visitor', () => {
  const r = (breed_id: string | null, visitor_id: string | null, ip_hash: string | null = null, created_at = '2026-12-01T10:00:00Z') => ({ breed_id, visitor_id, ip_hash, created_at });
  const out = rollUpDividerScans([r('a', 'v1'), r('a', 'v1'), r('a', 'v2'), r('b', null, 'ip1'), r('b', null, 'ip1'), r('b', null, 'ip2'), r('b', null, null), r(null, 'v9')]);
  const a = out.find(x => x.breed_id === 'a')!, b = out.find(x => x.breed_id === 'b')!, n = out.find(x => x.breed_id === null)!;
  assert.deepEqual([a.scans, a.visitors], [3, 2]);
  assert.deepEqual([b.scans, b.visitors], [4, 2]);
  assert.deepEqual([n.scans, n.visitors], [1, 1]);
  assert.deepEqual(rollUpDividerScans([]), []);
});
t('roll-up: most scanned breed first, with the time of its last scan', () => {
  const r = (breed_id: string, created_at: string) => ({ breed_id, visitor_id: null, ip_hash: null, created_at });
  const out = rollUpDividerScans([r('lab', '2026-12-01T10:00:00Z'), r('pug', '2026-12-01T09:00:00Z'), r('pug', '2026-12-01T12:30:00Z'), r('pug', '2026-11-30T08:00:00Z')]);
  assert.deepEqual(out.map(x => [x.breed_id, x.scans, x.last_at]), [['pug', 3, '2026-12-01T12:30:00Z'], ['lab', 1, '2026-12-01T10:00:00Z']]);
});
t('by day: UK dates, newest first', () => {
  const d = dividerScansByDay([{ created_at: '2026-11-29T10:00:00Z' }, { created_at: '2026-12-01T09:00:00Z' }, { created_at: '2026-12-01T23:30:00Z' }, { created_at: '2026-07-01T23:30:00Z' }, { created_at: 'bad' }]);
  assert.deepEqual(d, [{ day: '2026-12-01', scans: 2 }, { day: '2026-11-29', scans: 1 }, { day: '2026-07-02', scans: 1 }]);
  assert.deepEqual(dividerScansByDay([]), []);
});
console.log(`divider-scan: ${passed} passed`);
