/**
 * The reference picture for a customer painting (likeness version, one pet): the ORIGINAL upload the chosen design
 * was made from (a breed version's image_catalog.variation_of), not the breed version the customer picked. The
 * composition is the same; the animal in it is not a lookalike of the customer's pet. Found by the admin consistency
 * test ("Original upload of this design + pet cropped close"), which the owner chose on 3 Dec 2026.
 * Every step falls back to the chosen design, so this can never stop a preview.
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

/** The original when the design has one with a picture; otherwise the design itself. Pure. */
export function pickReference(p: { designId: string; variationOf?: string | null; originalPublicId?: string | null }): ReferenceChoice {
  if (p.variationOf && p.originalPublicId) return { id: p.variationOf, original: true, publicId: p.originalPublicId };
  return { id: p.designId, original: false, publicId: null };
}

/**
 * variation_of of the design and the picture of that original, in two small reads of their own (no join, so a missing
 * column only makes the query error). Never throws; nulls on any problem.
 */
export async function readOriginalReference(supabase: SupabaseClient, designId: string): Promise<{ variationOf: string | null; originalPublicId: string | null }> {
  try {
    const { data: v } = await supabase.from('image_catalog').select('variation_of').eq('id', designId).maybeSingle();
    const variationOf = ((v as any)?.variation_of as string | undefined) ?? null;
    if (!variationOf) return { variationOf: null, originalPublicId: null };
    const { data: orig } = await supabase.from('image_catalog').select('cloudinary_public_id').eq('id', variationOf).maybeSingle();
    return { variationOf, originalPublicId: ((orig as any)?.cloudinary_public_id as string | undefined) ?? null };
  } catch {
    return { variationOf: null, originalPublicId: null };
  }
}

/** The original's clean picture: no watermark, up to 1024 px, JPEG (as the consistency test builds it) */
export function originalReferenceUrl(publicId: string): string {
  return cloudinary.url(publicId, { width: 1024, crop: 'limit', format: 'jpg', quality: 90, secure: true });
}
