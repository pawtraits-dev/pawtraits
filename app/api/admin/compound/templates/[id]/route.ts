/**
 * GET /api/admin/compound/templates/[id]   the template, its current definition, versions and designs
 * PUT /api/admin/compound/templates/[id]   { name?, status?, definition?, notes? }: a new definition is saved as a new version
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { getTemplate, saveTemplate } from '@/lib/compound/admin';
import { UUID, adminBy, fail, readJson, unavailable } from '@/lib/compound/admin-http';

export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(); if (denied) return denied;
  const { id } = await params;
  if (!UUID.test(id)) return fail('Not found', 404);
  try {
    const out = await getTemplate(serviceClient(), id);
    if (out === 'missing') return unavailable();
    if (!out) return fail('Not found', 404);
    return NextResponse.json(out);
  } catch (e: any) {
    console.error('admin compound template failed', e);
    return fail(e?.message || 'Could not load the template', 500);
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(); if (denied) return denied;
  const { id } = await params;
  if (!UUID.test(id)) return fail('Not found', 404);
  const body = await readJson(request);
  try {
    const out = await saveTemplate(serviceClient(), id, {
      name: body.name === undefined ? undefined : String(body.name),
      status: body.status,
      definition: body.definition,
      notes: typeof body.notes === 'string' ? body.notes : undefined,
    }, await adminBy());
    if (out === 'missing') return unavailable();
    if (!out) return fail('Not found', 404);
    if (!out.ok) return fail('Please fix the template', 400, { errors: out.errors });
    return NextResponse.json({ ok: true, version: out.version });
  } catch (e: any) {
    console.error('admin compound template save failed', e);
    return fail(e?.message || 'Could not save the template', 500);
  }
}
