import { NextResponse } from 'next/server';
import { getMultibuyConfig, getMultibuyPrintMedia } from '@/lib/app-settings';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/stall-multibuy → { pctTiers: [{ count, pct }], capPence, printMedia: [slug] }
 * The multi-buy percentages, the most a basket can save (0 = no limit) and which print media count, so the basket
 * and checkout show what the server will charge. pctTiers [] = switched off. No personal data.
 */
export async function GET() {
  const [{ pctTiers, capPence }, printMedia] = await Promise.all([getMultibuyConfig(), getMultibuyPrintMedia()]);
  return NextResponse.json({ pctTiers, capPence, printMedia }, { headers: { 'Cache-Control': 'no-store' } });
}
