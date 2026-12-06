import { NextRequest, NextResponse } from 'next/server';
import { serviceClient } from '@/lib/qr/server';
import { getRequester, canAccessCustomImage } from '@/lib/guest/access';
import { changeCompoundValues } from '@/lib/compound/customer';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/customers/custom-images/[id]/compound  { values: { name_1: 'Daisy', charge: '...', ... } }
 * Change the words on the owner's Mugshot or Wanted poster without a new painting (the pet pictures are stored; the
 * words are drawn again by our renderer). Owner only: the signed-in customer, or the guest on the device that made it
 * (the same check as GET). Refused with 409 once the picture has been ordered, and with 429 after 30 changes.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const requester = await getRequester(request);
    if (!requester.user && !requester.guestId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const supabase = serviceClient();
    const { data: row } = await supabase.from('customer_custom_images').select('id, customer_email, guest_session_id').eq('id', id).maybeSingle();
    // 404 (not 403) for someone else's image, so ids can't be probed
    if (!row || !canAccessCustomImage(row as any, requester)) return NextResponse.json({ error: 'Custom image not found' }, { status: 404 });
    const r = await changeCompoundValues(supabase as any, id, body?.values);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(r.payload, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('custom-image compound change failed', e);
    return NextResponse.json({ error: 'Could not change the words just now. Please try again.' }, { status: 500 });
  }
}
