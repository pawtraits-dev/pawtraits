/**
 * Admin → Catalogue → a design → Print crop (lib/print/print-crop.ts).
 * GET    the saved position (null = centre), the picture's size and a preview picture
 * PATCH  { x?, y?, versions? }  save the position (0 to 1; 0.5 is stored as centre), and on its breed versions when asked
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { readFrameOverlay } from '@/lib/frames/frame';
import { normalisePosition } from '@/lib/print/print-crop';
import { PRINT_CROP_MIGRATION, isMissingCropColumn } from '@/lib/print/print-crop-server';

export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const supabase = serviceClient();

  const { data: row } = await supabase.from('image_catalog').select('id, cloudinary_public_id').eq('id', id).maybeSingle();
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: pos, error: posErr } = await supabase.from('image_catalog').select('print_crop_x, print_crop_y').eq('id', id).maybeSingle();
  if (posErr) {
    if (isMissingCropColumn(posErr)) return NextResponse.json({ ready: false, message: PRINT_CROP_MIGRATION });
    return NextResponse.json({ error: posErr.message }, { status: 500 });
  }

  // A framed card prints from its clean picture (the frame is drawn inside each print)
  const { data: fr, error: frErr } = await supabase.from('image_catalog').select('frame_overlay').eq('id', id).maybeSingle();
  const fo = frErr ? null : readFrameOverlay((fr as any)?.frame_overlay);
  const framed = !!(fo?.applied && fo.clean_public_id);
  const sourceId: string | null = framed ? fo!.clean_public_id : (row as any).cloudinary_public_id ?? null;

  // No Cloudinary Admin API call here: it is rate-limited and order print files need it. The browser reads the
  // picture's size from a delivery URL with fl_getinfo instead (not rate-limited).
  const source = null;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const infoUrl = sourceId && cloudName ? `https://res.cloudinary.com/${cloudName}/image/upload/fl_getinfo/${sourceId}` : null;
  const previewUrl = sourceId && cloudName ? `https://res.cloudinary.com/${cloudName}/image/upload/c_limit,w_600,h_600/f_auto,q_auto/${sourceId}` : null;

  const { count, error: vErr } = await supabase.from('image_catalog').select('id', { count: 'exact', head: true }).eq('variation_of', id);

  return NextResponse.json({
    ready: true,
    position: { x: normalisePosition((pos as any)?.print_crop_x), y: normalisePosition((pos as any)?.print_crop_y) },
    source, previewUrl, infoUrl, framed,
    versions: vErr ? 0 : (count ?? 0),
  });
}

const valid = (v: unknown) => v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  if (!valid(body?.x) || !valid(body?.y)) return NextResponse.json({ error: 'Position must be a number from 0 to 1' }, { status: 400 });
  const x = normalisePosition(body?.x);
  const y = normalisePosition(body?.y);
  const supabase = serviceClient();

  const { data: row } = await supabase.from('image_catalog').select('id').eq('id', id).maybeSingle();
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const fields = { print_crop_x: x, print_crop_y: y };
  const { error } = await supabase.from('image_catalog').update(fields).eq('id', id);
  if (error) return NextResponse.json({ error: isMissingCropColumn(error) ? PRINT_CROP_MIGRATION : error.message }, { status: isMissingCropColumn(error) ? 409 : 500 });

  let versionsUpdated = 0;
  if (body?.versions === true) {
    const { data: done, error: vErr } = await supabase.from('image_catalog').update(fields).eq('variation_of', id).select('id');
    if (vErr) return NextResponse.json({ error: `Saved on this design, but not on its versions: ${vErr.message}` }, { status: 500 });
    versionsUpdated = done?.length ?? 0;
  }
  return NextResponse.json({ ok: true, position: { x, y }, versionsUpdated });
}
