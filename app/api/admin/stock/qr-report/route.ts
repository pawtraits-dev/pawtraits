/**
 * GET /api/admin/stock/qr-report?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Sticker scan → order performance by location, the most scanned designs (thumbnail, breed, link)
 * and totals by breed.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { fetchAll } from '@/lib/marketing/audiences';
import { designInfo } from '@/lib/stock/trade-prints';
import { rollUpImages, rollUpBreeds, mergeCardScans, type ScanRow } from '@/lib/stock/qr-report';
import { rollUpDividerScans, dividerScansByDay, type DividerScanRow } from '@/lib/stock/divider-scan';

export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const sp = request.nextUrl.searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const defaultFrom = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const from = DATE_RE.test(sp.get('from') || '') ? sp.get('from')! : defaultFrom;
  const to = DATE_RE.test(sp.get('to') || '') ? sp.get('to')! : today;

  const supabase = serviceClient();

  // Per-location daily rows from the view, rolled up here
  const { data: daily, error } = await supabase
    .from('qr_location_daily')
    .select('*')
    .gte('day', from)
    .lte('day', to);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const byLocation = new Map<string, { location_code: string; scans: number; unique_visitors: number; orders: number; revenue_pence: number }>();
  for (const r of daily ?? []) {
    const key = r.location_code;
    const agg = byLocation.get(key) ?? { location_code: key, scans: 0, unique_visitors: 0, orders: 0, revenue_pence: 0 };
    agg.scans += r.scans; agg.unique_visitors += r.unique_visitors; agg.orders += r.orders; agg.revenue_pence += Number(r.revenue_pence) || 0;
    byLocation.set(key, agg);
  }

  // Scanned designs in range (non-bot). Paged: Supabase returns at most 1,000 rows per request.
  const fromTs = `${from}T00:00:00Z`;
  const toTs = new Date(new Date(`${to}T00:00:00Z`).getTime() + 864e5).toISOString();
  let scans: ScanRow[] = [];
  let scansTruncated = false;
  try {
    const got = await fetchAll<ScanRow>((a, b) => supabase
      .from('qr_scans')
      .select('stock_ref, image_id, order_id')
      .eq('is_bot', false)
      .gte('created_at', fromTs)
      .lt('created_at', toTs)
      .order('created_at')
      .range(a, b));
    scans = got.rows; scansTruncated = got.truncated;
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Could not load scans' }, { status: 500 });
  }

  const info = await designInfo(supabase, Array.from(new Set(scans.map(s => s.image_id).filter((id): id is string => !!id))));
  const images = rollUpImages(scans, info);
  const topImages = images.slice(0, 50);
  // Breed divider card scans in range (non-bot). The table may not exist yet: then the report works as before.
  let cardRows: DividerScanRow[] = [];
  let cardTruncated = false;
  let cardScansMissing = false;
  try {
    const got = await fetchAll<DividerScanRow>((a, b) => supabase
      .from('divider_scans')
      .select('breed_id, visitor_id, ip_hash, created_at')
      .eq('is_bot', false)
      .gte('created_at', fromTs)
      .lt('created_at', toTs)
      .order('created_at')
      .range(a, b));
    cardRows = got.rows; cardTruncated = got.truncated;
  } catch (e: any) {
    // Missing table (migration not run): say so. Any other failure just leaves card scans out of this report.
    cardScansMissing = /divider_scans|does not exist|schema cache/i.test(String(e?.message ?? ''));
  }
  const cardByBreed = rollUpDividerScans(cardRows);
  const cardBreedNames = new Map<string, { name: string; animal: string | null }>();
  const cardBreedIds = cardByBreed.map(c => c.breed_id).filter((id): id is string => !!id);
  if (cardBreedIds.length) {
    const { data: breedRows } = await supabase.from('breeds').select('id, name, animal_type').in('id', cardBreedIds.slice(0, 500));
    for (const b of breedRows ?? []) cardBreedNames.set(b.id, { name: b.name, animal: b.animal_type ?? null });
  }
  const byBreed = mergeCardScans(rollUpBreeds(images), cardByBreed, cardBreedNames);

  // "Email me this preview" requests that carried a stall scan, by location (skipped quietly before the preview-emails migration)
  const previewByCode = new Map<string, { requested: number; opened: number }>();
  const { data: reqs, error: reqErr } = await supabase.from('preview_email_requests').select('pos_location_id, opened_at')
    .not('pos_location_id', 'is', null).gte('created_at', fromTs).lt('created_at', toTs).limit(20000);
  if (!reqErr && reqs?.length) {
    const { data: locs } = await supabase.from('stock_locations').select('id, code').in('id', Array.from(new Set(reqs.map((r: any) => r.pos_location_id))));
    const codeOf = new Map((locs ?? []).map((l: any) => [l.id, l.code]));
    for (const r of reqs as any[]) {
      const code = codeOf.get(r.pos_location_id);
      if (!code) continue;
      const agg = previewByCode.get(code) ?? { requested: 0, opened: 0 };
      agg.requested++; if (r.opened_at) agg.opened++;
      previewByCode.set(code, agg);
    }
  }
  const locations = Array.from(byLocation.values()).sort((a, b) => b.scans - a.scans)
    .map(l => ({ ...l, preview_emails: previewByCode.get(l.location_code)?.requested ?? 0, preview_emails_opened: previewByCode.get(l.location_code)?.opened ?? 0 }));

  return NextResponse.json({
    from, to,
    locations,
    daily: daily ?? [],
    topImages,
    byBreed,
    totalScans: scans.length,
    cardScans: cardScansMissing ? null : {
      total: cardRows.length,
      // One row per breed scanned (most scanned first), with its name, dog/cat, visitors and last scan
      byBreed: cardByBreed.map(c => ({
        breed_id: c.breed_id,
        breed: (c.breed_id && cardBreedNames.get(c.breed_id)?.name) || 'Unknown breed',
        animal: (c.breed_id && cardBreedNames.get(c.breed_id)?.animal) || null,
        scans: c.scans,
        visitors: c.visitors,
        last_at: c.last_at,
      })),
      byDay: dividerScansByDay(cardRows),
      truncated: cardTruncated,
    },
    cardScansMissing,
    scansTruncated,
  });
}
