/**
 * The reference picture for a customer painting (likeness version, one pet): the ORIGINAL upload the chosen design
 * was made from (a breed version's image_catalog.variation_of), not the breed version the customer picked. The
 * composition is the same; the animal in it is not a lookalike of the customer's pet. Found by the admin consistency
 * test ("Original upload of this design + pet cropped close"), which the owner chose on 3 Dec 2026.
 * Every step falls back to the chosen design, so this can never stop a preview.
 * Only for breed / coat versions of the same shape (see pickReference). CUSTOMER_DESIGN_IMAGE=watermarked does not apply here:
 * the original is always the clean picture.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { v2 as cloudinary } from 'cloudinary';

export interface ReferenceChoice {
  /** image_catalog id of the picture used as the reference */
  id: string;
  /** true: the original upload; false: the chosen design itself */
  original: boolean;
  /** Cloudinary public id of the original (only when original) */
  publicId: string | null;
}

/**
 * variation_key is the parts of a combination joined by "|" (lib/variations/combos.ts variationKey): b:<breed>, c:<coat>,
 * o:<outfit>, f:<format>. Team kits and multi-animal versions have no key of their own. Only a key made of breed and coat
 * parts (b: / c:) is the same picture with a different animal.
 */
export function isBreedCoatKey(key: string | null | undefined): boolean {
  if (!key) return false;
  const parts = key.split('|');
  return parts.every((x) => (x.startsWith('b:') || x.startsWith('c:')) && x.length > 2);
}

/**
 * The original when the design is a breed / coat version of it (same composition, same shape) and the original has a
 * picture; otherwise the design itself. Outfit, team-kit, format and multi-animal versions use the design. Pure.
 */
export function pickReference(p: {
  designId: string; variationOf?: string | null; originalPublicId?: string | null;
  variationKey?: string | null; designFormatId?: string | null; originalFormatId?: string | null;
}): ReferenceChoice {
  const sameShape = !!p.designFormatId && p.designFormatId === p.originalFormatId;
  if (p.variationOf && p.originalPublicId && isBreedCoatKey(p.variationKey) && sameShape) return { id: p.variationOf, original: true, publicId: p.originalPublicId };
  return { id: p.designId, original: false, publicId: null };
}

/**
 * The design's variation_of, variation_key and format, and the original's format and CLEAN picture (no frame, words or
 * plate, as the chosen design's own reference is), in small reads of their own (no join, so a missing column only makes
 * the query error). Never throws; nulls on any problem.
 */
export async function readOriginalReference(supabase: SupabaseClient, designId: string): Promise<{
  variationOf: string | null; originalPublicId: string | null; variationKey: string | null; designFormatId: string | null; originalFormatId: string | null;
}> {
  const none = { variationOf: null, originalPublicId: null, variationKey: null, designFormatId: null, originalFormatId: null };
  try {
    const { data: v } = await supabase.from('image_catalog').select('variation_of').eq('id', designId).maybeSingle();
    const variationOf = ((v as any)?.variation_of as string | undefined) ?? null;
    if (!variationOf) return none;
    const { data: k } = await supabase.from('image_catalog').select('variation_key').eq('id', designId).maybeSingle();
    const { data: f } = await supabase.from('image_catalog').select('format_id').eq('id', designId).maybeSingle();
    const { data: orig } = await supabase.from('image_catalog').select('cloudinary_public_id').eq('id', variationOf).maybeSingle();
    const { data: of } = await supabase.from('image_catalog').select('format_id').eq('id', variationOf).maybeSingle();
    const rawId = ((orig as any)?.cloudinary_public_id as string | undefined) ?? null;
    let originalPublicId = rawId;
    if (rawId) {
      // The baked picture (frame, words, plate) is not what Gemini should copy: use the clean one, as for the chosen design
      const { cleanPictureId } = await import('@/lib/captions/server');
      originalPublicId = (await cleanPictureId(supabase, variationOf, rawId).catch(() => null)) ?? rawId;
    }
    return {
      variationOf, originalPublicId,
      variationKey: ((k as any)?.variation_key as string | undefined) ?? null,
      designFormatId: ((f as any)?.format_id as string | undefined) ?? null,
      originalFormatId: ((of as any)?.format_id as string | undefined) ?? null,
    };
  } catch {
    return none;
  }
}

/** The reference to paint from for this design: the original (id and clean 1024 px URL), or null = use the chosen design. Never throws. */
export async function originalReferenceFor(supabase: SupabaseClient, designId: string): Promise<{ id: string; url: string } | null> {
  try {
    const found = await readOriginalReference(supabase, designId);
    const pick = pickReference({ designId, ...found });
    if (!pick.original || !pick.publicId) return null;
    return { id: pick.id, url: originalReferenceUrl(pick.publicId) };
  } catch {
    return null;
  }
}

/** The original's clean picture: no watermark, up to 1024 px, JPEG (as the consistency test builds it) */
export function originalReferenceUrl(publicId: string): string {
  return cloudinary.url(publicId, { width: 1024, crop: 'limit', format: 'jpg', quality: 90, secure: true });
}
