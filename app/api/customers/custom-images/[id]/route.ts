import { NextRequest, NextResponse } from 'next/server';
import { serviceClient } from '@/lib/qr/server';
import { getRequester, canAccessCustomImage } from '@/lib/guest/access';
import { wrapMockups } from '@/lib/mugs/mockup';
import { watermarkTiles } from '@/lib/watermark';
import { customFrameCard, designCard, ensureFrameAssets, frameShapeUrls } from '@/lib/frames/server';
import { frameState } from '@/lib/frames/switch';
import { FRAME_MAX } from '@/lib/frames/frame';
import { readCompoundStored } from '@/lib/compound/read';
import { compoundView } from '@/lib/compound/customer';

export const dynamic = 'force-dynamic';

/**
 * GET /api/customers/custom-images/[id]
 * Status/result of a customised portrait. Works for signed-in customers (by email)
 * and for guests on the device that created it (pt_vid cookie).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const requester = await getRequester(request);
    if (!requester.user && !requester.guestId) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const { data: customImage, error } = await serviceClient()
      .from('customer_custom_images')
      .select('id, customer_email, guest_session_id, catalog_image_id, pet_name, generated_image_url, generated_cloudinary_id, share_token, status, error_message, created_at, generated_at, rating')
      .eq('id', id)
      .maybeSingle();

    // 404 (not 403) for someone else's image, so ids can't be probed
    if (error || !customImage || !canAccessCustomImage(customImage, requester)) {
      return NextResponse.json({ error: 'Custom image not found' }, { status: 404 });
    }

    const { guest_session_id: _g, customer_email: _e, generated_cloudinary_id: gen, ...safe } = customImage as any;
    // Wraparound (2:1) designs: the finished painting on the mug photos (watermarked, like the preview)
    let mugMockups = {};
    if (customImage.status === 'complete' && gen && customImage.catalog_image_id) {
      const { data: design } = await serviceClient().from('image_catalog').select('formats:format_id (aspect_ratio)').eq('id', customImage.catalog_image_id).maybeSingle();
      const f: any = (design as any)?.formats;
      if ((Array.isArray(f) ? f[0] : f)?.aspect_ratio === '2:1') mugMockups = await wrapMockups(gen, { extra: watermarkTiles() }).catch(() => ({}));
    }
    // Framed card: per-size thumbnails for the buy sheet (watermarked; the clean picture is never sent)
    let frame: { thumbs: Record<string, string> } | null = null;
    // Whether they can choose with or without the frame, and which they have now
    let frameChoice: { state: 'on' | 'off'; petName: string | null; nameMax: number } | null = null;
    // Compound design (Mugshot, Wanted poster): the words they can still change, and a small picture of each shape
    let compound: ReturnType<typeof compoundView> = null;
    if (customImage.status === 'complete') {
      const { data: gm } = await serviceClient().from('customer_custom_images').select('generation_metadata').eq('id', id).maybeSingle();
      const card = customFrameCard((gm as any)?.generation_metadata);
      const base = (gm as any)?.generation_metadata?.frame?.base_cloudinary_id;
      if (card && base) {
        await ensureFrameAssets().catch(() => null);
        frame = { thumbs: frameShapeUrls(base, card, 240) };
      }
      const meta = (gm as any)?.generation_metadata;
      if (readCompoundStored(meta?.compound)) {
        const { data: lines } = await serviceClient().from('order_items').select('id').eq('image_id', id).limit(1);
        compound = compoundView(meta, (lines ?? []).length > 0);
      }
      const st = frameState(meta);
      if (st) frameChoice = { state: st, petName: meta?.frame?.pet_name ?? meta?.frame_off?.pet_name ?? null, nameMax: FRAME_MAX.pet };
      else if (customImage.catalog_image_id && (await designCard(serviceClient() as any, customImage.catalog_image_id).catch(() => null))) {
        frameChoice = { state: 'off', petName: null, nameMax: FRAME_MAX.pet };   // made without the frame: it can still be added
      }
    }
    // Bought? (a paid order has this portrait on a line): the page then offers "Give 10%, get 10%"
    let purchased = false;
    if (customImage.status === 'complete') {
      const { data: lines } = await serviceClient().from('order_items').select('order_id').eq('image_id', id).limit(20);
      const orderIds = (lines ?? []).map((l: any) => l.order_id).filter(Boolean);
      if (orderIds.length) {
        const { data: paid } = await serviceClient().from('orders').select('id').in('id', orderIds).eq('payment_status', 'paid').limit(1);
        purchased = !!paid?.length;
      }
    }
    return NextResponse.json({ ...safe, mugMockups, frame, frameChoice, purchased, compound }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('custom-image GET failed', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
