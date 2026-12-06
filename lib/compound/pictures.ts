/**
 * Compound designs admin (server only): catalogue pictures and uploaded backgrounds to choose from.
 * Read-only. The pure parts are tested in scripts/test-compound-pictures.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { v2 as cloudinary } from 'cloudinary';
import { UUID } from './admin-http';
import { designTitle } from './admin-rules';
import { configureCloudinary } from './render-server';
import { COMPOUND_TAG } from './types';
import type { Added, Animal, BackgroundCard, PictureCard, Show } from './picture-types';

export type { Added, Animal, BackgroundCard, PictureCard, Show } from './picture-types';
export const PAGE_SIZE = 48;

/** Keeps letters (any language), digits, spaces, ' and -; the text goes into a PostgREST or(...) filter. */
export function cleanSearch(q: unknown): string {
  if (typeof q !== 'string') return '';
  // ASCII: letters, digits, space, ' and -. Beyond ASCII: letters of any language (no symbols, punctuation or spaces).
  const keep = Array.from(q).filter(c => {
    const n = c.charCodeAt(0);
    if (n < 0x80) return /[A-Za-z0-9 '\-]/.test(c);
    if (n < 0xc0 || n === 0xd7 || n === 0xf7) return false;
    return !(n >= 0x2000 && n <= 0x2bff) && !(n >= 0x3000 && n <= 0x303f) && !(n >= 0xff00 && n <= 0xff0f) && !(n >= 0xd800 && n <= 0xdfff);
  }).join('');
  return keep.replace(/ +/g, ' ').trim().slice(0, 60).trim();
}
export function readShow(v: unknown): Show { return v === 'hidden' || v === 'shown' ? v : 'all'; }
export function readAdded(v: unknown): Added { return v === '7' || v === '30' ? v : 'any'; }
export function readAnimal(v: unknown): Animal { return v === 'dog' || v === 'cat' ? v : ''; }
export function readPage(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(200, Math.max(0, n)) : 0;
}

export function thumbBase(cloud: string): string {
  return cloud ? `https://res.cloudinary.com/${cloud}/image/upload/c_limit,w_320,h_320/f_jpg,q_80/` : '';
}
export function thumbFor(publicId: string, cloud: string): string {
  return publicId && cloud ? thumbBase(cloud) + publicId : '';
}

export function toCard(row: any, cloud: string): PictureCard {
  return {
    id: row.id,
    title: designTitle(row.description) || 'Untitled',
    breed: row.breeds?.name ?? null,
    isPublic: row.is_public === true,
    createdAt: row.created_at,
    thumbUrl: thumbFor(row.cloudinary_public_id ?? '', cloud),
    pets: typeof row.subject_count === 'number' && row.subject_count > 0 ? row.subject_count : 1,
  };
}

/** A compound design cannot fill a slot. */
export function isPickable(row: { tags?: string[] | null }): boolean {
  return !(Array.isArray(row.tags) && row.tags.includes(COMPOUND_TAG));
}

export const cloudName = (): string => process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || '';

const COLUMNS = 'id, description, is_public, created_at, cloudinary_public_id, tags, subject_count, breeds(name)';

export async function searchPictures(
  db: SupabaseClient,
  opts: { q?: unknown; show?: Show; added?: Added; animal?: Animal; page?: number },
): Promise<{ pictures: PictureCard[]; hasMore: boolean; total: number }> {
  const cloud = cloudName();
  const q = cleanSearch(opts.q);
  const page = opts.page ?? 0;
  let query = db.from('image_catalog').select(COLUMNS, { count: 'exact' }).not('is_customer_generated', 'is', true);
  if (opts.show === 'hidden') query = query.eq('is_public', false);
  else if (opts.show === 'shown') query = query.eq('is_public', true);
  if (opts.added === '7' || opts.added === '30') {
    query = query.gte('created_at', new Date(Date.now() - Number(opts.added) * 86400000).toISOString());
  }
  if (q) {
    const { data: bs, error: be } = await db.from('breeds').select('id').ilike('name', `%${q}%`).limit(50);
    if (be) throw new Error(`breeds: ${be.message}`);
    const ids = (bs ?? []).map((b: any) => b.id);
    query = query.or(`description.ilike.%${q}%,prompt_text.ilike.%${q}%` + (ids.length ? `,breed_id.in.(${ids.join(',')})` : ''));
  }
  if (opts.animal === 'dog' || opts.animal === 'cat') {
    // Same rule as the "Run a batch" picker: a pet of that kind (main pet or any pet of a multi-pet design)
    const { data: bs } = await db.from('breeds').select('id').eq('animal_type', opts.animal);
    const breedIds = (bs ?? []).map((b: any) => b.id);
    const ids = breedIds.length ? breedIds : ['00000000-0000-0000-0000-000000000000'];
    const { data: subs } = await db.from('image_catalog_subjects').select('image_catalog_id').in('breed_id', ids).limit(5000);
    const via = Array.from(new Set((subs ?? []).map((r: any) => r.image_catalog_id))).slice(0, 800);
    query = via.length ? query.or(`breed_id.in.(${ids.join(',')}),id.in.(${via.join(',')})`) : query.in('breed_id', ids);
  }
  const { data, error, count } = await query.order('created_at', { ascending: false }).order('id').range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
  if (error) throw new Error(`pictures: ${error.message}`);
  const rows = (data ?? []) as any[];
  return { pictures: rows.filter(isPickable).map(r => toCard(r, cloud)), hasMore: rows.length >= PAGE_SIZE, total: count ?? rows.length };
}

/** The cards for up to 4 ids, in the order given; null for an id that is not valid or not found. */
export async function picturesByIds(db: SupabaseClient, ids: string[]): Promise<Array<PictureCard | null>> {
  const list = ids.slice(0, 4).map(i => (typeof i === 'string' ? i.trim() : ''));
  const good = list.filter(i => UUID.test(i));
  if (good.length === 0) return list.map(() => null);
  const { data, error } = await db.from('image_catalog').select(COLUMNS).in('id', good);
  if (error) throw new Error(`pictures: ${error.message}`);
  const cloud = cloudName();
  const byId = new Map<string, PictureCard>();
  for (const r of (data ?? []) as any[]) byId.set(r.id, toCard(r, cloud));
  return list.map(i => byId.get(i) ?? null);
}

export async function listBackgrounds(): Promise<BackgroundCard[]> {
  configureCloudinary();
  const cloud = cloudName();
  const res: any = await cloudinary.api.resources({ type: 'upload', prefix: 'pawtraits/compound-assets/', max_results: 100 });
  return ((res?.resources ?? []) as any[])
    .map(r => ({ publicId: String(r.public_id), width: Number(r.width) || 0, height: Number(r.height) || 0, createdAt: String(r.created_at ?? ''), thumbUrl: thumbFor(String(r.public_id), cloud) }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
