/**
 * Shared by the label PDF routes (server only): the order ids in the URL, the customer's own referral code,
 * the pet names and picture ids for the rear labels, and the thumbnails. Read-only; nothing is logged.
 */
import { NextRequest } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { selfPrintItems } from '@/lib/fulfillment/shared';
import { resolveOrderImage } from '@/lib/orders/order-image';
import { getReferralDetailsForEmails, siteBaseUrl } from '@/lib/referrals/share';

export const UUID = /^[0-9a-f-]{36}$/i;

cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });

/** ?ids=a,b,c: 1–100 uuids, de-duplicated, in the order given; null when invalid */
export function parseOrderIds(request: NextRequest): string[] | null {
  const ids = (new URL(request.url).searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!ids.length || ids.length > 100 || ids.some(id => !UUID.test(id))) return null;
  return Array.from(new Set(ids));
}

/** The customer's own referral code per order (read-only: no codes are made while printing) */
export async function loadReferrals(db: any, orders: any[]): Promise<Map<string, { code: string; shareUrl: string }>> {
  const byEmail = await getReferralDetailsForEmails(db, orders.map((o: any) => o.customer_email), { baseUrl: siteBaseUrl() });
  const referrals = new Map<string, { code: string; shareUrl: string }>();
  for (const o of orders) {
    if (String(o.order_type || '').startsWith('partner')) continue; // a partner's order for a client: not the customer's own parcel
    const d = byEmail.get(String(o.customer_email || '').toLowerCase());
    if (d) referrals.set(o.id, { code: d.code, shareUrl: d.shareUrl });
  }
  return referrals;
}

/** Pet names (custom images) and picture public ids, keyed by order_items.id: one lookup per kind */
export async function loadRearExtras(db: any, orders: any[]): Promise<{ petNames: Map<string, string | null>; publicIds: Map<string, string | null> }> {
  const items = orders.flatMap(o => selfPrintItems(o));
  const imageIds = Array.from(new Set(items.map(i => String(i.image_id || '')).filter(Boolean)));
  const uuidIds = imageIds.filter(i => UUID.test(i));   // order_items.image_id is text; custom and catalogue image ids are uuids
  const petById = new Map<string, string | null>();
  if (uuidIds.length) {
    const { data: custom } = await db.from('customer_custom_images').select('id, pet_name').in('id', uuidIds);
    for (const c of custom ?? []) petById.set(c.id, c.pet_name ?? null);
  }
  const publicIds = await loadPublicIds(db, orders);
  const petNames = new Map<string, string | null>();
  for (const i of items) petNames.set(i.id, petById.get(String(i.image_id)) ?? null);
  return { petNames, publicIds };
}

/** order_items.id → the Cloudinary public id of the line's picture (null when none), for the lines we post */
export async function loadPublicIds(db: any, orders: any[]): Promise<Map<string, string | null>> {
  const items = orders.flatMap(o => selfPrintItems(o));
  const imageIds = Array.from(new Set(items.map(i => String(i.image_id || '')).filter(Boolean)));
  const publicById = new Map<string, string | null>();
  await Promise.all(imageIds.map(async id => {
    try { publicById.set(id, (await resolveOrderImage(db, id))?.cloudinaryPublicId ?? null); } catch { publicById.set(id, null); }
  }));
  const publicIds = new Map<string, string | null>();
  for (const i of items) publicIds.set(i.id, publicById.get(String(i.image_id)) ?? null);
  return publicIds;
}

async function thumbnail(publicId: string): Promise<Uint8Array | null> {
  try {
    const url = cloudinary.url(publicId, { width: 300, height: 400, crop: 'fill', gravity: 'auto', quality: 85, format: 'jpg' });
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch { return null; }
}

export async function fetchThumbnails(thumbKeys: Map<string, string>): Promise<Map<string, Uint8Array>> {
  const thumbnails = new Map<string, Uint8Array>();
  await Promise.all(Array.from(thumbKeys.entries()).map(async ([key, publicId]) => { const b = await thumbnail(publicId); if (b) thumbnails.set(key, b); }));
  return thumbnails;
}

/** order_items.id → picture bytes for the lines we post: one fetch per distinct public id; lines with no picture are left out */
export async function loadItemThumbnails(db: any, orders: any[]): Promise<Map<string, Uint8Array>> {
  const publicIds = await loadPublicIds(db, orders);
  const keys = new Map<string, string>();
  publicIds.forEach(pid => { if (pid) keys.set(pid, pid); });
  const byPublicId = await fetchThumbnails(keys);
  const out = new Map<string, Uint8Array>();
  publicIds.forEach((pid, itemId) => { const b = pid ? byPublicId.get(pid) : null; if (b) out.set(itemId, b); });
  return out;
}
