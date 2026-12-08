/**
 * Address labels for parcels we post ourselves (pure: no database, no network). One label per order that has
 * self-print (foamex) lines, drawn by generateAddressLabels (lib/stock/print-labels.ts) on the CL2163 sheet.
 * Reads the same order columns as the packing slip and the Click & Drop CSV.
 */
import { selfPrintItems } from './shared';
import { countryCode, countryName } from './packing-slips';
import { PLACEHOLDER_NAMES } from '@/lib/social/privacy';
import type { AddressLabel } from '@/lib/stock/print-labels';

const tidy = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Names that must never stand in for a person on a parcel: pet-name placeholders and anything that looks like an email address */
function realName(v: string): string {
  return !v || v.includes('@') || PLACEHOLDER_NAMES.has(v.toLowerCase()) ? '' : v;
}

/** The shipping name, else the client's name on a partner order (orders has no customer name column; the shipping name is NOT NULL) */
export function addressNameOf(order: any): string {
  return realName(tidy(`${order.shipping_first_name || ''} ${order.shipping_last_name || ''}`)) || (order.order_type === 'partner_for_client' ? realName(tidy(order.client_name)) : '');
}

/** The order reference for the corner of the address label: the order number, or "Ref " and its last 8 characters when it is longer than 14 */
export function addressRefOf(orderNumber: unknown): string {
  const n = tidy(orderNumber);
  return n.length > 14 ? `Ref ${n.slice(-8)}` : n;
}

/** One label per order that has lines to post; other orders are skipped. lines[0] is the name. The country is added only outside the UK. */
export function buildAddressLabels(orders: any[]): AddressLabel[] {
  const out: AddressLabel[] = [];
  for (const order of orders) {
    if (selfPrintItems(order).length === 0) continue;
    const lines = [
      addressNameOf(order),
      tidy(order.shipping_address_line_1 || order.shipping_address),
      tidy(order.shipping_address_line_2),
      tidy(order.shipping_city),
    ].filter(Boolean);
    const code = countryCode(order.shipping_country);
    out.push({
      lines,
      postcode: tidy(order.shipping_postcode).toUpperCase(),
      country: order.shipping_country && code !== 'GB' ? tidy(countryName(order.shipping_country)) : '',
      ref: addressRefOf(order.order_number),
    });
  }
  return out;
}
