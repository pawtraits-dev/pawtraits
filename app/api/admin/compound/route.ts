/** GET /api/admin/compound: templates, choice lists and compound designs for the admin pages. */
import { NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { adminOverview } from '@/lib/compound/admin';
import { fail, unavailable } from '@/lib/compound/admin-http';

export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await requireAdmin(); if (denied) return denied;
  try {
    const out = await adminOverview(serviceClient());
    return out === 'missing' ? unavailable() : NextResponse.json(out);
  } catch (e: any) {
    console.error('admin compound overview failed', e);
    return fail(e?.message || 'Could not load compound designs', 500);
  }
}
