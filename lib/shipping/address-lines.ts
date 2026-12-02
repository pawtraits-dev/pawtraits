/**
 * Address lines and Gelato's 35-character limit per line.
 *
 * Customers may type (or autofill) a long first line such as "Flat 3, 12 Long Example Road". The checkout must not
 * turn them away for that: when the order goes to Gelato, fitAddressLines moves the overflow into line 2.
 * The checkout only refuses an address whose two lines together cannot fit in Gelato's two lines (ADDRESS_TOTAL_MAX).
 * Pure and client-safe.
 */
export const ADDRESS_LINE_MAX = 35;
/** Lines 1 and 2 together, joined with ", ", must be at most this long so they always fit in two 35-character lines */
export const ADDRESS_TOTAL_MAX = 64;

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

/** The combined text of lines 1 and 2, as it is split for Gelato */
export function combinedAddress(line1: unknown, line2?: unknown): string {
  return [clean(line1), clean(line2)].filter(Boolean).join(', ');
}

/** True when the address is too long to fit Gelato's two lines (the only case the checkout refuses) */
export function addressTooLong(line1: unknown, line2?: unknown): boolean {
  return combinedAddress(line1, line2).length > ADDRESS_TOTAL_MAX;
}

/**
 * Two lines of at most 35 characters each. Lines that already fit are returned unchanged. Otherwise the combined
 * text is split at the last ", " or space that keeps line 1 within 35 characters, and the rest becomes line 2
 * (cut at 35 only if the address was longer than the checkout allows, e.g. an old order).
 */
export function fitAddressLines(line1: unknown, line2?: unknown): { addressLine1: string; addressLine2: string } {
  const a = clean(line1);
  const b = clean(line2);
  if (a.length <= ADDRESS_LINE_MAX && b.length <= ADDRESS_LINE_MAX) return { addressLine1: a, addressLine2: b };
  const all = combinedAddress(a, b);
  const head = all.slice(0, ADDRESS_LINE_MAX + 1);
  let cut = head.lastIndexOf(', ');
  let skip = 2;
  if (cut <= 0 || all.length - cut - skip > ADDRESS_LINE_MAX) { cut = head.lastIndexOf(' '); skip = 1; }
  if (cut <= 0) { cut = ADDRESS_LINE_MAX; skip = 0; }
  const first = all.slice(0, cut).replace(/,$/, '').trim();
  const rest = all.slice(cut + skip).trim().slice(0, ADDRESS_LINE_MAX).trim();
  return { addressLine1: first, addressLine2: rest };
}
