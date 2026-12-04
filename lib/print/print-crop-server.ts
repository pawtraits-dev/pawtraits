/**
 * Saved print crop positions (server only). Read only through here, never added to an existing select:
 * until db/migrations/2026-12-03-print-crop-position.sql is run the columns do not exist, and a missing
 * column would fail the whole query. These helpers never throw, so order creation (the Stripe webhook)
 * cannot fail because of this feature; a missing column simply means every print is centred.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CropPosition } from './print-geometry';
import { readCropPosition } from './print-crop';

export const PRINT_CROP_MIGRATION = 'Run db/migrations/2026-12-03-print-crop-position.sql first';

/** The column is not there yet: code '42703' or 'PGRST204', or the message mentions print_crop_ */
export function isMissingCropColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '23514') return false; // a range check failing is not a missing column
  return error.code === '42703' || error.code === 'PGRST204' || /print_crop_/.test(error.message ?? '');
}

/** Saved positions for catalogue designs, by id (only designs with a non-centre position are in the map). */
export async function loadPrintCrops(supabase: SupabaseClient, ids: Array<string | null | undefined>): Promise<Map<string, CropPosition>> {
  const out = new Map<string, CropPosition>();
  const distinct = Array.from(new Set(ids.filter((i): i is string => typeof i === 'string' && i !== '')));
  if (!distinct.length) return out;
  try {
    for (let i = 0; i < distinct.length; i += 200) {
      const part = distinct.slice(i, i + 200);
      const { data, error } = await supabase.from('image_catalog').select('id, print_crop_x, print_crop_y').in('id', part);
      if (error) {
        // Before the migration is run the column is missing on every read: no need to log that each time
        if (!isMissingCropColumn(error)) console.warn(`print crop positions not read (${error.code ?? 'error'})`);
        return new Map();
      }
      for (const row of (data ?? []) as any[]) {
        const pos = readCropPosition(row);
        if (pos) out.set(row.id, pos);
      }
    }
    return out;
  } catch {
    console.warn('print crop positions not read (exception)');
    return new Map();
  }
}

export async function loadPrintCrop(supabase: SupabaseClient, id: string | null | undefined): Promise<CropPosition | null> {
  if (!id) return null;
  return (await loadPrintCrops(supabase, [id])).get(id) ?? null;
}
