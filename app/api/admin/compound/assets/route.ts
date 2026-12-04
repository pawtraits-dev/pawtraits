/** POST /api/admin/compound/assets (multipart: file): uploads a background picture; PNG, JPEG or WebP up to 20 MB. */
import { NextRequest, NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { requireAdmin } from '@/lib/qr/server';
import { fail } from '@/lib/compound/admin-http';
import { configureCloudinary } from '@/lib/compound/render-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const MAX_BYTES = 20 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export async function POST(request: NextRequest) {
  const denied = await requireAdmin(); if (denied) return denied;
  try {
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!file || typeof file === 'string') return fail('Choose a picture to upload.');
    if (!TYPES.includes(file.type)) return fail('The picture must be a PNG, JPEG or WebP.');
    if (file.size > MAX_BYTES) return fail('The picture must be 20 MB or smaller.');
    const buffer = Buffer.from(await file.arrayBuffer());
    configureCloudinary();
    const res = await new Promise<{ public_id: string; width: number; height: number }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { resource_type: 'image', folder: 'pawtraits/compound-assets' },
        (err, result) => { if (err || !result) reject(err ?? new Error('Cloudinary upload returned nothing')); else resolve(result as any); },
      );
      stream.end(buffer);
    });
    return NextResponse.json({ publicId: res.public_id, width: res.width, height: res.height });
  } catch (e: any) {
    console.error('admin compound asset upload failed', e);
    return fail(e?.message || 'Could not upload the picture', 500);
  }
}
