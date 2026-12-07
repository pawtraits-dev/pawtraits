/**
 * Compound designs, what the design page needs to know (server only). Brief 05b.
 * Never throws and never logs anything personal.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { cloudinaryService } from '@/lib/cloudinary';
import { loadCompoundForGeneration } from './customer';
import { photoLabels, totalPets } from './pets';
import { customerVariables, type CustomerVariable } from './values';
import type { Shape } from './types';

export type CompoundPageInfo =
  | null
  | { available: false }
  | { available: true; slotCount: number; slotLabels: string[]; variables: CustomerVariable[]; thumbs: Partial<Record<Shape, string>> };

export async function compoundPageInfo(db: SupabaseClient, catalogImageId: string): Promise<CompoundPageInfo> {
  try {
    const c = await loadCompoundForGeneration(db, catalogImageId);
    if (c.status === 'not-compound') return null;
    if (c.status === 'unavailable') return { available: false };
    const thumbs: Partial<Record<Shape, string>> = {};
    const renders = c.design.baked?.renders ?? {};
    for (const shape of Object.keys(renders) as Shape[]) {
      const id = renders[shape];
      if (typeof id === 'string' && id) thumbs[shape] = cloudinaryService.getPublicVariantUrl(id, 'catalog_watermarked', { width: 240, format: 'jpg' });
    }
    return {
      available: true,
      // One per photo (a slot that holds several pets counts each pet)
      slotCount: totalPets(c.definition),
      slotLabels: photoLabels(c.definition),
      variables: customerVariables(c.definition, c.lists),
      thumbs,
    };
  } catch (e) {
    console.warn('compound page info failed', catalogImageId, e instanceof Error ? e.message : 'error');
    return null;
  }
}
