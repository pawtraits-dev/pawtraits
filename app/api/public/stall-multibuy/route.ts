import { NextResponse } from 'next/server';
import { getMultibuyPrintMedia, getStallMultibuyTiers } from '@/lib/app-settings';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/stall-multibuy → { tiers: [{ count, savingPence }], printMedia: [slug] }
 * The multi-buy saving and which print media count, so the basket and checkout show what the server will charge.
 * tiers [] = switched off. No personal data.
 */
export async function GET() {
  const [tiers, printMedia] = await Promise.all([getStallMultibuyTiers(), getMultibuyPrintMedia()]);
  return NextResponse.json({ tiers, printMedia }, { headers: { 'Cache-Control': 'no-store' } });
}
