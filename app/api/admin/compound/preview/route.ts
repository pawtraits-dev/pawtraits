/**
 * POST /api/admin/compound/preview { templateId, definition?, slotSources, overrides?, values, shape, longPx? }
 * One picture (JPEG data URL), its layout problems and `geometry` (where each layer and item was drawn). Nothing is saved or uploaded.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { previewImage, resolveForAdmin } from '@/lib/compound/bake';
import { UUID, fail, readJson, unavailable } from '@/lib/compound/admin-http';
import { SHAPES, type Shape } from '@/lib/compound/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const denied = await requireAdmin(); if (denied) return denied;
  const body = await readJson(request);
  if (typeof body.templateId !== 'string' || !UUID.test(body.templateId)) return fail('Not found', 404);
  if (!(SHAPES as unknown[]).includes(body.shape)) return fail('The shape must be 2:3, 3:4, 3:2 or 4:3.');
  const t0 = Date.now();
  try {
    const r = await resolveForAdmin(serviceClient(), {
      templateId: body.templateId, definition: body.definition, slotSources: body.slotSources, overrides: body.overrides, values: body.values ?? {},
    });
    if (r === 'missing') return unavailable();
    if (!r.ok) return fail('Please fix the preview', 400, { errors: r.errors });
    if (!r.spec.layouts[body.shape as Shape]) return fail('Please fix the preview', 400, { errors: [`This template has no ${body.shape} layout.`] });
    const out = await previewImage(r.spec, body.shape, Number(body.longPx));
    return NextResponse.json({ ...out, ms: Date.now() - t0 });
  } catch (e: any) {
    console.error('admin compound preview failed', e);
    return fail(e?.message || 'Could not draw the preview', 500);
  }
}
