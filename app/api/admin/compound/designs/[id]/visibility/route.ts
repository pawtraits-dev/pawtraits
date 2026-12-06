/**
 * PUT /api/admin/compound/designs/[id]/visibility   body { shown: boolean }
 * Shows or hides a compound design in the shop (image_catalog.is_public). Showing is refused (409) unless the
 * compound switch is on, the design's template is Live and the design's pictures have been drawn. Hiding always works.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { canShowInShop } from '@/lib/compound/admin-rules';
import { compoundEnabled, isCompoundMissing, loadDesignCompound, loadTemplate } from '@/lib/compound/server';
import { UUID, fail, readJson, unavailable } from '@/lib/compound/admin-http';

export const dynamic = 'force-dynamic';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(); if (denied) return denied;
  const { id } = await params;
  if (!UUID.test(id)) return fail('Not found', 404);
  const body = await readJson(request);
  if (typeof body.shown !== 'boolean') return fail('Say whether to show or hide the design.', 400);
  const shown: boolean = body.shown;
  try {
    const db = serviceClient();
    const compound = await loadDesignCompound(db, id);
    if (compound === 'missing') return unavailable();
    if (!compound) return fail('Not found', 404);
    if (shown) {
      const template = await loadTemplate(db, compound.templateId);
      if (template === 'missing') return unavailable();
      const baked = !!compound.baked && Object.values(compound.baked.renders ?? {}).some(Boolean);
      const verdict = canShowInShop({ shown, enabled: await compoundEnabled(), templateStatus: template?.status, baked });
      if (!verdict.ok) return fail(verdict.message, 409);
    }
    const { error } = await db.from('image_catalog').update({ is_public: shown, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) {
      if (isCompoundMissing(error)) return unavailable();
      throw new Error(error.message);
    }
    return NextResponse.json({ ok: true, isPublic: shown });
  } catch (e: any) {
    console.error('admin compound design visibility failed', e);
    return fail(e?.message || 'Could not change whether the design is shown', 500);
  }
}
