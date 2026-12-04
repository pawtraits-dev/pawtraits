/** POST /api/admin/compound/templates { starter: true }: adds the starter templates that are not there yet. */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { addStarterTemplates } from '@/lib/compound/admin';
import { adminBy, fail, readJson, unavailable } from '@/lib/compound/admin-http';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const denied = await requireAdmin(); if (denied) return denied;
  const body = await readJson(request);
  if (body.starter !== true) return fail('Nothing to do.');
  try {
    const out = await addStarterTemplates(serviceClient(), await adminBy());
    return out === 'missing' ? unavailable() : NextResponse.json(out);
  } catch (e: any) {
    console.error('admin compound starter templates failed', e);
    return fail(e?.message || 'Could not add the starter templates', 500);
  }
}
