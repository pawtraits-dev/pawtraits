/**
 * Rear labels for customer prints (pure: no database, no network). One small label per unit we post,
 * stuck on the back of the print: the print's name (bold), the pet's name when known (with a small paw), and the customer's
 * own referral QR ("Give 10%, get 10%"). Drawn by generatePrintLabels (lib/stock/print-labels.ts) on the
 * same CL2163 sheet (63.5 × 38.1 mm, 21 up, black ink) as the stall-stock labels.
 */
import { selfPrintItems, describeOrderItem, itemTitle, itemRef } from './shared';
import { referralCopy, SITE_URL } from '@/lib/referrals/text';
import type { ReferralRates } from '@/lib/referrals/rates';
import type { PrintLabel } from '@/lib/stock/print-labels';

export interface RearLabelReferral { code: string; shareUrl: string }

export interface RearLabelExtras {
  /** order_items.id → the customer's pet name (null/absent when unknown) */
  petNames?: Map<string, string | null> | null;
  /** Not used: the bold line is the print's name now. Kept so older callers still compile. */
  breeds?: Map<string, string | null> | null;
  /** order_items.id → resolved Cloudinary public id (null/absent when none) */
  publicIds?: Map<string, string | null> | null;
}

const SIZE_CODES = ['S', 'M', 'L', 'XL'];
export const MAX_PET_NAME_CHARS = 24;
/** Labels printed for every print unit we post: two copies, side by side on the sheet */
export const REAR_LABEL_COPIES = 2;
export const FALLBACK_CTA = 'Scan to put your own pet in a Pawtrait';

function asObject(v: any): any {
  if (typeof v !== 'string') return v ?? {};
  try { return JSON.parse(v) ?? {}; } catch { return {}; }
}

/**
 * The size letter for the label: the product's own size_code (order_items.product_data is the products row,
 * so real orders carry it there; order_items.product_id is the product's uuid), else the last part of its
 * sku ("FOAM-PRINT-M" → "M"), else the last part of a code passed directly. Anything else → "".
 */
export function sizeCodeOf(itemOrCode: unknown): string {
  const pick = (v: unknown) => {
    const last = String(v ?? '').split('-').pop()?.trim().toUpperCase() ?? '';
    return SIZE_CODES.includes(last) ? last : '';
  };
  if (itemOrCode && typeof itemOrCode === 'object') {
    const item = itemOrCode as any;
    const p = asObject(item.product_data);
    const own = String(p.size_code ?? '').trim().toUpperCase();
    if (SIZE_CODES.includes(own)) return own;
    return pick(p.sku) || pick(item.product_id);
  }
  return pick(itemOrCode);
}

/** "20×30 cm" from the product data, else the packing slip's description */
export function sizeTextOf(item: any): string {
  const p = asObject(item?.product_data);
  const w = Number(p.width_cm), h = Number(p.height_cm);
  return w > 0 && h > 0 ? `${w}×${h} cm` : describeOrderItem(item);
}

/** "MADE FOR BISCUIT" when a name is known (cut to 24 characters), else "PAWTRAITS" */
export function kickerFor(petName: string | null | undefined): string {
  const name = String(petName ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_PET_NAME_CHARS).trim();
  return name ? `MADE FOR ${name.toUpperCase()}` : 'PAWTRAITS';
}

export function buildRearLabels(
  orders: any[],
  referrals: Map<string, RearLabelReferral> | null | undefined,
  rates: ReferralRates,
  extras: RearLabelExtras = {},
): { labels: PrintLabel[]; thumbKeys: Map<string, string> } {
  const labels: PrintLabel[] = [];
  const thumbKeys = new Map<string, string>();
  for (const order of orders) {
    const referral = referrals?.get(order.id) ?? null;
    // Same list (the lines we print) and index as the packing slip, so the ref matches the slip and the print file
    selfPrintItems(order).forEach((item: any, index: number) => {
      const publicId = extras.publicIds?.get(item.id) ?? null;
      if (publicId) thumbKeys.set(publicId, publicId);
      const label: PrintLabel = {
        title: itemTitle(item),   // drawn as the bold main line (breed stays empty, so the label shows the title)
        breed: null,
        paw: true,
        kicker: kickerFor(extras.petNames?.get(item.id)),
        sizeCode: sizeCodeOf(item),
        sizeText: sizeTextOf(item),
        ref: itemRef(order, index),
        qrUrl: referral ? referral.shareUrl : SITE_URL,
        cta: referral ? `${referralCopy(rates).heading}. Scan to share, or give a friend code ${referral.code}` : FALLBACK_CTA,
        ctaMaxLines: 2,
        thumbnailKey: publicId,
      };
      const n = Math.max(1, Math.floor(Number(item.quantity) || 1));
      for (let i = 0; i < n * REAR_LABEL_COPIES; i++) labels.push({ ...label });   // copies of a unit sit next to each other
    });
  }
  return { labels, thumbKeys };
}
