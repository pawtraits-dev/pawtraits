/**
 * Rear labels PDF: GET ?ids=<orderId>,<orderId>…&start=<1–21>&guides=1
 * One small label per print we post (CL2163: 63.5 × 38.1 mm, 21 per A4 sheet, same sheet as the stall-stock labels), to stick on the
 * back: the print's name, the pet's name when known, and the customer's own referral QR. Read-only: no referral
 * codes are created while printing.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { selfPrintItems } from '@/lib/fulfillment/shared';
import { buildRearLabels } from '@/lib/fulfillment/rear-labels';
import { parseOrderIds, loadReferrals, loadRearExtras, fetchThumbnails } from '@/lib/fulfillment/label-data';
import { generatePrintLabels } from '@/lib/stock/print-labels';
import { referralRates } from '@/lib/app-settings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
const MAX_LABELS = 630;   // 30 sheets

export async function GET(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const ids = parseOrderIds(request);
  if (!ids) return NextResponse.json({ error: 'Pass ?ids= with 1–100 order ids' }, { status: 400 });
  const params = new URL(request.url).searchParams;
  const start = Math.min(21, Math.max(1, Math.floor(Number(params.get('start')) || 1)));
  const guides = params.get('guides') === '1';

  const db = serviceClient();
  const { data, error } = await db.from('orders').select('*, order_items (*)').in('id', ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Keep the order the admin selected them in
  const orders = ids.map(id => (data || []).find((o: any) => o.id === id)).filter((o: any) => o && selfPrintItems(o).length > 0);
  if (!orders.length) return NextResponse.json({ error: 'None of those orders have prints to post' }, { status: 400 });

  const [referrals, extras, rates] = await Promise.all([loadReferrals(db, orders as any[]), loadRearExtras(db, orders as any[]), referralRates()]);
  const { labels, thumbKeys } = buildRearLabels(orders, referrals, rates, extras);
  if (labels.length > MAX_LABELS) return NextResponse.json({ error: `Too many labels (${labels.length}); max ${MAX_LABELS}` }, { status: 400 });

  const thumbnails = await fetchThumbnails(thumbKeys);

  const pdf = await generatePrintLabels(labels, { startPosition: start, showGuides: guides, thumbnails });
  const name = orders.length === 1 ? `rear-labels-${(orders[0] as any).order_number}.pdf` : `rear-labels-${new Date().toISOString().slice(0, 10)}-${orders.length}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  });
}
