/**
 * Rear labels for customer prints (pure: no database, no network). One small label per unit we post,
 * stuck on the back of the print: the brand mark, the design's name (bold), "Made for <pet>" when a real pet name
 * is known, and the customer's own referral QR ("Give 10%, get 10%") with the code printed in full. No order
 * reference (that is on the address label and the packing slip). Drawn by generatePrintLabels (lib/stock/print-labels.ts) on the
 * same CL2163 sheet (63.5 × 38.1 mm, 21 up, black ink) as the stall-stock labels.
 */
import { selfPrintItems, describeOrderItem, itemTitle } from './shared';
import { referralCopy, SITE_URL } from '@/lib/referrals/text';
import { PLACEHOLDER_NAMES } from '@/lib/social/privacy';
import type { ReferralRates } from '@/lib/referrals/rates';
import type { PrintLabel } from '@/lib/stock/print-labels';

export interface RearLabelReferral { code: string; shareUrl: string }

export interface RearLabelExtras {
  /** order_items.id → the customer's pet name (null/absent when unknown) */
  petNames?: Map<string, string | null> | null;
  /** order_items.id → the design's name for customised lines (see designTitle in shared.ts); lines without an entry use the line's own title */
  titles?: Map<string, string> | null;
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

/**
 * "Made for Biscuit" when a real pet name is known, else null (no line). The name is kept as typed, trimmed, with
 * spaces collapsed. Placeholders ("Uploaded Pet", "pet", ...), empty values, names that are only digits and names
 * longer than 24 characters give no line: a long name would have to be cut, and a cut name is worse than none.
 */
export function petLineFor(petName: string | null | undefined): string | null {
  const name = String(petName ?? '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > MAX_PET_NAME_CHARS) return null;
  if (PLACEHOLDER_NAMES.has(name.toLowerCase()) || /^[\d\s.,_-]+$/.test(name)) return null;
  return `Made for ${name}`;
}

/** The text before the code in the call to action: "Give 10%, get 10%. Scan to share, or give a friend code" */
export function referralCtaPrefix(rates: ReferralRates): string {
  return `${referralCopy(rates).heading}. Scan to share, or give a friend code`;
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
    selfPrintItems(order).forEach((item: any) => {
      const publicId = extras.publicIds?.get(item.id) ?? null;
      if (publicId) thumbKeys.set(publicId, publicId);
      const label: PrintLabel = {
        title: extras.titles?.get(item.id) || itemTitle(item),   // drawn as the bold main line (breed stays empty, so the label shows the title)
        breed: null,
        brand: true,
        sizeCode: sizeCodeOf(item),
        sizeText: sizeTextOf(item),
        qrUrl: referral ? referral.shareUrl : SITE_URL,
        cta: referral ? `${referralCtaPrefix(rates)} ${referral.code}` : FALLBACK_CTA,
        ctaMaxLines: 2,
        thumbnailKey: publicId,
      };
      const petLine = petLineFor(extras.petNames?.get(item.id));
      if (petLine) label.petLine = petLine;
      if (referral) label.ctaCode = referral.code;
      const n = Math.max(1, Math.floor(Number(item.quantity) || 1));
      for (let i = 0; i < n * REAR_LABEL_COPIES; i++) labels.push({ ...label });   // copies of a unit sit next to each other
    });
  }
  return { labels, thumbKeys };
}
