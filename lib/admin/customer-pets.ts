/**
 * Admin > Customers > one customer: the extra facts about them (pure helpers, no database).
 *  - matching a customer's rows by email and ids;
 *  - inferPets(): the pets we know about, saved or worked out from customisations and quiz results;
 *  - buildEmailRows / buildOfferRows / buildPreviewRows: sent messages, offers and previews as the page shows them.
 * The route app/api/admin/customers/[id]/profile-extras/route.ts reads the tables and calls these.
 * Tested by scripts/test-customer-pets.ts.
 */
import { PLACEHOLDER_NAMES } from '@/lib/social/privacy';

// ---------------------------------------------------------------------------------------------
// Matching a customer's rows

/** Trimmed and lower-cased, or null when empty */
export const lowerEmail = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  return e ? e : null;
};

/** Escape % _ \ so an address is matched literally by ilike (same rule as lib/marketing/preferences.ts) */
export const likePattern = (email: string): string => email.trim().replace(/[\\%_]/g, c => `\\${c}`);

/** True when the row's address is one of the customer's addresses (case-insensitive); guards against ilike false positives */
export const emailIsOneOf = (rowEmail: unknown, emails: string[]): boolean => {
  const e = lowerEmail(rowEmail);
  return !!e && emails.includes(e);
};

export interface CustomerIdentity {
  profileId: string;
  userIds: string[];
  customerIds: string[];
  emails: string[];
}

const uniq = (list: (string | null | undefined)[]): string[] => Array.from(new Set(list.filter((x): x is string => !!x)));

/** Who this customer is: every user id, customer id and email address we can link to the profile */
export function resolveIdentity(
  profile: { id: string; user_id?: string | null; email?: string | null; customer_id?: string | null },
  customers: { id: string; user_id?: string | null; email?: string | null }[],
): CustomerIdentity {
  return {
    profileId: profile.id,
    userIds: uniq([profile.user_id, ...customers.map(c => c.user_id)]),
    customerIds: uniq([profile.customer_id, ...customers.map(c => c.id)]),
    emails: uniq([lowerEmail(profile.email), ...customers.map(c => lowerEmail(c.email))]),
  };
}

// ---------------------------------------------------------------------------------------------
// Pets we know about

export interface SavedPetRow {
  id: string;
  name: string | null;
  animal_type: string | null;
  breed_id: string | null;
  coat_id: string | null;
  primary_photo_url: string | null;
  photo_urls: string[] | null;
  created_at: string | null;
}

export interface CustomisationRow {
  id: string;
  pet_id: string | null;
  pet_name: string | null;
  pet_breed_id: string | null;
  pet_coat_id: string | null;
  pet_image_url: string | null;
  generated_image_url: string | null;
  created_at: string | null;
  status: string | null;
  rating: number | null;
  share_count: number | null;
}

export interface QuizRow {
  id: string;
  share_code: string;
  quiz_type: string | null;
  pet_id: string | null;
  pet_name: string | null;
  breed_id: string | null;
  animal_type: string | null;
  result_type: string | null;
  completed_at: string | null;
  /** the type's name, looked up by the route */
  typeName?: string | null;
  /** a watermarked picture address for the result, when there is one */
  imageUrl?: string | null;
}

export interface PetInput {
  saved: SavedPetRow[];
  customisations: CustomisationRow[];
  quizResults: QuizRow[];
  /** ids of customisations a paid order line bought */
  bought: string[];
  breeds: Record<string, { name: string; animal: string | null }>;
  coats: Record<string, string>;
}

export interface PetPhoto { url: string; kind: 'own' | 'pawtrait' }

export interface KnownPet {
  key: string;
  name: string;
  animal: 'dog' | 'cat' | null;
  breed: { id: string; name: string } | null;
  coat: string | null;
  photos: PetPhoto[];
  /** true for a pet the customer saved; false for one worked out from their activity */
  saved: boolean;
  savedPetId: string | null;
  counts: { saved: number; customisations: number; quizResults: number; bought: number };
  /** "Saved pet", "3 customisations", "1 quiz result", "2 bought" */
  sources: string[];
  pawsonality: { code: string; name: string | null; shareCode: string; link: string } | null;
  firstSeen: string | null;
  lastSeen: string | null;
}

export const MAX_PHOTOS = 4;
export const quizResultLink = (shareCode: string) => `/quiz/pawsonality/r/${shareCode}`;

/** "Biscuit the Brave" → "biscuit". Placeholders ("Uploaded Pet") and empty names → null */
export function petNameKey(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!s || PLACEHOLDER_NAMES.has(s.toLowerCase())) return null;
  const first = s.split(' ')[0].replace(/[.,!?]+$/, '').toLowerCase();
  return first || null;
}

const animalOf = (raw: string | null | undefined): 'dog' | 'cat' | null => (raw === 'dog' || raw === 'cat' ? raw : null);

export function sourceLabels(c: KnownPet['counts']): string[] {
  const out: string[] = [];
  if (c.saved) out.push('Saved pet');
  if (c.customisations) out.push(`${c.customisations} customisation${c.customisations === 1 ? '' : 's'}`);
  if (c.quizResults) out.push(`${c.quizResults} quiz result${c.quizResults === 1 ? '' : 's'}`);
  if (c.bought) out.push(`${c.bought} bought`);
  return out;
}

interface Group {
  key: string;
  petId: string | null;
  nameKeys: Set<string>;
  names: string[];
  animal: 'dog' | 'cat' | null;
  breedId: string | null;
  coatId: string | null;
  saved: SavedPetRow | null;
  custs: CustomisationRow[];
  quizzes: QuizRow[];
}

type Item =
  | { kind: 'cust'; row: CustomisationRow; petId: string | null; name: string | null; animal: 'dog' | 'cat' | null; breedId: string | null }
  | { kind: 'quiz'; row: QuizRow; petId: string | null; name: string | null; animal: 'dog' | 'cat' | null; breedId: string | null };

const newerFirst = (a: string | null, b: string | null) => String(b ?? '').localeCompare(String(a ?? ''));

/**
 * Group saved pets, customisations and quiz results into pets.
 *  1. The same pet_id is one pet.
 *  2. Otherwise the same first name (case ignored; placeholders skipped) with a compatible animal and breed.
 *     A missing breed fits any breed; two different known breeds are two pets; a dog and a cat are two pets.
 */
export function inferPets(input: PetInput): KnownPet[] {
  const groups: Group[] = [];
  const byPetId: Record<string, Group> = {};
  let seq = 0;

  const addGroup = (petId: string | null): Group => {
    const g: Group = { key: petId ? `pet:${petId}` : `inferred:${++seq}`, petId, nameKeys: new Set(), names: [], animal: null, breedId: null, coatId: null, saved: null, custs: [], quizzes: [] };
    groups.push(g);
    if (petId) byPetId[petId] = g;
    return g;
  };
  const learn = (g: Group, name: string | null, animal: 'dog' | 'cat' | null, breedId: string | null, coatId: string | null) => {
    const k = petNameKey(name);
    if (k) { g.nameKeys.add(k); if (name && !g.names.includes(name.trim())) g.names.push(name.trim()); }
    if (!g.animal && animal) g.animal = animal;
    if (!g.breedId && breedId) g.breedId = breedId;
    if (!g.coatId && coatId) g.coatId = coatId;
  };
  const breedAnimal = (breedId: string | null) => (breedId ? animalOf(input.breeds[breedId]?.animal) : null);

  for (const s of input.saved) {
    const g = byPetId[s.id] ?? addGroup(s.id);
    g.saved = s;
    learn(g, s.name, animalOf(s.animal_type) ?? breedAnimal(s.breed_id), s.breed_id, s.coat_id);
  }

  const items: Item[] = [
    ...input.customisations.map((row): Item => ({ kind: 'cust', row, petId: row.pet_id, name: row.pet_name, animal: breedAnimal(row.pet_breed_id), breedId: row.pet_breed_id })),
    ...input.quizResults.map((row): Item => ({ kind: 'quiz', row, petId: row.pet_id, name: row.pet_name, animal: animalOf(row.animal_type) ?? breedAnimal(row.breed_id), breedId: row.breed_id })),
  ];
  // Rows tied to a pet id first, then rows with a known breed, so a missing breed joins an existing pet rather than founding one
  const rank = (i: Item) => (i.petId ? 0 : i.breedId ? 1 : 2);
  items.sort((a, b) => rank(a) - rank(b));

  const compatible = (g: Group, it: Item) =>
    !(g.animal && it.animal && g.animal !== it.animal) && !(g.breedId && it.breedId && g.breedId !== it.breedId);

  for (const it of items) {
    let g: Group | undefined;
    if (it.petId) {
      g = byPetId[it.petId] ?? addGroup(it.petId);
    } else {
      const k = petNameKey(it.name);
      if (!k) continue; // no usable name and no pet id: cannot say which pet this is
      const matches = groups.filter(x => x.nameKeys.has(k) && compatible(x, it));
      g = matches.sort((a, b) => (b.custs.length + b.quizzes.length + (b.saved ? 1 : 0)) - (a.custs.length + a.quizzes.length + (a.saved ? 1 : 0)))[0] ?? addGroup(null);
    }
    const coat = it.kind === 'cust' ? it.row.pet_coat_id : null;
    learn(g, it.name, it.animal, it.breedId, coat);
    if (it.kind === 'cust') g.custs.push(it.row); else g.quizzes.push(it.row);
  }

  const bought = new Set(input.bought);
  const out: KnownPet[] = groups.map(g => {
    const custs = [...g.custs].sort((a, b) => newerFirst(a.created_at, b.created_at));
    const quizzes = [...g.quizzes].sort((a, b) => newerFirst(a.completed_at, b.completed_at));

    const photos: PetPhoto[] = [];
    const seen = new Set<string>();
    const push = (url: string | null | undefined, kind: PetPhoto['kind']) => {
      if (!url || seen.has(url) || photos.length >= MAX_PHOTOS) return;
      seen.add(url);
      photos.push({ url, kind });
    };
    push(g.saved?.primary_photo_url, 'own');
    for (const u of g.saved?.photo_urls ?? []) push(u, 'own');
    for (const c of custs) push(c.pet_image_url, 'own');
    for (const c of custs) if (c.status === 'complete') push(c.generated_image_url, 'pawtrait');
    for (const q of quizzes) push(q.imageUrl, 'pawtrait');

    const counts = {
      saved: g.saved ? 1 : 0,
      customisations: custs.length,
      quizResults: quizzes.length,
      bought: custs.filter(c => bought.has(c.id)).length,
    };
    const latestPaw = quizzes.find(q => q.quiz_type === 'pawsonality' && q.result_type);
    const dates = [g.saved?.created_at, ...custs.map(c => c.created_at), ...quizzes.map(q => q.completed_at)].filter((d): d is string => !!d).sort();
    const breed = g.breedId ? { id: g.breedId, name: input.breeds[g.breedId]?.name ?? 'Unknown breed' } : null;
    return {
      key: g.key,
      name: (g.saved?.name || g.names[0] || 'Unnamed pet').trim(),
      animal: g.animal ?? breedAnimal(g.breedId),
      breed,
      coat: g.coatId ? input.coats[g.coatId] ?? null : null,
      photos,
      saved: !!g.saved,
      savedPetId: g.saved?.id ?? null,
      counts,
      sources: sourceLabels(counts),
      pawsonality: latestPaw ? { code: latestPaw.result_type!, name: latestPaw.typeName ?? null, shareCode: latestPaw.share_code, link: quizResultLink(latestPaw.share_code) } : null,
      firstSeen: dates[0] ?? null,
      lastSeen: dates[dates.length - 1] ?? null,
    };
  });

  return out.sort((a, b) => Number(b.saved) - Number(a.saved) || newerFirst(a.lastSeen, b.lastSeen));
}

// ---------------------------------------------------------------------------------------------
// Quiz results

export interface QuizResultRow {
  id: string;
  quiz_type: string | null;
  share_code: string;
  pet_name: string | null;
  animal_type: string | null;
  breed_id: string | null;
  result_type: string | null;
  completed_at: string | null;
  shared_at: string | null;
  share_platform: string | null;
  converted_to_purchase: boolean | null;
  typeName?: string | null;
  imageUrl?: string | null;
}

export interface QuizResultView {
  id: string;
  quiz: string | null;
  petName: string;
  animal: 'dog' | 'cat' | null;
  breed: string | null;
  typeCode: string | null;
  typeName: string | null;
  completedAt: string | null;
  shared: boolean;
  platform: string | null;
  converted: boolean;
  photoUrl: string | null;
  link: string | null;
}

export function buildQuizViews(rows: QuizResultRow[], breeds: Record<string, { name: string }>): QuizResultView[] {
  return [...rows].sort((a, b) => newerFirst(a.completed_at, b.completed_at)).map(r => ({
    id: r.id,
    quiz: r.quiz_type,
    petName: (r.pet_name ?? '').trim() || 'Unnamed pet',
    animal: animalOf(r.animal_type),
    breed: r.breed_id ? breeds[r.breed_id]?.name ?? null : null,
    typeCode: r.result_type,
    typeName: r.typeName ?? null,
    completedAt: r.completed_at,
    shared: !!r.shared_at,
    platform: r.share_platform ?? null,
    converted: !!r.converted_to_purchase,
    photoUrl: r.imageUrl ?? null,
    link: r.quiz_type === 'pawsonality' ? quizResultLink(r.share_code) : null,
  }));
}

// ---------------------------------------------------------------------------------------------
// Emails

export interface QueueRow {
  id: string;
  template_key: string;
  channel?: string | null;
  subject: string | null;
  status: string;
  scheduled_for: string | null;
  sent_at: string | null;
  failed_at: string | null;
  error_message: string | null;
  created_at: string | null;
}
export interface TemplateRow { template_key: string; name: string | null; category: string | null }
export interface EventRow { message_queue_id: string | null; event_type: string; event_timestamp: string | null }

export interface EmailView {
  id: string;
  templateKey: string;
  templateName: string;
  category: string | null;
  subject: string | null;
  status: string;
  date: string | null;
  scheduledFor: string | null;
  sentAt: string | null;
  failedAt: string | null;
  error: string | null;
  opened: boolean;
  openedAt: string | null;
  clicked: boolean;
  clickedAt: string | null;
}

export const MAX_EMAILS = 200;

/** The newest `max` queue rows, each id once */
export function newestQueueRows<T extends QueueRow>(rows: T[], max = MAX_EMAILS): T[] {
  const seen = new Set<string>();
  const date = (q: QueueRow) => q.sent_at ?? q.failed_at ?? q.scheduled_for ?? q.created_at;
  return rows.filter(q => (seen.has(q.id) ? false : (seen.add(q.id), true))).sort((a, b) => newerFirst(date(a), date(b))).slice(0, max);
}

/** Newest first, at most 200, with the template's friendly name and whether the Resend webhook recorded an open or a click */
export function buildEmailRows(queue: QueueRow[], templates: TemplateRow[], events: EventRow[]): EmailView[] {
  const tpl: Record<string, TemplateRow> = {};
  for (const t of templates) tpl[t.template_key] = t;
  const first: Record<string, Record<string, string | null>> = {};
  for (const e of events) {
    if (!e.message_queue_id || (e.event_type !== 'opened' && e.event_type !== 'clicked')) continue;
    const by = (first[e.message_queue_id] ??= {});
    const prev = by[e.event_type];
    if (prev === undefined || (e.event_timestamp && (!prev || e.event_timestamp < prev))) by[e.event_type] = e.event_timestamp;
  }
  const seen = new Set<string>();
  const rows = queue.filter(q => (seen.has(q.id) ? false : (seen.add(q.id), true)));
  const view = (q: QueueRow): EmailView => {
    const t = tpl[q.template_key];
    const ev = first[q.id] ?? {};
    return {
      id: q.id,
      templateKey: q.template_key,
      templateName: t?.name || q.template_key,
      category: t?.category ?? null,
      subject: q.subject,
      status: q.status,
      date: q.sent_at ?? q.failed_at ?? q.scheduled_for ?? q.created_at,
      scheduledFor: q.scheduled_for,
      sentAt: q.sent_at,
      failedAt: q.failed_at,
      error: q.error_message,
      opened: 'opened' in ev,
      openedAt: ev.opened ?? null,
      clicked: 'clicked' in ev,
      clickedAt: ev.clicked ?? null,
    };
  };
  return rows.map(view).sort((a, b) => newerFirst(a.date, b.date)).slice(0, MAX_EMAILS);
}

export interface OfferRow {
  id: string;
  status: string;
  round: string | null;
  campaign_id: string | null;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  error: string | null;
  created_at: string | null;
}
export interface OfferView {
  id: string;
  status: string;
  label: string;
  campaign: string | null;
  sentAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  /** why it was skipped or failed (the offers table keeps this in its error column) */
  reason: string | null;
  createdAt: string | null;
}

export function buildOfferRows(rows: OfferRow[], campaignNames: Record<string, string>): OfferView[] {
  return [...rows].sort((a, b) => newerFirst(a.sent_at ?? a.created_at, b.sent_at ?? b.created_at)).map(r => {
    const campaign = r.campaign_id ? campaignNames[r.campaign_id] ?? null : null;
    const label = r.round === '1' ? 'First offer' : r.round === '2' ? 'Second offer' : campaign ? 'Campaign' : r.round?.startsWith('campaign:') ? 'Campaign' : 'Offer';
    return {
      id: r.id, status: r.status, label, campaign, sentAt: r.sent_at, openedAt: r.opened_at, clickedAt: r.clicked_at,
      reason: r.status === 'skipped' || r.status === 'failed' ? r.error : null,
      createdAt: r.created_at,
    };
  });
}

export interface PreviewRow {
  id: string;
  custom_image_id: string | null;
  send_count: number | null;
  last_sent_at: string | null;
  open_count: number | null;
  opened_at: string | null;
  marketing_ticked: boolean | null;
  created_at: string | null;
}
export interface PreviewView {
  id: string;
  pictureUrl: string | null;
  petName: string | null;
  sendCount: number;
  lastSentAt: string | null;
  openCount: number;
  openedAt: string | null;
  marketingTicked: boolean;
  createdAt: string | null;
}

export function buildPreviewRows(rows: PreviewRow[], pictures: Record<string, { url: string | null; petName: string | null }>): PreviewView[] {
  return [...rows].sort((a, b) => newerFirst(a.last_sent_at ?? a.created_at, b.last_sent_at ?? b.created_at)).map(r => ({
    id: r.id,
    pictureUrl: (r.custom_image_id && pictures[r.custom_image_id]?.url) || null,
    petName: (r.custom_image_id && pictures[r.custom_image_id]?.petName) || null,
    sendCount: r.send_count ?? 0,
    lastSentAt: r.last_sent_at,
    openCount: r.open_count ?? 0,
    openedAt: r.opened_at,
    marketingTicked: !!r.marketing_ticked,
    createdAt: r.created_at,
  }));
}

/** A block that could not be read (table missing, migration not run, read failed) */
export interface Unavailable { unavailable: true }
export const UNAVAILABLE: Unavailable = { unavailable: true };
