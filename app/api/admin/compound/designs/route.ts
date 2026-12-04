/** POST /api/admin/compound/designs { title, templateId, slotSources, overrides?, example }: bakes a new catalogue design (hidden from the shop). */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { bakeDesign } from '@/lib/compound/bake';
import { UUID, adminBy, fail, readJson, unavailable } from '@/lib/compound/admin-http';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const denied = await requireAdmin(); if (denied) return denied;
  const body = await readJson(request);
  if (typeof body.templateId !== 'string' || !UUID.test(body.templateId)) return fail('Not found', 404);
  try {
    const out = await bakeDesign(serviceClient(), {
      title: body.title, templateId: body.templateId, slotSources: body.slotSources, overrides: body.overrides, example: body.example ?? {},
    }, await adminBy());
    if (out === 'missing') return unavailable();
    if (!out.ok) return fail('Please fix the design', 400, { errors: out.errors, problems: out.problems });
    return NextResponse.json({ ok: true, id: out.id });
  } catch (e: any) {
    console.error('admin compound design failed', e);
    return fail(e?.message || 'Could not save the design', 500);
  }
}
