/**
 * GET /api/admin/compound/designs/[id]   the design's compound data, title and template name
 * PUT /api/admin/compound/designs/[id]   same body as POST /designs: draws the pictures again and updates the design (is_public is never changed)
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { getDesign } from '@/lib/compound/admin';
import { bakeDesign } from '@/lib/compound/bake';
import { UUID, adminBy, fail, readJson, unavailable } from '@/lib/compound/admin-http';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(); if (denied) return denied;
  const { id } = await params;
  if (!UUID.test(id)) return fail('Not found', 404);
  try {
    const out = await getDesign(serviceClient(), id);
    if (out === 'missing') return unavailable();
    if (!out) return fail('Not found', 404);
    return NextResponse.json(out);
  } catch (e: any) {
    console.error('admin compound design failed', e);
    return fail(e?.message || 'Could not load the design', 500);
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(); if (denied) return denied;
  const { id } = await params;
  if (!UUID.test(id)) return fail('Not found', 404);
  const body = await readJson(request);
  if (typeof body.templateId !== 'string' || !UUID.test(body.templateId)) return fail('Not found', 404);
  try {
    const out = await bakeDesign(serviceClient(), {
      id, title: body.title, templateId: body.templateId, slotSources: body.slotSources, overrides: body.overrides, example: body.example ?? {},
    }, await adminBy());
    if (out === 'missing') return unavailable();
    if (!out.ok) return out.notFound ? fail('Not found', 404) : fail('Please fix the design', 400, { errors: out.errors, problems: out.problems });
    return NextResponse.json({ ok: true, id: out.id });
  } catch (e: any) {
    console.error('admin compound design save failed', e);
    return fail(e?.message || 'Could not save the design', 500);
  }
}
