/**
 * Multi-buy saving: the more prints in one basket, the more comes off in total. A print is a stall print (the
 * print in hand, "stall_print_S|M|L|XL") or an online made-to-order physical print in one of the print media
 * (setting `multibuy_print_media`); stall and online prints are counted together. Pure and client-safe: the basket, the checkout and the server all use these
 * same functions, so the price shown is the price charged. The amounts are the admin setting
 * `stall_multibuy_pence` (lib/app-settings.ts), never written in code or copy.
 *
 * Setting shape: { "2": 500, "3": 1500 } = a count of stall prints → the TOTAL saving in pence at that count.
 * The highest count at or below the number of prints applies. {} switches the saving off.
 */
import { isStallProductId } from '@/lib/cart/items';

/** Most one basket may save: a guard against a slip when typing pounds as pence. */
export const MAX_MULTIBUY_PENCE = 5000;

/**
 * Media slugs (public.media.slug) whose made-to-order physical prints count towards the multi-buy saving.
 * Confirmed in db/migrations/2026-09-30-product-catalogue.sql (foamex) and 2026-11-10-print-range-and-xl.sql
 * (foam-print, art-paper, wood-frame, acrylic-block). Mugs, phone cases and downloads are not in the list.
 */
export const DEFAULT_MULTIBUY_PRINT_MEDIA: string[] = ['foamex', 'foam-print', 'art-paper', 'wood-frame', 'acrylic-block'];

/** Error message for an admin write of the print media list, or null when fine. */
export function validateMultibuyPrintMedia(raw: unknown): string | null {
  if (!Array.isArray(raw) || raw.length > 20) return 'Must be a list of up to 20 print media';
  if (!raw.every(v => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,59}$/.test(v))) return 'Each print medium must be a lower-case slug such as "art-paper"';
  return null;
}

/** Safe read of the setting: nothing stored (undefined) = the default print media; a stored value that cannot be used = [] (online prints off: never guess towards a saving). */
export function parseMultibuyPrintMedia(raw: unknown): string[] {
  if (raw === undefined) return [...DEFAULT_MULTIBUY_PRINT_MEDIA];
  if (validateMultibuyPrintMedia(raw)) return [];
  return Array.from(new Set(raw as string[]));
}

/** Is a product a made-to-order physical print in one of the print media? Never a download, mug or phone case. */
export function isMultibuyPrintProduct(productType: unknown, mediumSlug: unknown, printMedia: string[]): boolean {
  return productType === 'physical_print' && typeof mediumSlug === 'string' && printMedia.includes(mediumSlug);
}

export interface MultibuyTier { count: number; savingPence: number }

/** The shipped amounts: 2 prints save £5, 3 or more save £15 in total. Used when the setting has no row. */
export const DEFAULT_MULTIBUY_PENCE: Record<string, number> = { '2': 500, '3': 1500 };

/** Error message for an admin write, or null when fine. Whole non-negative pence, counts are integers from 2, a higher count never saves less. */
export function validateMultibuyPence(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'Must be an object of print counts and savings';
  const rows: Array<[number, number]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(k) || Number(k) < 2) return `"${k}": the number of prints must be a whole number from 2`;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return `${k} prints: the saving must be whole pence, 0 or more`;
    if (v > MAX_MULTIBUY_PENCE) return `${k} prints: the saving can be at most £${MAX_MULTIBUY_PENCE / 100} (check it is in pounds, not pence)`;
    rows.push([Number(k), v]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][1] < rows[i - 1][1]) return `${rows[i][0]} prints must not save less than ${rows[i - 1][0]} prints`;
  }
  return null;
}

/**
 * Safe read of the setting. Nothing stored (undefined/null) = the default amounts; stored but unusable = off
 * (never guess an amount of money). Returns tiers sorted by count.
 */
export function parseMultibuyTiers(raw: unknown): MultibuyTier[] {
  const value = raw === undefined || raw === null ? DEFAULT_MULTIBUY_PENCE : raw;
  if (validateMultibuyPence(value)) return [];
  return Object.entries(value as Record<string, number>)
    .map(([k, v]) => ({ count: Number(k), savingPence: v }))
    .sort((a, b) => a.count - b.count);
}

/** The uncapped saving the tiers give for a number of stall prints. */
function tierSaving(stallLineCount: number, tiers: MultibuyTier[]): number {
  let saving = 0;
  for (const t of tiers) if (t.count <= stallLineCount) saving = t.savingPence;
  return saving;
}

/** Pence saved for this many stall prints, never more than what those prints cost. */
export function stallMultibuySaving(stallLineCount: number, stallSubtotalPence: number, tiers: MultibuyTier[]): number {
  if (!Number.isFinite(stallLineCount) || !Number.isFinite(stallSubtotalPence)) return 0;
  const n = Math.floor(stallLineCount);
  return Math.max(0, Math.min(tierSaving(n, tiers), Math.max(0, Math.round(stallSubtotalPence))));
}

export interface MultibuyStep { addOne: true; totalSavingAfter: number; extraSaving: number }

/** What one more stall print would earn, or null (no prints yet, or one more changes nothing). */
export function nextMultibuyStep(stallLineCount: number, tiers: MultibuyTier[]): MultibuyStep | null {
  const n = Math.floor(stallLineCount);
  if (!(n >= 1)) return null;
  const now = tierSaving(n, tiers);
  const after = tierSaving(n + 1, tiers);
  return after > now ? { addOne: true, totalSavingAfter: after, extraSaving: after - now } : null;
}

/** Extra pence off when one more stall print (costing newPrintPence) joins a basket that already has these. */
export function marginalMultibuySaving(existingCount: number, existingSubtotalPence: number, newPrintPence: number, tiers: MultibuyTier[]): number {
  return stallMultibuySaving(existingCount + 1, existingSubtotalPence + newPrintPence, tiers) - stallMultibuySaving(existingCount, existingSubtotalPence, tiers);
}

/** The stall prints in a basket: how many lines and what they cost (a stall line is always quantity 1). */
export function basketStallSummary(items: Array<{ productId?: string | null; quantity?: number; pricing?: { sale_price?: number } | null }>): { count: number; subtotalPence: number } {
  let count = 0, subtotalPence = 0;
  for (const i of items) {
    if (!isStallProductId(i.productId)) continue;
    count++;
    subtotalPence += (i.pricing?.sale_price || 0) * (i.quantity || 1);
  }
  return { count, subtotalPence };
}

type BasketLine = { productId?: string | null; quantity?: number; pricing?: { sale_price?: number } | null; product?: any };

/** The medium slug of a basket line's product as the browser holds it (informational on the client; the server reads its own). */
function clientMediumSlug(product: any): string | undefined {
  return product?.medium?.slug ?? product?.media?.slug ?? undefined;
}

/**
 * The prints in a basket that count for the multi-buy saving: stall prints (one each) plus online made-to-order
 * physical prints in `printMedia` (by quantity), and what they cost. Browser side only; the server uses
 * serverPrintSummary with the products it loaded itself.
 */
export function basketPrintSummary(items: BasketLine[], printMedia: string[]): { count: number; subtotalPence: number; stallCount: number } {
  let count = 0, subtotalPence = 0, stallCount = 0;
  for (const i of items) {
    const qty = Math.max(1, Math.floor(i.quantity || 1));
    const price = i.pricing?.sale_price || 0;
    if (isStallProductId(i.productId)) { count++; stallCount++; subtotalPence += price * qty; continue; }
    if (!isMultibuyPrintProduct(i.product?.product_type, clientMediumSlug(i.product), printMedia)) continue;
    count += qty;
    subtotalPence += price * qty;
  }
  return { count, subtotalPence, stallCount };
}

/**
 * The same count from what the server loaded: verified stall prints plus online lines whose product (from the
 * products table, never the browser) is a physical print in `printMedia`. `unitPence` is the server's price per product.
 */
export function serverPrintSummary(input: {
  stallCount: number;
  stallTotalPence: number;
  lines: Array<{ productId: string; quantity: number }>;
  products: Map<string, { product_type?: unknown; mediumSlug?: unknown }>;
  unitPence: Map<string, number>;
  printMedia: string[];
}): { count: number; subtotalPence: number } {
  let count = input.stallCount, subtotalPence = input.stallTotalPence;
  for (const l of input.lines) {
    const p = input.products.get(l.productId);
    const unit = input.unitPence.get(l.productId);
    if (!p || unit === undefined || !isMultibuyPrintProduct(p.product_type, p.mediumSlug, input.printMedia)) continue;
    count += l.quantity;
    subtotalPence += unit * l.quantity;
  }
  return { count, subtotalPence };
}

const pounds = (p: number) => `£${(p / 100).toFixed(p % 100 === 0 ? 0 : 2)}`;
const ORDINALS: Record<number, string> = { 3: 'third', 4: 'fourth', 5: 'fifth', 6: 'sixth', 7: 'seventh', 8: 'eighth', 9: 'ninth', 10: 'tenth' };

/** The calm note under the basket, checkout summary and buy sheet; null when there is nothing to say. `hasStall` false = an online-only basket (no stall wording). */
export function multibuyMessage(stallLineCount: number, tiers: MultibuyTier[], stallSubtotalPence: number = Infinity, hasStall: boolean = true): string | null {
  const n = Math.floor(stallLineCount);
  if (!(n >= 1)) return null;
  // The saving actually given (capped at what the prints cost), not the raw tier
  const saving = Number.isFinite(stallSubtotalPence) ? stallMultibuySaving(n, stallSubtotalPence, tiers) : tierSaving(n, tiers);
  const step = nextMultibuyStep(n, tiers);
  // Online-only baskets: no stall wording and no sticker line
  const scan = hasStall ? ' Scan the sticker on the back of it.' : '';
  if (step && saving === 0) return `Add another print and save ${pounds(step.totalSavingAfter)}.${scan}`;
  if (step) return `You're saving ${pounds(saving)}. Add ${n + 1 in ORDINALS ? `a ${ORDINALS[n + 1]}` : 'another'} print and save ${pounds(step.totalSavingAfter)} in total.${scan}`;
  if (saving > 0) return `Multi-buy: you're saving ${pounds(saving)}.`;
  return null;
}

/** The multi-buy saving recorded on an order (orders.metadata may be an object or a JSON string), in pence; 0 when none. */
export function orderMultibuyPence(metadata: unknown): number {
  let m: any = metadata;
  for (let i = 0; i < 2 && typeof m === 'string'; i++) {
    try { m = JSON.parse(m); } catch { return 0; }
  }
  const v = Number(m && typeof m === 'object' ? m.stallMultibuy : 0);
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}
