/** POST /api/admin/compound/detect-box { publicId }: finds the paper area (content box) of an uploaded background. */
import { NextRequest, NextResponse } from 'next/server';
import { createCanvas, loadImage } from 'canvas';
import { v2 as cloudinary } from 'cloudinary';
import { requireAdmin } from '@/lib/qr/server';
import { fail, readJson } from '@/lib/compound/admin-http';
import { detectContentBox } from '@/lib/compound/raster';
import { configureCloudinary } from '@/lib/compound/render-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const denied = await requireAdmin(); if (denied) return denied;
  const body = await readJson(request);
  const publicId = typeof body.publicId === 'string' ? body.publicId.trim() : '';
  if (!publicId || publicId.length > 200 || !/^[A-Za-z0-9_\-./]+$/.test(publicId) || publicId.includes('..')) return fail('Not found', 404);
  try {
    configureCloudinary();
    const img = await loadImage(cloudinary.url(publicId, { secure: true, type: 'upload', format: 'png', transformation: [{ height: 800, crop: 'limit' }] }));
    const canvas = createCanvas(img.width, img.height);
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, canvas.width, canvas.height);
    return NextResponse.json({ box: detectContentBox(data.data, canvas.width, canvas.height) });
  } catch (e: any) {
    console.error('admin compound detect box failed', e);
    return fail(e?.message || 'Could not read the picture', 500);
  }
}
