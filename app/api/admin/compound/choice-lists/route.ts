/** PUT /api/admin/compound/choice-lists { key, label, options, maxLength }: creates or updates a shared list of choices. */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { saveChoiceList } from '@/lib/compound/admin';
import { fail, readJson, unavailable } from '@/lib/compound/admin-http';

export const dynamic = 'force-dynamic';

export async function PUT(request: NextRequest) {
  const denied = await requireAdmin(); if (denied) return denied;
  const body = await readJson(request);
  try {
    const out = await saveChoiceList(serviceClient(), { key: body.key, label: body.label, options: body.options, maxLength: body.maxLength });
    if (out === 'missing') return unavailable();
    if (!out.ok) return fail(out.error);
    return NextResponse.json({ ok: true, list: out.list });
  } catch (e: any) {
    console.error('admin compound choice list failed', e);
    return fail(e?.message || 'Could not save the list', 500);
  }
}
