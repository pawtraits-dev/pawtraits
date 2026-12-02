import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';
import { serviceClient } from '@/lib/qr/server';
import { isStallProductId, itemNeedsShipping } from '@/lib/cart/items';
import { shippingQuoteFor } from '@/lib/shipping/rates';
import { referralRates } from '@/lib/app-settings';
import { rateFraction } from '@/lib/referrals/rates';
import { customerReferralEligibility } from '@/lib/referrals/eligibility';
import { chooseDiscount, serverPrintSummary, type DiscountChoice, type MultibuyPctTier } from '@/lib/stall/multibuy';

/**
 * Server-side check of what the browser asks to pay.
 *
 * The browser sends the amount, so it is compared with what the basket should cost:
 * current catalogue prices (plus verified stall prices and delivery), less only the
 * discounts the server can confirm for itself:
 *   - partner discount (20%): the signed-in user is a partner
 *   - referral discount: a partner code is 10% (code exists, not expired, first discounted order); a customer's code is
 *     the "Friend's discount" setting, and only for a signed-in NEW customer (lib/referrals/eligibility.ts)
 *   - reward credit: the signed-in customer's own balance
 *   - the multi-buy saving (a percentage of the counted prints), which is NOT combined with the referral or partner
 *     discount: chooseDiscount (lib/stall/multibuy.ts) applies whichever is bigger, a tie going to the referral
 * Discount figures sent by the browser are never trusted.
 *
 *  ok         → at or above the expected amount
 *  low        → below it, but at least half: the order is held for review, not printed
 *  suspicious → under half: payment is refused
 *  unchecked  → the check itself could not run (database error): allowed, as before
 */
export type PriceCheckStatus = 'ok' | 'low' | 'suspicious' | 'unchecked';

export const PARTNER_DISCOUNT_RATE = 0.20;
/** Partner referral codes (the partner programme is on hold): a fixed 10%. Customer codes use the admin setting. */
export const PARTNER_REFERRAL_DISCOUNT_RATE = 0.10;

export interface PriceCheckFigures {
  /** What the browser asks to charge, in pence */
  amount: number;
  /** Catalogue price of the goods (including stall prints), less the multi-buy saving ONLY when that is the discount applied, in pence */
  goodsFloor: number;
  /** Delivery that must be included, in pence */
  shipping: number;
  /** Verified percentage discount on goods that is being applied: 0 (also when the multi-buy won), a referral rate (0.10 for a partner code, the setting for a customer code) or 0.20 */
  discountRate: number;
  /** Verified reward credit that may be redeemed, in pence */
  rewardsAllowed: number;
}

/**
 * The goods floor: catalogue price of the goods plus the verified stall prints, less the multi-buy saving APPLIED
 * (pass 0 when the referral or partner discount won: see applyDiscountChoice).
 * The saving can never take more than the counted prints cost (lib/stall/multibuy.ts): `printSubtotal` is the
 * stall prints plus the online prints that count (it defaults to the stall total, the stall-only case).
 * The online prints are already inside `catalogue`.
 */
export function goodsFloorPence(catalogue: number, stallTotal: number, multibuy: number, printSubtotal: number = stallTotal): number {
  const saving = Math.min(Math.max(0, multibuy || 0), Math.max(0, printSubtotal));
  return catalogue + stallTotal - saving;
}

/**
 * Pure: the multi-buy / referral choice for a basket, as the server makes it. The goods before any discount are the
 * catalogue price plus the verified stall prints; chooseDiscount weighs the multi-buy saving against the referral or
 * partner rate on those whole goods and only the bigger is applied. Returns the floor to compare the amount with, the rate
 * that still comes off it (0 when the multi-buy won) and the choice itself.
 */
export function applyDiscountChoice(input: {
  catalogue: number; stallTotal: number; printCount: number; printSubtotal: number;
  pctTiers: MultibuyPctTier[]; capPence: number; referralRate: number;
}): { floor: number; discountRate: number; choice: DiscountChoice } {
  const choice = chooseDiscount({
    printsSubtotalPence: input.printSubtotal,
    goodsSubtotalPence: input.catalogue + input.stallTotal,
    pctTiers: input.pctTiers, printCount: input.printCount, capPence: input.capPence, referralRate: input.referralRate,
  });
  return {
    floor: goodsFloorPence(input.catalogue, input.stallTotal, choice.multibuyPence, input.printSubtotal),
    discountRate: choice.applied === 'referral' ? input.referralRate : 0,
    choice,
  };
}

/** Pure comparison, kept separate so it can be tested without a database. */
export function evaluatePriceCheck(f: PriceCheckFigures): { status: 'ok' | 'low' | 'suspicious'; required: number; paidForGoods: number } {
  const discounted = Math.max(0, f.goodsFloor * (1 - f.discountRate) - f.rewardsAllowed);
  const required = Math.round(discounted);
  const paidForGoods = f.amount - f.shipping;
  // Rounding differences between browser and server (per-line vs per-basket rounding)
  const tolerance = Math.max(5, Math.round(required * 0.005));
  if (paidForGoods >= required - tolerance) return { status: 'ok', required, paidForGoods };
  if (paidForGoods >= required * 0.5) return { status: 'low', required, paidForGoods };
  return { status: 'suspicious', required, paidForGoods };
}

export interface PriceCheckCartItem { productId: string; imageId?: string; quantity: number; unitPrice: number }

export interface PriceCheckRequest {
  amount: number;
  currency?: string;
  customerEmail: string;
  cartItems?: PriceCheckCartItem[];
  shippingCountry?: string | null;
  /** Delivery price the browser sent (used only where the server has no rate for the country) */
  clientShippingPrice?: number;
  referralCode?: string;
  rewardRedemption?: number;
  /** 'customer' | 'partner' | 'partner_for_client' etc. from checkoutValidation.getOrderType */
  orderType: string;
  /** Total of stall prints, already verified against the stall offer, in pence */
  stallTotal: number;
  /** The multi-buy percentages from the settings (lib/stall/multibuy.ts); [] or missing = no saving. The server works the saving out itself, from the products it loads. */
  multibuyPct?: MultibuyPctTier[];
  /** The most the multi-buy can save, in pence (0 or missing = no limit) */
  multibuyCapPence?: number;
  /** Media slugs whose online made-to-order physical prints count (setting multibuy_print_media); missing = the default media */
  printMedia?: string[];
}

export interface PriceCheckResult {
  status: PriceCheckStatus;
  required: number;
  floor: number;
  paidForGoods: number;
  discountRate: number;
  rewardsAllowed: number;
  shipping: number;
  /** The multi-buy saving APPLIED (stall and online prints together), in pence; 0 when a bigger referral or partner discount was used instead */
  multibuy: number;
  reason?: string;
  /** What the server confirmed about the referral code AFTER the choice: always present. `discount` is pence off the goods, the server's own figure (0, and not applied, when the multi-buy won). */
  referral: ReferralOutcome;
  /** The multi-buy saving the server works out, whichever discount won, in pence */
  multibuyCandidate: number;
  /** The confirmed referral outcome BEFORE the choice, with its pence discount on the whole goods; `ownerCustomerId` and `applied` are kept as confirmed */
  referralCandidate: ReferralOutcome;
}

export interface ReferralOutcome { applied: boolean; discount: number; ownerCustomerId: string | null; reason: string }
const NO_REFERRAL: ReferralOutcome = { applied: false, discount: 0, ownerCustomerId: null, reason: 'no code' };

/**
 * Pure: what to record on the order when the server has confirmed both options (see runPriceCheck's two candidates).
 * The order records what the BROWSER actually applied, never more than the server's own figure for it:
 *  - browser applied only the multi-buy: that, capped at the server's multi-buy figure (no referral);
 *  - browser applied only the referral: that, capped at the server's referral figure, and only if the referral was confirmed (no multi-buy);
 *  - browser claims both: only the server's choice, each capped at the browser's claim (the price check has already flagged the amount);
 *  - browser claims neither: nothing.
 * `serverChoice` is which one the server applied to its own floor ('none' when neither saved anything).
 */
export function recordedDiscounts(input: {
  browserMultibuy: number | null | undefined;
  browserReferral: number | null | undefined;
  serverChoice: 'multibuy' | 'referral' | 'none';
  multibuyCandidate: number;
  referralCandidate: ReferralOutcome;
}): { multibuyPence: number; useReferral: boolean; referralPence: number } {
  const clean = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
  const bm = clean(input.browserMultibuy), br = clean(input.browserReferral);
  const multibuyOk = Math.min(bm, clean(input.multibuyCandidate));
  const referralOk = input.referralCandidate && input.referralCandidate.applied ? Math.min(br, clean(input.referralCandidate.discount)) : 0;
  let useMultibuy = bm > 0 && br === 0;
  let useReferral = br > 0 && bm === 0;
  if (bm > 0 && br > 0) { useMultibuy = input.serverChoice === 'multibuy'; useReferral = input.serverChoice === 'referral'; }
  const multibuyPence = useMultibuy ? multibuyOk : 0;
  const referralPence = useReferral ? referralOk : 0;
  return { multibuyPence, useReferral: referralPence > 0, referralPence };
}

/** Pence off the goods for a referral rate: the same base and rounding as evaluatePriceCheck uses for the amount required. */
export function referralDiscountPence(goodsFloor: number, discountRate: number): number {
  return Math.max(0, Math.round(goodsFloor * discountRate));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Basket lines must be whole, positive quantities at non-negative prices. */
export function invalidCartLine(items: PriceCheckCartItem[] | undefined): string | null {
  for (const i of items || []) {
    if (!Number.isInteger(i.quantity) || i.quantity < 1) return 'quantity';
    if (typeof i.unitPrice !== 'number' || !Number.isFinite(i.unitPrice) || i.unitPrice < 0) return 'unitPrice';
    if (typeof i.productId !== 'string' || !i.productId) return 'productId';
  }
  return null;
}

async function sessionUser(): Promise<{ id: string; email: string | null } | null> {
  try {
    const cookieStore = await cookies();
    const supabase = createRouteHandlerClient({ cookies: () => cookieStore } as any);
    const { data: { user } } = await supabase.auth.getUser();
    return user ? { id: user.id, email: user.email?.toLowerCase() ?? null } : null;
  } catch {
    return null;
  }
}

/**
 * PARTNER codes only (the `referrals` table): the code exists, is not expired, and it is the customer's first discounted order.
 * A customer's personal code is decided by customerReferralEligibility (lib/referrals/eligibility.ts), which needs the signed-in user.
 * Returns false for a code that is not a partner code.
 */
export async function referralEligible(code: string, customerEmail: string): Promise<boolean> {
  if (typeof code !== 'string' || typeof customerEmail !== 'string') return false;   // never throw on odd input: a throw skips the whole price check
  const db = serviceClient();
  const upper = code.toUpperCase();
  const { data: referral } = await db.from('referrals').select('id, expires_at').eq('referral_code', upper).maybeSingle();
  if (!referral) return false;
  if (new Date(referral.expires_at) < new Date()) return false;
  const { data: orders } = await db.from('orders').select('referral_code, discount_amount, status').eq('customer_email', customerEmail);
  const used = (orders || []).some(o =>
    (o.referral_code || (o.discount_amount && o.discount_amount > 0)) &&
    ['confirmed', 'processing', 'shipped', 'delivered', 'completed'].includes(o.status));
  return !used;
}

/** Is this code a partner's (the `referrals` table)? */
async function isPartnerCode(code: string): Promise<boolean> {
  const { data } = await serviceClient().from('referrals').select('id').eq('referral_code', code.toUpperCase()).maybeSingle();
  return !!data;
}

/** The slice of the Supabase client that loadProductFacts uses (so it can be tested with a mock). */
export interface ProductFactsDb {
  from(table: string): { select(cols: string): { in(col: string, values: string[]): PromiseLike<{ data: any[] | null; error: unknown }> } };
}

/**
 * From the products table: does anything need posting (same rule as itemNeedsShipping in lib/cart/items.ts), and how many
 * online prints count for the multi-buy (type and medium from the products and media tables, prices from the server's own `unitPence`).
 * Never throws on a read error: a failed products read means delivery is not insisted on and no online prints count;
 * a failed media read means no online prints count. The amount is still checked, so the worst case is an order held as "low".
 */
export async function loadProductFacts(
  db: ProductFactsDb,
  lines: Array<{ productId: string; quantity: number }>,
  unitPence: Map<string, number>,
  tiers: MultibuyPctTier[],
  printMedia: string[],
): Promise<{ needsShipping: boolean; onlinePrints: { count: number; subtotalPence: number } }> {
  const none = { count: 0, subtotalPence: 0 };
  const ids = Array.from(new Set(lines.map(l => l.productId)));
  const { data: products, error: productsError } = await db.from('products').select('*').in('id', ids);
  if (productsError || !products) return { needsShipping: false, onlinePrints: none };
  const needsShipping = products.some((p: any) => itemNeedsShipping({ productId: p.id, product: p }));
  if (!tiers.length) return { needsShipping, onlinePrints: none };
  const mediumIds = Array.from(new Set(products.map((p: any) => p.medium_id).filter(Boolean))) as string[];
  const slugById = new Map<string, string>();
  if (mediumIds.length) {
    const { data: media, error: mediaError } = await db.from('media').select('id, slug').in('id', mediumIds);
    if (mediaError || !media) return { needsShipping, onlinePrints: none };
    for (const m of media) slugById.set(m.id, m.slug);
  }
  const known = new Map<string, { product_type?: unknown; mediumSlug?: unknown }>();
  for (const p of products) known.set(p.id, { product_type: p.product_type, mediumSlug: slugById.get(p.medium_id) });
  return { needsShipping, onlinePrints: serverPrintSummary({ stallCount: 0, stallTotalPence: 0, lines, products: known, unitPence, printMedia }) };
}

export async function runPriceCheck(body: PriceCheckRequest): Promise<PriceCheckResult> {
  const base = { required: 0, floor: 0, paidForGoods: 0, discountRate: 0, rewardsAllowed: 0, shipping: 0, multibuy: 0, referral: NO_REFERRAL, multibuyCandidate: 0, referralCandidate: NO_REFERRAL };
  try {
    const db = serviceClient();
    const items = body.cartItems || [];
    const catalogueItems = items.filter(i => !isStallProductId(i.productId));
    const currency = (body.currency || 'gbp').toUpperCase();

    // 1. Catalogue price of the goods
    let catalogueFloor = 0;
    let missingPrice = false;
    let needsShipping = false;
    // Online prints for the multi-buy count: decided here from the products table and the server's own prices, never from the browser
    let onlinePrints = { count: 0, subtotalPence: 0 };
    const stallCount = items.filter(i => isStallProductId(i.productId)).length;
    if (catalogueItems.length) {
      const ids = Array.from(new Set(catalogueItems.map(i => i.productId)));
      if (ids.some(id => !UUID.test(id))) {
        missingPrice = true;
      } else {
        const { data: prices, error } = await db
          .from('product_pricing')
          .select('product_id, sale_price, discount_price, is_on_sale, currency_code')
          .in('product_id', ids)
          .eq('is_current', true);
        if (error) throw error;
        const min = new Map<string, number>();
        for (const p of prices ?? []) {
          if ((p.currency_code || '').toUpperCase() !== currency) continue;
          const v = p.is_on_sale && p.discount_price ? p.discount_price : p.sale_price;
          if (typeof v !== 'number') continue;
          if (!min.has(p.product_id) || v < min.get(p.product_id)!) min.set(p.product_id, v);
        }
        for (const i of catalogueItems) {
          const m = min.get(i.productId);
          if (m === undefined) { missingPrice = true; continue; }
          catalogueFloor += m * i.quantity;
        }
        // Delivery and the multi-buy count come from the products table (read errors only skip them: the amount is still checked)
        const facts = await loadProductFacts(db as unknown as ProductFactsDb, catalogueItems, min, body.multibuyPct || [], body.printMedia ?? []);
        needsShipping = facts.needsShipping;
        onlinePrints = facts.onlinePrints;
      }
    }

    const printSubtotal = body.stallTotal + onlinePrints.subtotalPence;
    const printCount = stallCount + onlinePrints.count;

    // 2. Delivery: the server's flat rate for the country where it has one
    let shipping = 0;
    if (needsShipping || body.clientShippingPrice !== undefined) {
      shipping = shippingQuoteFor(body.shippingCountry)?.price ?? body.clientShippingPrice ?? 0;
    }

    // 3. Discounts the server can confirm: the referral or partner rate first (what is on offer) ...
    const user = await sessionUser();
    let offeredRate = 0;
    if (user) {
      const { data: profile } = await db.from('user_profiles').select('user_type').eq('user_id', user.id).maybeSingle();
      if (profile?.user_type === 'partner') offeredRate = PARTNER_DISCOUNT_RATE;
    }
    let referral: ReferralOutcome = NO_REFERRAL;
    if (!offeredRate && body.referralCode && body.customerEmail) {
      if (await isPartnerCode(body.referralCode)) {
        // Partner code: unchanged (fixed 10%, first discounted order)
        if (await referralEligible(body.referralCode, body.customerEmail)) {
          offeredRate = PARTNER_REFERRAL_DISCOUNT_RATE;
          referral = { applied: true, discount: 0, ownerCustomerId: null, reason: 'ok' };
        } else referral = { ...NO_REFERRAL, reason: 'partner code not eligible' };
      } else {
        // Customer code: signed in, new customer, someone else's code; the rate is the admin setting
        const e = await customerReferralEligibility(body.referralCode, body.customerEmail, user?.email ?? null);
        if (e.eligible) {
          offeredRate = rateFraction((await referralRates()).friendPct);
          referral = { applied: offeredRate > 0, discount: 0, ownerCustomerId: e.ownerCustomerId, reason: offeredRate > 0 ? 'ok' : 'rate is 0' };
        } else referral = { ...NO_REFERRAL, reason: e.reason };
      }
    } else if (offeredRate && body.referralCode) {
      referral = { ...NO_REFERRAL, reason: 'partner discount applies' };
    }

    // ... then the one choice: the multi-buy saving or that discount, whichever is bigger (never both).
    // The multi-buy is counted from the server's own products and prices, never from the browser.
    const { floor, discountRate, choice } = applyDiscountChoice({
      catalogue: catalogueFloor, stallTotal: body.stallTotal, printCount, printSubtotal,
      pctTiers: body.multibuyPct || [], capPence: body.multibuyCapPence || 0, referralRate: offeredRate,
    });
    const multibuy = choice.multibuyPence;
    // Both candidates, before the choice, so the order can record what the browser actually applied (recordedDiscounts)
    const multibuyCandidate = chooseDiscount({
      printsSubtotalPence: printSubtotal, goodsSubtotalPence: catalogueFloor + body.stallTotal,
      pctTiers: body.multibuyPct || [], printCount, capPence: body.multibuyCapPence || 0, referralRate: 0,
    }).multibuyPence;
    const referralCandidate: ReferralOutcome = referral.applied
      ? { ...referral, discount: referralDiscountPence(catalogueFloor + body.stallTotal, offeredRate) }
      : referral;
    if (referral.applied) {
      // The multi-buy won: this order's price has no referral discount, so the referral outcome here is 'not applied' (the candidate
      // above keeps the confirmed figure in case the browser applied the referral). Whether a friend's first-order discount is used up
      // depends on the code: a PARTNER code is not used up (referralEligible only counts earlier orders with a discount), but for a
      // CUSTOMER code lib/referrals/eligibility.ts counts any earlier paid order, so this first order uses it up whatever discount applied.
      referral = choice.applied === 'referral'
        ? { ...referral, discount: choice.referralPence }
        : { ...NO_REFERRAL, reason: choice.applied === 'multibuy' ? 'multi-buy saving is bigger' : 'no saving' };
    }

    let rewardsAllowed = 0;
    const claimed = body.rewardRedemption && body.rewardRedemption > 0 ? body.rewardRedemption : 0;
    if (claimed && body.orderType === 'customer' && user?.email && user.email === body.customerEmail.toLowerCase().trim()) {
      const { data: customer } = await db.from('customers').select('current_credit_balance').eq('email', user.email).maybeSingle();
      rewardsAllowed = Math.min(claimed, Math.max(0, customer?.current_credit_balance || 0));
    }

    const verdict = evaluatePriceCheck({ amount: body.amount, goodsFloor: floor, shipping, discountRate, rewardsAllowed });
    const result: PriceCheckResult = { ...verdict, floor, discountRate, rewardsAllowed, shipping, multibuy, referral, multibuyCandidate, referralCandidate };

    // A product with no current price in this currency cannot be priced by the server:
    // never better than "low", so the order is looked at before anything is printed.
    if (missingPrice && result.status === 'ok') return { ...result, status: 'low', reason: 'no current price for a product in this currency' };
    return result;
  } catch (e) {
    console.warn('Price check could not run', e);
    return { ...base, status: 'unchecked', reason: 'check failed' };
  }
}
