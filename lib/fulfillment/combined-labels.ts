/**
 * Combined labels (pure: no database, no network): one row per print unit we post. Left, the order's address
 * label; middle and right, that print's rear label (the two copies sit side by side in the row). An order with
 * several prints (or a quantity above one) gets one row per unit, each repeating the order's address label.
 * Drawn by generateCombinedLabels (lib/stock/print-labels.ts).
 */
import { selfPrintItems } from './shared';
import { buildAddressLabels } from './address-labels';
import { buildRearLabels, REAR_LABEL_COPIES, type RearLabelReferral, type RearLabelExtras } from './rear-labels';
import type { ReferralRates } from '@/lib/referrals/rates';
import type { CombinedLabelRow } from '@/lib/stock/print-labels';

export function buildCombinedRows(
  orders: any[],
  referrals: Map<string, RearLabelReferral> | null | undefined,
  rates: ReferralRates,
  extras: RearLabelExtras = {},
): { rows: CombinedLabelRow[]; thumbKeys: Map<string, string> } {
  const rows: CombinedLabelRow[] = [];
  const thumbKeys = new Map<string, string>();
  for (const order of orders) {
    if (selfPrintItems(order).length === 0) continue;
    const [address] = buildAddressLabels([order]);
    const rear = buildRearLabels([order], referrals, rates, extras);
    rear.thumbKeys.forEach((v, k) => thumbKeys.set(k, v));
    // The rear builder gives each unit REAR_LABEL_COPIES identical labels in a row: keep one per unit
    for (let i = 0; i < rear.labels.length; i += REAR_LABEL_COPIES) rows.push({ address: { ...address, lines: [...address.lines] }, rear: rear.labels[i] });
  }
  return { rows, thumbKeys };
}
