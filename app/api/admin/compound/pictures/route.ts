/** GET /api/admin/compound/pictures: catalogue pictures to choose from (?q= &show= &added= &animal= &page=), or ?ids=a,b for known ones. Read-only. */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { fail } from '@/lib/compound/admin-http';
import { cloudName, picturesByIds, readAdded, readAnimal, readPage, readShow, searchPictures, thumbBase } from '@/lib/compound/pictures';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const denied = await requireAdmin(); if (denied) return denied;
  try {
    const sp = new URL(request.url).searchParams;
    const base = thumbBase(cloudName());
    const db = serviceClient();
    const ids = sp.get('ids');
    if (ids !== null) {
      const pictures = await picturesByIds(db, ids.split(',').map(s => s.trim()).filter(Boolean));
      return NextResponse.json({ pictures, thumbBase: base });
    }
    const r = await searchPictures(db, { q: sp.get('q'), show: readShow(sp.get('show')), added: readAdded(sp.get('added')), animal: readAnimal(sp.get('animal')), page: readPage(sp.get('page')) });
    return NextResponse.json({ ...r, thumbBase: base });
  } catch (e: any) {
    console.error('admin compound pictures failed', e);
    return fail(e?.message || 'Could not load the pictures', 500);
  }
}
