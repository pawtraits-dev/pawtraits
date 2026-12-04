/**
 * POST /api/admin/compound/check-options { templateId, definition?, slotSources, overrides?, values }
 * Tries every choice (charges, rewards...) in the layout and lists the ones that do not fit.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { checkEveryOption, resolveForAdmin } from '@/lib/compound/bake';
import { UUID, fail, readJson, unavailable } from '@/lib/compound/admin-http';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const denied = await requireAdmin(); if (denied) return denied;
  const body = await readJson(request);
  if (typeof body.templateId !== 'string' || !UUID.test(body.templateId)) return fail('Not found', 404);
  try {
    const r = await resolveForAdmin(serviceClient(), {
      templateId: body.templateId, definition: body.definition, slotSources: body.slotSources, overrides: body.overrides, values: body.values ?? {},
    });
    if (r === 'missing') return unavailable();
    if (!r.ok) return fail('Please fix the check', 400, { errors: r.errors });
    return NextResponse.json({ failures: checkEveryOption(r.spec, r.definition, r.lists) });
  } catch (e: any) {
    console.error('admin compound option check failed', e);
    return fail(e?.message || 'Could not check the choices', 500);
  }
}
