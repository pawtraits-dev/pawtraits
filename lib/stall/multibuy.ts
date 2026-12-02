/**
 * Multi-buy saving: the more prints in one basket, the more comes off in total. A print is a stall print (the
 * print in hand, "stall_print_S|M|L|XL") or an online made-to-order physical print in one of the print media
 * (setting `multibuy_print_media`); stall and online prints are counted together. Pure and client-safe: the basket, the checkout and the server all use these
 * same functions, so the price shown is the price charged. The saving is a PERCENTAGE of what the counted prints
 * cost (decided 2 Dec 2026), from the admin setting `multibuy_pct` (lib/app-settings.ts), never written in code or copy.
 *
 * Setting shape: { "2": 10, "3": 15 } = a count of prints → whole-number percent off those prints' value.
 * The highest count at or below the number of prints applies. {} switches the saving off. `multibuy_cap_pence`
 * (0 = no limit) is the most one basket can save. The saving is not combined with a referral or partner discount:
 * chooseDiscount gives the customer whichever is bigger.
 * (The older fixed-pounds setting `stall_multibuy_pence` is no longer used for pricing.)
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

export interface MultibuyPctTier { count: number; pct: number }
export interface MultibuyConfig { pctTiers: MultibuyPctTier[]; capPence: number }
export const MULTIBUY_OFF: MultibuyConfig = { pctTiers: [], capPence: 0 };

/** The old fixed-pounds amounts. No longer used for pricing (kept so the old row and its validation still work). */
export const DEFAULT_MULTIBUY_PENCE: Record<string, number> = { '2': 500, '3': 1500 };

/** Error message for a write of the old fixed-pounds row (`stall_multibuy_pence`), or null when fine. Unchanged; not used for pricing. */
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

/** The shipped percentages: 2 prints save 10%, 3 or more save 15%. Used when the setting has no row. */
export const DEFAULT_MULTIBUY_PCT: Record<string, number> = { '2': 10, '3': 15 };
/** Most the percentage can be set to. */
export const MAX_MULTIBUY_PCT = 50;
/** Most the cap setting can hold (£1,000), a guard against typing pence as pounds. */
export const MAX_MULTIBUY_CAP_PENCE = 100000;

/** Error message for an admin write of `multibuy_pct`, or null when fine. Counts are whole numbers from 2, percents whole numbers 0 to 50, a higher count never gives a smaller percent. */
export function validateMultibuyPct(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'Must be an object of print counts and percentages';
  const rows: Array<[number, number]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(k) || Number(k) < 2) return `"${k}": the number of prints must be a whole number from 2`;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_MULTIBUY_PCT) return `${k} prints: the saving must be a whole number of percent from 0 to ${MAX_MULTIBUY_PCT}`;
    rows.push([Number(k), v]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][1] < rows[i - 1][1]) return `${rows[i][0]} prints must not save a smaller percentage than ${rows[i - 1][0]} prints`;
  }
  return null;
}

/** Error message for an admin write of `multibuy_cap_pence` (0 = no limit), or null when fine. */
export function validateMultibuyCap(raw: unknown): string | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) return 'Must be whole pence, 0 or more (0 = no limit)';
  if (raw > MAX_MULTIBUY_CAP_PENCE) return `Can be at most £${MAX_MULTIBUY_CAP_PENCE / 100} (check it is in pounds, not pence)`;
  return null;
}

/**
 * Safe read of the two settings. Nothing stored (undefined) = the defaults (10% / 15%, no cap); stored but unusable
 * (either one) = off (never guess an amount of money). Tiers are sorted by count.
 */
export function parseMultibuyConfig(rawPct: unknown, rawCap: unknown): MultibuyConfig {
  const pct = rawPct === undefined ? DEFAULT_MULTIBUY_PCT : rawPct;
  const cap = rawCap === undefined ? 0 : rawCap;
  if (validateMultibuyPct(pct) || validateMultibuyCap(cap)) return { ...MULTIBUY_OFF };
  const pctTiers = Object.entries(pct as Record<string, number>)
    .map(([k, v]) => ({ count: Number(k), pct: v }))
    .sort((a, b) => a.count - b.count);
  return { pctTiers, capPence: cap as number };
}

/** The percent the tiers give for a number of prints (the highest count at or below it); 0 when none applies. */
export function multibuyPctFor(printCount: number, tiers: MultibuyPctTier[]): number {
  if (!Number.isFinite(printCount)) return 0;
  const n = Math.floor(printCount);
  let pct = 0;
  for (const t of tiers) if (t.count <= n) pct = t.pct;
  return pct;
}

/**
 * Pence saved: the tier percent of what the counted prints cost, rounded to the penny, never more than the cap
 * (when the cap is above 0) and never more than those prints cost.
 */
export function multibuySavingPence(printCount: number, printsSubtotalPence: number, tiers: MultibuyPctTier[], capPence: number = 0): number {
  if (!Number.isFinite(printCount) || !Number.isFinite(printsSubtotalPence)) return 0;
  const subtotal = Math.max(0, Math.round(printsSubtotalPence));
  let saving = Math.round(multibuyPctFor(printCount, tiers) * subtotal / 100);
  if (capPence > 0) saving = Math.min(saving, Math.round(capPence));
  return Math.max(0, Math.min(saving, subtotal));
}

/** A ceiling for the saving when the server could not check the basket (record-keeping only): the top percent of the stated goods, within the cap. */
export function multibuyCeilingPence(tiers: MultibuyPctTier[], capPence: number, goodsPence: number): number {
  const top = tiers.reduce((m, t) => Math.max(m, t.pct), 0);
  const raw = Math.round(top * Math.max(0, Number.isFinite(goodsPence) ? goodsPence : 0) / 100);
  return capPence > 0 ? Math.min(raw, Math.round(capPence)) : raw;
}

export interface MultibuyStep { addOne: true; nextPct: number }

/** What one more print would earn (the percent at the next count), or null (no prints yet, or one more changes nothing). */
export function nextMultibuyStep(printCount: number, tiers: MultibuyPctTier[]): MultibuyStep | null {
  const n = Math.floor(printCount);
  if (!(n >= 1)) return null;
  const after = multibuyPctFor(n + 1, tiers);
  return after > multibuyPctFor(n, tiers) ? { addOne: true, nextPct: after } : null;
}

export interface DiscountChoice {
  /** Pence off the counted prints from the multi-buy: 0 unless it is the one applied */
  multibuyPence: number;
  /** Pence off the goods from the referral or partner discount: 0 unless it is the one applied */
  referralPence: number;
  applied: 'multibuy' | 'referral' | 'none';
}

/**
 * The ONE place that decides between the multi-buy saving and a referral or partner discount (they are never combined).
 * (a) multi-buy = tier percent of the counted prints' value (capped); (b) referral = rate × the WHOLE goods subtotal
 * (before any multi-buy, mugs and downloads included, as it always was). The bigger one is applied; a tie goes to the
 * referral (today's behaviour); when neither saves anything the answer is 'none'. Server and browser both call this.
 * `referralRate` is a fraction (0.10 = 10%), 0 when no referral or partner discount is confirmed.
 */
export function chooseDiscount(input: {
  printsSubtotalPence: number;
  goodsSubtotalPence: number;
  pctTiers: MultibuyPctTier[];
  printCount: number;
  capPence: number;
  referralRate: number;
}): DiscountChoice {
  const goods = Math.max(0, Math.round(Number.isFinite(input.goodsSubtotalPence) ? input.goodsSubtotalPence : 0));
  const multibuy = Math.min(multibuySavingPence(input.printCount, input.printsSubtotalPence, input.pctTiers, input.capPence), goods);
  const rate = Number.isFinite(input.referralRate) && input.referralRate > 0 ? input.referralRate : 0;
  const referral = Math.max(0, Math.round(goods * rate));
  if (multibuy > referral) return { multibuyPence: multibuy, referralPence: 0, applied: 'multibuy' };
  if (referral > 0) return { multibuyPence: 0, referralPence: referral, applied: 'referral' };
  return { multibuyPence: 0, referralPence: 0, applied: 'none' };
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

/**
 * The calm note under the basket, checkout summary and buy sheet; null when there is nothing to say.
 * The percent comes from the tiers and the £ amount from the saving actually given (capped). `hasStall` false = an
 * online-only basket (no sticker line). The sticker line is added to the first two messages only.
 */
export function multibuyMessage(printCount: number, tiers: MultibuyPctTier[], printsSubtotalPence: number, capPence: number = 0, hasStall: boolean = true): string | null {
  const n = Math.floor(printCount);
  if (!(n >= 1)) return null;
  const pct = multibuyPctFor(n, tiers);
  const saving = multibuySavingPence(n, printsSubtotalPence, tiers, capPence);
  const step = nextMultibuyStep(n, tiers);
  const scan = hasStall ? ' Scan the sticker on the back of it.' : '';
  const limited = multibuyLimited(n, printsSubtotalPence, tiers, capPence);
  if (step && saving === 0) return `Add another print and save ${step.nextPct}%.${scan}`;
  if (step) return `You're saving ${pct}% (${pounds(saving)}). Add ${n + 1 in ORDINALS ? `a ${ORDINALS[n + 1]}` : 'another'} print and save ${step.nextPct}%.${scan}`;
  if (saving > 0) return limited ? `Multi-buy: you're saving ${pounds(saving)}.` : `Multi-buy: you're saving ${pct}% (${pounds(saving)}).`;
  return null;
}

/** True when the limit (`capPence` above 0) cut the saving below the tier percentage of the counted prints. */
export function multibuyLimited(printCount: number, printsSubtotalPence: number, tiers: MultibuyPctTier[], capPence: number = 0): boolean {
  if (!(capPence > 0) || !Number.isFinite(printCount) || !Number.isFinite(printsSubtotalPence)) return false;
  const subtotal = Math.max(0, Math.round(printsSubtotalPence));
  const full = Math.min(Math.round(multibuyPctFor(printCount, tiers) * subtotal / 100), subtotal);
  return multibuySavingPence(printCount, subtotal, tiers, capPence) < full;
}

/** The summary line label, with the percent that applies (e.g. "Multi-buy saving (10%)"); no percent when the limit cut the saving (`limited`, see multibuyLimited). */
export function multibuyLineLabel(printCount: number, tiers: MultibuyPctTier[], limited: boolean = false): string {
  return limited ? 'Multi-buy saving' : `Multi-buy saving (${multibuyPctFor(printCount, tiers)}%)`;
}

/** Shown under the referral code when the multi-buy saving was bigger and is used instead. */
export const MULTIBUY_BIGGER_NOTICE = "Your multi-buy saving is bigger, so we've used that instead.";

/** The multi-buy saving recorded on an order (orders.metadata may be an object or a JSON string), in pence; 0 when none. */
export function orderMultibuyPence(metadata: unknown): number {
  let m: any = metadata;
  for (let i = 0; i < 2 && typeof m === 'string'; i++) {
    try { m = JSON.parse(m); } catch { return 0; }
  }
  const v = Number(m && typeof m === 'object' ? m.stallMultibuy : 0);
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}
