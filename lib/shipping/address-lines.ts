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

/**
 * Two lines of at most 35 characters each. Lines that already fit are returned unchanged. Otherwise the combined
 * text is split at a ", " or a space so that BOTH lines fit (a comma preferred, then the latest space). Only when no
 * such split exists (an address the checkout refuses, e.g. an old order) is the text cut at 35 characters.
 */
export function fitAddressLines(line1: unknown, line2?: unknown): { addressLine1: string; addressLine2: string } {
  const a = clean(line1);
  const b = clean(line2);
  if (a.length <= ADDRESS_LINE_MAX && b.length <= ADDRESS_LINE_MAX) return { addressLine1: a, addressLine2: b };
  const all = combinedAddress(a, b);
  const candidates: Array<{ first: string; rest: string; comma: boolean; at: number }> = [];
  for (let i = 1; i < all.length && i <= ADDRESS_LINE_MAX + 1; i++) {
    if (all[i] !== ' ') continue;
    const comma = all[i - 1] === ',';
    const first = all.slice(0, comma ? i - 1 : i).trim();
    const rest = all.slice(i + 1).trim();
    if (first && first.length <= ADDRESS_LINE_MAX && rest.length <= ADDRESS_LINE_MAX) candidates.push({ first, rest, comma, at: i });
  }
  if (candidates.length) {
    const best = candidates.filter(c => c.comma).pop() || candidates[candidates.length - 1];
    return { addressLine1: best.first, addressLine2: best.rest };
  }
  // No split keeps every word (refused at checkout): cut as gently as possible
  const head = all.slice(0, ADDRESS_LINE_MAX + 1);
  let cut = head.lastIndexOf(' ');
  if (cut <= 0) cut = ADDRESS_LINE_MAX;
  return {
    addressLine1: all.slice(0, cut).replace(/,$/, '').trim(),
    addressLine2: all.slice(cut).trim().slice(0, ADDRESS_LINE_MAX).trim(),
  };
}

/** True when the address cannot be fitted into Gelato's two 35-character lines without losing anything (the only case the checkout refuses) */
export function addressTooLong(line1: unknown, line2?: unknown): boolean {
  const all = combinedAddress(line1, line2);
  if (all.length > ADDRESS_TOTAL_MAX) return true;
  const f = fitAddressLines(line1, line2);
  const norm = (s: string) => s.replace(/[,\s]/g, '');
  return norm(f.addressLine1 + f.addressLine2) !== norm(all);
}
