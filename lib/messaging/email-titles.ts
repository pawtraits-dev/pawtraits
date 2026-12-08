/**
 * Display titles for customised lines in order emails (server only). A customised line's stored title is generic
 * ("Custom Pawtrait of Biscuit · Theme", "Your custom Pawtrait · Theme"); the email shows the design's own
 * breed-safe name instead, with " · made for Biscuit" when the pet's real name is known. Catalogue lines are left
 * out of the map: their own title is already the design's.
 *
 * The lookup is a nicety. It never fails and never holds an email up: any error or a slow answer gives an empty
 * map, and the email falls back to the stored titles.
 */
import { petLineFor } from '@/lib/fulfillment/rear-labels';

export const EMAIL_TITLE_TIMEOUT_MS = 3000;

/** "Game Day Glory", or "Game Day Glory · made for Biscuit" when the name is a real one (placeholders such as "Uploaded Pet" are dropped) */
export function emailDisplayTitle(designTitle: string, petName: string | null | undefined): string {
  const line = petLineFor(petName);                    // "Made for Biscuit" or null
  return line ? `${designTitle} · made for ${line.replace(/^Made for /, '')}` : designTitle;
}

/** order_items.id → display title, for the lines that have a design name */
export function buildEmailTitles(items: any[], designTitles: Map<string, string>, petNames: Map<string, string | null>): Map<string, string> {
  const out = new Map<string, string>();
  for (const i of items ?? []) {
    const design = designTitles.get(i.id);
    if (design) out.set(i.id, emailDisplayTitle(design, petNames.get(i.id)));
  }
  return out;
}

export interface EmailTitleLoaders {
  designTitles: (items: any[]) => Promise<Map<string, string>>;
  petNames: (items: any[]) => Promise<Map<string, string | null>>;
}

const UUID = /^[0-9a-f-]{36}$/i;

async function defaultLoaders(db: any): Promise<EmailTitleLoaders> {
  const { loadDesignTitlesForItems } = await import('@/lib/fulfillment/label-data');
  return {
    designTitles: items => loadDesignTitlesForItems(db, items),
    petNames: async items => {
      const ids = Array.from(new Set(items.map(i => String(i.image_id || '')).filter(i => UUID.test(i))));
      const byImage = new Map<string, string | null>();
      if (ids.length) {
        const { data } = await db.from('customer_custom_images').select('id, pet_name').in('id', ids);
        for (const c of data ?? []) byImage.set(c.id, c.pet_name ?? null);
      }
      return new Map(items.map(i => [i.id, byImage.get(String(i.image_id)) ?? null] as [string, string | null]));
    },
  };
}

/** One batched lookup per order. Never throws; an empty map means "use the stored titles". */
export async function loadEmailTitles(
  db: any,
  orderItems: any[],
  opts: { timeoutMs?: number; loaders?: EmailTitleLoaders } = {},
): Promise<Map<string, string>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const items = (orderItems ?? []).filter(i => i?.id && i.image_id);
    if (!items.length) return new Map();
    const work = (async () => {
      const loaders = opts.loaders ?? await defaultLoaders(db);
      const [designs, pets] = await Promise.all([
        loaders.designTitles(items),
        loaders.petNames(items).catch(() => new Map<string, string | null>()),   // no pet names still gives the design names
      ]);
      return buildEmailTitles(items, designs, pets);
    })();
    work.catch(() => {});                                // a late failure after the timeout is not an unhandled rejection
    const timeout = new Promise<Map<string, string>>(resolve => { timer = setTimeout(() => resolve(new Map()), opts.timeoutMs ?? EMAIL_TITLE_TIMEOUT_MS); });
    return await Promise.race([work, timeout]);
  } catch {
    return new Map();
  } finally {
    if (timer) clearTimeout(timer);
  }
}
