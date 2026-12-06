/** GET /api/admin/compound/backgrounds: the uploaded background pictures, newest first. Read-only. */
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/qr/server';
import { fail } from '@/lib/compound/admin-http';
import { cloudName, listBackgrounds, thumbBase } from '@/lib/compound/pictures';

export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await requireAdmin(); if (denied) return denied;
  try {
    return NextResponse.json({ backgrounds: await listBackgrounds(), thumbBase: thumbBase(cloudName()) });
  } catch (e: any) {
    console.error('admin compound backgrounds failed', e);
    return fail(e?.message || 'Could not load the backgrounds', 500);
  }
}
