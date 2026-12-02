/**
 * GET /api/admin/customers/[id]/profile-extras
 * Read-only extras for the admin customer page: the pets we know about (saved, or worked out from
 * customisations and quiz results), their quiz results, and the emails and marketing choices on record.
 * [id] is the user_profiles id, as on the customer detail page.
 *
 * A customer's rows are matched by user id, customer id and email address (case-insensitive, ilike with
 * % _ \ escaped). A guest who used another address is not linked. Each block is read on its own: when a
 * table is missing or a read fails that block is { unavailable: true } and the rest still comes back.
 * Nothing here writes, and no email address is logged.
 */
import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { chunks, fetchAll } from '@/lib/marketing/audiences';
import { loadOutcomes } from '@/lib/admin/customisation-stats';
import {
  UNAVAILABLE, buildEmailRows, buildOfferRows, buildPreviewRows, buildQuizViews, emailIsOneOf, newestQueueRows, MAX_EMAILS, inferPets, likePattern, resolveIdentity,
  type CustomisationRow, type CustomerIdentity, type EventRow, type OfferRow, type PreviewRow, type QueueRow, type QuizResultRow, type SavedPetRow, type TemplateRow,
} from '@/lib/admin/customer-pets';

export const dynamic = 'force-dynamic';

const picture = (imageId: string | null | undefined) => (imageId ? `/api/secure-images/${imageId}?variant=mid_size&w=400` : null);
const byId = <T extends { id: string }>(rows: T[]): T[] => Array.from(new Map(rows.map(r => [r.id, r])).values());

/** Run one read; any failure (table not there, network) becomes null so the block can say "unavailable" */
async function attempt<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try { return await fn(); } catch (e) { console.error(`customer profile-extras: ${label} unavailable`, (e as Error)?.message); return null; }
}
const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data ?? ([] as unknown as T); };

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const { id } = await params;
  const supabase = serviceClient();

  const { data: profile } = await supabase.from('user_profiles').select('id, user_id, email, customer_id').eq('id', id).eq('user_type', 'customer').maybeSingle();
  if (!profile) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

  // The customers row(s): by user id or by email
  const custRows: { id: string; user_id: string | null; email: string | null }[] = [];
  const crit: PromiseLike<any>[] = [];
  if (profile.user_id) crit.push(supabase.from('customers').select('id, user_id, email').eq('user_id', profile.user_id));
  if (profile.customer_id) crit.push(supabase.from('customers').select('id, user_id, email').eq('id', profile.customer_id));
  if (profile.email) crit.push(supabase.from('customers').select('id, user_id, email').ilike('email', likePattern(profile.email)));
  for (const r of await Promise.all(crit)) custRows.push(...((r.data ?? []) as any[]));
  const who = resolveIdentity(profile, byId(custRows));

  // ---- shared reads
  const savedP = attempt('pets', () => loadSavedPets(supabase, who));
  const custP = attempt('customisations', () => loadCustomisations(supabase, who));
  const [saved, custs] = await Promise.all([savedP, custP]);
  const petIds = Array.from(new Set([...(saved ?? []).map(p => p.id), ...(custs ?? []).map(c => c.pet_id).filter((x): x is string => !!x)]));
  const quizzes = await attempt('quiz results', () => loadQuizResults(supabase, who, petIds));

  // ---- lookups
  const breedIds = Array.from(new Set([...(saved ?? []).map(p => p.breed_id), ...(custs ?? []).map(c => c.pet_breed_id), ...(quizzes ?? []).map(q => q.breed_id)].filter((x): x is string => !!x)));
  const coatIds = Array.from(new Set([...(saved ?? []).map(p => p.coat_id), ...(custs ?? []).map(c => c.pet_coat_id)].filter((x): x is string => !!x)));
  const quizIds = Array.from(new Set((quizzes ?? []).map(q => q.quiz_id)));
  const [breedList, coatList, typeList, outcomes] = await Promise.all([
    attempt('breeds', async () => (await Promise.all(chunks(breedIds, 100).map(c => supabase.from('breeds').select('id, name, animal_type').in('id', c)))).flatMap(r => must<any[]>(r))),
    attempt('coats', async () => (await Promise.all(chunks(coatIds, 100).map(c => supabase.from('coats').select('id, name').in('id', c)))).flatMap(r => must<any[]>(r))),
    attempt('quiz types', async () => (quizIds.length ? must<any[]>(await supabase.from('quiz_result_types').select('quiz_id, code, name, design_image_id').in('quiz_id', quizIds)) : [])),
    attempt('purchases', () => loadOutcomes(supabase, custs ?? [])),
  ]);
  const breeds: Record<string, { name: string; animal: string | null }> = {};
  for (const b of breedList ?? []) breeds[b.id] = { name: b.name, animal: b.animal_type ?? null };
  const coats: Record<string, string> = {};
  for (const c of coatList ?? []) coats[c.id] = c.name;
  const types: Record<string, { name: string; design: string | null }> = {};
  for (const t of typeList ?? []) types[`${t.quiz_id}:${t.code}`] = { name: t.name, design: t.design_image_id ?? null };
  const bought = (custs ?? []).filter(c => outcomes?.get(c.id)?.purchased).map(c => c.id);

  const quizRows = (quizzes ?? []).map(q => {
    const t = types[`${q.quiz_id}:${q.result_type}`];
    return { ...q, typeName: t?.name ?? null, imageUrl: picture(q.result_image_id ?? t?.design ?? null) };
  });

  // ---- block A: pets
  const pets = saved === null && custs === null && quizzes === null ? UNAVAILABLE : {
    items: inferPets({ saved: saved ?? [], customisations: custs ?? [], quizResults: quizRows, bought, breeds, coats }),
    // sources we could not read, so the page can say the list may be short
    missing: [saved === null && 'saved pets', custs === null && 'customisations', quizzes === null && 'quiz results'].filter(Boolean) as string[],
  };

  // ---- block B: quiz results
  const quizBlock = quizzes === null ? UNAVAILABLE : { items: buildQuizViews(quizRows, breeds) };

  // ---- block C: emails
  const [sent, previews, offers, consent] = await Promise.all([
    attempt('sent emails', () => loadSentEmails(supabase, who)),
    attempt('preview emails', () => loadPreviews(supabase, who, custs ?? [])),
    attempt('offers', () => loadOffers(supabase, who)),
    attempt('consent', () => loadConsent(supabase, who)),
  ]);

  return NextResponse.json({
    pets,
    quizResults: quizBlock,
    emails: {
      sent: sent ?? UNAVAILABLE,
      previews: previews ?? UNAVAILABLE,
      offers: offers ?? UNAVAILABLE,
      consent: consent ?? UNAVAILABLE,
    },
  });
}

// ---------------------------------------------------------------------------------------------
// Readers (each page through fetchAll or reads a bounded number of rows; never one query per row)

async function loadSavedPets(supabase: SupabaseClient, who: CustomerIdentity): Promise<SavedPetRow[]> {
  const cols = 'id, name, animal_type, breed_id, coat_id, primary_photo_url, photo_urls, created_at';
  const reads: PromiseLike<any>[] = [];
  // Same rule as the existing pets endpoint (get_user_pets): active pets only
  if (who.userIds.length) reads.push(supabase.from('pets').select(cols).in('user_id', who.userIds).eq('is_active', true).limit(1000));
  if (who.customerIds.length) reads.push(supabase.from('pets').select(cols).in('customer_id', who.customerIds).eq('is_active', true).limit(1000));
  return byId((await Promise.all(reads)).flatMap(r => must<SavedPetRow[]>(r)));
}

async function loadCustomisations(supabase: SupabaseClient, who: CustomerIdentity): Promise<CustomisationRow[]> {
  const cols = 'id, customer_email, pet_id, pet_name, pet_breed_id, pet_coat_id, pet_image_url, generated_image_url, created_at, status, rating, share_count';
  const page = (build: (a: number, b: number) => PromiseLike<any>) => fetchAll<any>(build).then(r => r.rows);
  const byCustomer = who.customerIds.length
    ? page((a, b) => supabase.from('customer_custom_images').select(cols).in('customer_id', who.customerIds).order('created_at', { ascending: false }).order('id').range(a, b))
    : Promise.resolve([] as any[]);
  const byEmail = Promise.all(who.emails.map(email => page((a, b) => supabase.from('customer_custom_images').select(cols).ilike('customer_email', likePattern(email)).order('created_at', { ascending: false }).order('id').range(a, b))));
  const [idRows, emailRows] = await Promise.all([byCustomer, byEmail]);
  // a row found by customer id is theirs; one found by address must really be one of their addresses
  return byId([...idRows, ...emailRows.flat().filter(r => emailIsOneOf(r.customer_email, who.emails))]) as CustomisationRow[];
}

type QuizDbRow = QuizResultRow & { quiz_id: string; pet_id: string | null; result_image_id: string | null };

async function loadQuizResults(supabase: SupabaseClient, who: CustomerIdentity, petIds: string[]): Promise<QuizDbRow[]> {
  const cols = 'id, quiz_id, quiz_type, share_code, pet_id, pet_name, animal_type, breed_id, email, result_type, result_image_id, completed_at, shared_at, share_platform, converted_to_purchase';
  const reads: Promise<any[]>[] = [];
  if (who.userIds.length) reads.push(fetchAll<any>((a, b) => supabase.from('quiz_results').select(cols).in('user_id', who.userIds).order('completed_at', { ascending: false }).order('id').range(a, b)).then(r => r.rows));
  for (const part of chunks(petIds, 100)) reads.push(fetchAll<any>((a, b) => supabase.from('quiz_results').select(cols).in('pet_id', part).order('completed_at', { ascending: false }).order('id').range(a, b)).then(r => r.rows));
  for (const email of who.emails) reads.push(fetchAll<any>((a, b) => supabase.from('quiz_results').select(cols).ilike('email', likePattern(email)).order('completed_at', { ascending: false }).order('id').range(a, b)).then(r => r.rows));
  return byId((await Promise.all(reads)).flat()) as QuizDbRow[];
}

async function loadSentEmails(supabase: SupabaseClient, who: CustomerIdentity) {
  // Never the body. recipient_id is a user id for inbox messages and a customer id elsewhere, so try every id we have.
  const cols = 'id, template_key, recipient_email, channel, subject, status, scheduled_for, sent_at, failed_at, error_message, created_at';
  const ids = Array.from(new Set([...who.userIds, ...who.customerIds, who.profileId]));
  const byEmail = await Promise.all(who.emails.map(email => supabase.from('message_queue').select(cols).eq('channel', 'email').ilike('recipient_email', likePattern(email)).order('created_at', { ascending: false }).limit(MAX_EMAILS)));
  const byId_ = ids.length ? [await supabase.from('message_queue').select(cols).eq('channel', 'email').in('recipient_id', ids).order('created_at', { ascending: false }).limit(MAX_EMAILS)] : [];
  const found = [
    ...byEmail.flatMap(r => must<any[]>(r)).filter(r => emailIsOneOf(r.recipient_email, who.emails)),
    ...byId_.flatMap(r => must<any[]>(r)),
  ] as QueueRow[];
  const keep = newestQueueRows(byId(found), MAX_EMAILS);

  const keys = Array.from(new Set(keep.map(r => r.template_key)));
  const [templates, events] = await Promise.all([
    keys.length ? supabase.from('message_templates').select('template_key, name, category').in('template_key', keys) : Promise.resolve({ data: [], error: null }),
    Promise.all(chunks(keep.map(r => r.id), 100).map(part => supabase.from('message_events').select('message_queue_id, event_type, event_timestamp').in('message_queue_id', part).in('event_type', ['opened', 'clicked']))),
  ]);
  // Templates and events are extras: if they cannot be read the emails still show, by key and without opens
  const eventRows = events.flatMap(r => (r.error ? [] : (r.data ?? []))) as EventRow[];
  return { items: buildEmailRows(keep, templates.error ? [] : ((templates.data ?? []) as TemplateRow[]), eventRows), opensKnown: !events.some(r => r.error) };
}

async function loadPreviews(supabase: SupabaseClient, who: CustomerIdentity, custs: CustomisationRow[]) {
  const cols = 'id, email, custom_image_id, send_count, last_sent_at, open_count, opened_at, marketing_ticked, created_at';
  const reads: PromiseLike<any>[] = [];
  for (const email of who.emails) reads.push(supabase.from('preview_email_requests').select(cols).ilike('email', likePattern(email)).order('created_at', { ascending: false }).limit(200));
  if (who.customerIds.length) reads.push(supabase.from('preview_email_requests').select(cols).in('customer_id', who.customerIds).order('created_at', { ascending: false }).limit(200));
  const rows = byId((await Promise.all(reads)).flatMap(r => must<any[]>(r))) as (PreviewRow & { email: string })[];

  const pictures: Record<string, { url: string | null; petName: string | null }> = {};
  for (const c of custs) pictures[c.id] = { url: c.generated_image_url ?? c.pet_image_url, petName: c.pet_name };
  const missing = Array.from(new Set(rows.map(r => r.custom_image_id).filter((x): x is string => !!x && !pictures[x])));
  for (const part of chunks(missing, 100)) {
    const { data } = await supabase.from('customer_custom_images').select('id, pet_name, generated_image_url, pet_image_url').in('id', part);
    for (const c of data ?? []) pictures[(c as any).id] = { url: (c as any).generated_image_url ?? (c as any).pet_image_url, petName: (c as any).pet_name };
  }
  return { items: buildPreviewRows(rows, pictures) };
}

async function loadOffers(supabase: SupabaseClient, who: CustomerIdentity) {
  // The offers table keeps why an offer was skipped or failed in its error column
  const cols = 'id, email, status, round, campaign_id, sent_at, opened_at, clicked_at, error, created_at';
  const reads = who.emails.map(email => supabase.from('preview_offers').select(cols).ilike('email', likePattern(email)).order('created_at', { ascending: false }).limit(200));
  const rows = byId((await Promise.all(reads)).flatMap(r => must<any[]>(r))).filter(r => emailIsOneOf(r.email, who.emails)) as OfferRow[];
  const campaignIds = Array.from(new Set(rows.map(r => r.campaign_id).filter((x): x is string => !!x)));
  const names: Record<string, string> = {};
  if (campaignIds.length) {
    const { data } = await supabase.from('offer_campaigns').select('id, name').in('id', campaignIds);   // a campaign name is a nicety: no error if unreadable
    for (const c of data ?? []) names[(c as any).id] = (c as any).name;
  }
  return { items: buildOfferRows(rows, names) };
}

async function loadConsent(supabase: SupabaseClient, who: CustomerIdentity) {
  // email_preferences and email_preference_events hold the address lower-cased
  const prefCols = 'email, status, topics, basis, consent_source, consented_at, unsubscribed_at, unsubscribe_source';
  const evCols = 'id, email, action, source, basis, wording, topics, created_at';
  if (!who.emails.length) return { current: [], history: [] };
  const [prefs, events] = await Promise.all([
    supabase.from('email_preferences').select(prefCols).in('email', who.emails),
    supabase.from('email_preference_events').select(evCols).in('email', who.emails).order('created_at', { ascending: false }).limit(200),
  ]);
  return { current: must<any[]>(prefs), history: must<any[]>(events) };
}
