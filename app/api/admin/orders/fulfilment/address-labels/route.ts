/**
 * Address labels PDF: GET ?ids=<orderId>,<orderId>…&start=<1–21>&guides=1
 * One label per order that has prints we post ourselves (foamex), for the parcel: name, address and postcode.
 * Same CL2163 sheet as the rear labels (63.5 × 38.1 mm, 21 per A4 sheet, black ink). Read-only; nothing is logged.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { selfPrintItems } from '@/lib/fulfillment/shared';
import { buildAddressLabels } from '@/lib/fulfillment/address-labels';
import { generateAddressLabels } from '@/lib/stock/print-labels';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
const MAX_LABELS = 630;   // 30 sheets
const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const ids = parseIds(request);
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

  const labels = buildAddressLabels(orders);
  if (labels.length > MAX_LABELS) return NextResponse.json({ error: `Too many labels (${labels.length}); max ${MAX_LABELS}` }, { status: 400 });

  const pdf = await generateAddressLabels(labels, { startPosition: start, showGuides: guides });
  const name = `address-labels-${new Date().toISOString().slice(0, 10)}-${labels.length}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  });
}

function parseIds(request: NextRequest): string[] | null {
  const ids = (new URL(request.url).searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!ids.length || ids.length > 100 || ids.some(id => !UUID.test(id))) return null;
  return Array.from(new Set(ids));
}
