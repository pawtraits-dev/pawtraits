/**
 * Combined labels PDF: GET ?ids=<orderId>,<orderId>…&startRow=<1–7>&guides=1
 * One row per print we post (CL2163: 3 across × 7 down): the parcel's address label, then two copies of that
 * print's rear label. An order with several prints repeats its address label on each row. Read-only: no referral
 * codes are created while printing, and nothing is logged.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { selfPrintItems } from '@/lib/fulfillment/shared';
import { buildCombinedRows } from '@/lib/fulfillment/combined-labels';
import { parseOrderIds, loadReferrals, loadRearExtras, fetchThumbnails } from '@/lib/fulfillment/label-data';
import { generateCombinedLabels } from '@/lib/stock/print-labels';
import { referralRates } from '@/lib/app-settings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
const MAX_ROWS = 210;   // 30 sheets of 7 rows

export async function GET(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const ids = parseOrderIds(request);
  if (!ids) return NextResponse.json({ error: 'Pass ?ids= with 1–100 order ids' }, { status: 400 });
  const params = new URL(request.url).searchParams;
  const startRow = Math.min(7, Math.max(1, Math.floor(Number(params.get('startRow')) || 1)));
  const guides = params.get('guides') === '1';

  const db = serviceClient();
  const { data, error } = await db.from('orders').select('*, order_items (*)').in('id', ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Keep the order the admin selected them in
  const orders = ids.map(id => (data || []).find((o: any) => o.id === id)).filter((o: any) => o && selfPrintItems(o).length > 0);
  if (!orders.length) return NextResponse.json({ error: 'None of those orders have prints to post' }, { status: 400 });

  const [referrals, extras, rates] = await Promise.all([loadReferrals(db, orders as any[]), loadRearExtras(db, orders as any[]), referralRates()]);
  const { rows, thumbKeys } = buildCombinedRows(orders, referrals, rates, extras);
  if (rows.length > MAX_ROWS) return NextResponse.json({ error: `Too many labels (${rows.length} rows); max ${MAX_ROWS}` }, { status: 400 });

  const thumbnails = await fetchThumbnails(thumbKeys);
  const pdf = await generateCombinedLabels(rows, { startRow, showGuides: guides, thumbnails });
  const name = `labels-${new Date().toISOString().slice(0, 10)}-${rows.length}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  });
}
