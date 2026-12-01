/**
 * Breed divider card QR scan: /d/<breed id>?type=dogs|cats
 * Middleware sends the printed card link (/browse?...&src=divider) here. This records the scan in
 * divider_scans, then redirects to the breed page. Never fails the shopper: any problem, including the
 * table not existing yet, still ends in a redirect.
 */
import { NextRequest, NextResponse } from 'next/server';
import { VISITOR_COOKIE, VISITOR_MAX_AGE_S, validVisitorId, newVisitorId, hashIp, isBotUserAgent } from '@/lib/qr/attribution';
import { serviceClient } from '@/lib/qr/server';
import { browseTypeParam, dividerDestination, isPrefetchRequest, isUuid } from '@/lib/stock/divider-scan';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const REPEAT_WINDOW_MS = 30 * 60 * 1000;

export async function GET(request: NextRequest, { params }: { params: Promise<{ breed: string }> }) {
  let breedId: string | null = null;
  let type = browseTypeParam(request.nextUrl.searchParams.get('type'));
  let visitorId: string | null = null;
  let existingVisitor: string | null = null;

  try {
    const { breed } = await params;
    breedId = isUuid(breed) ? breed.toLowerCase() : null;
    existingVisitor = validVisitorId(request.cookies.get(VISITOR_COOKIE)?.value);
    visitorId = existingVisitor ?? newVisitorId();

    // Only a real navigation is recorded (not link prefetches or data fetches), and only for a valid breed id
    if (breedId && !isPrefetchRequest(request.headers)) {
      const supabase = serviceClient();
      const ua = request.headers.get('user-agent');
      const isBot = isBotUserAgent(ua);

      const { data: breedRow } = await supabase.from('breeds').select('id, animal_type').eq('id', breedId).maybeSingle();
      const animal: string | null = breedRow?.animal_type ?? null;
      if (!type && animal) type = animal === 'cat' ? 'cats' : 'dogs';

      let isRepeat = false;
      if (existingVisitor && !isBot) {
        const { data: recent } = await supabase
          .from('divider_scans')
          .select('id')
          .eq('visitor_id', existingVisitor)
          .eq('breed_id', breedId)
          .gte('created_at', new Date(Date.now() - REPEAT_WINDOW_MS).toISOString())
          .limit(1);
        isRepeat = !!recent?.length;
      }

      const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip');
      const { error } = await supabase.from('divider_scans').insert({
        breed_id: breedRow ? breedId : null,
        animal_type: animal,
        visitor_id: visitorId,
        is_bot: isBot,
        is_repeat: isRepeat,
        ip_hash: hashIp(ip),
        user_agent: ua?.slice(0, 500) ?? null,
        referer: request.headers.get('referer')?.slice(0, 500) ?? null,
      });
      // Table missing (migration not run yet) is expected and silent; log only the error code, never row details
      if (error && error.code !== '42P01' && error.code !== 'PGRST205') console.error('Divider scan: insert failed', error.code);
    }
  } catch {
    // Never fail the shopper
  }

  const response = NextResponse.redirect(new URL(dividerDestination(breedId, type), request.url), 302);
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  if (visitorId && !existingVisitor) {
    response.cookies.set(VISITOR_COOKIE, visitorId, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: VISITOR_MAX_AGE_S,
    });
  }
  return response;
}
