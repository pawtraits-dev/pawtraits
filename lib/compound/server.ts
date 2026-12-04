/**
 * Compound designs, database side (server only). Tables: compound_templates, compound_template_versions,
 * compound_choice_lists, image_catalog.compound (db/migrations/2026-12-04-compound-designs.sql).
 * Every loader answers 'missing' until that migration has been run.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSetting } from '@/lib/app-settings';
import { cleanPictureId } from '@/lib/captions/server';
import { cloudinaryService } from '@/lib/cloudinary';
import { readChoiceList, readDesignCompound } from './read';
import type { ChoiceList, DesignCompound, SlotDef, SlotPicture } from './types';

export const COMPOUND_MIGRATION = 'db/migrations/2026-12-04-compound-designs.sql';
const MISSING = /compound_templates|compound_template_versions|compound_choice_lists|render_spec|\bcompound\b/;

/** True when an error means the migration has not been run (undefined table or column, or PostgREST's schema-cache version of it). */
export function isCompoundMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const c = error.code;
  if (c === '42P01' || c === '42703' || c === 'PGRST205' || c === 'PGRST204') return true;
  return MISSING.test(error.message ?? '');
}

export async function compoundEnabled(): Promise<boolean> {
  try { return (await getSetting('compound_designs_enabled')) === true; } catch { return false; }
}

export async function loadChoiceLists(db: SupabaseClient): Promise<ChoiceList[] | 'missing'> {
  const { data, error } = await db.from('compound_choice_lists').select('key, label, options, max_length').order('key');
  if (error) {
    if (isCompoundMissing(error)) return 'missing';
    throw new Error(`compound choice lists: ${error.message}`);
  }
  const out: ChoiceList[] = [];
  for (const row of data ?? []) { const l = readChoiceList(row); if (l) out.push(l); }
  return out;
}

export async function loadTemplate(db: SupabaseClient, id: string): Promise<{ id: string; key: string; name: string; status: string; currentVersionId: string | null } | null | 'missing'> {
  const { data, error } = await db.from('compound_templates').select('id, key, name, status, current_version_id').eq('id', id).maybeSingle();
  if (error) {
    if (isCompoundMissing(error)) return 'missing';
    throw new Error(`compound template: ${error.message}`);
  }
  if (!data) return null;
  const r = data as any;
  return { id: r.id, key: r.key, name: r.name, status: r.status, currentVersionId: r.current_version_id ?? null };
}

export async function loadTemplateVersion(db: SupabaseClient, versionId: string): Promise<{ id: string; templateId: string; version: number; definition: unknown; notes: string | null; createdAt: string } | null | 'missing'> {
  const { data, error } = await db.from('compound_template_versions').select('id, template_id, version, definition, notes, created_at').eq('id', versionId).maybeSingle();
  if (error) {
    if (isCompoundMissing(error)) return 'missing';
    throw new Error(`compound template version: ${error.message}`);
  }
  if (!data) return null;
  const r = data as any;
  return { id: r.id, templateId: r.template_id, version: r.version, definition: r.definition, notes: r.notes ?? null, createdAt: r.created_at };
}

/** A separate query on purpose: never add the compound column to a query an existing feature depends on. */
export async function loadDesignCompound(db: SupabaseClient, imageCatalogId: string): Promise<DesignCompound | null | 'missing'> {
  const { data, error } = await db.from('image_catalog').select('compound').eq('id', imageCatalogId).maybeSingle();
  if (error) {
    if (isCompoundMissing(error)) return 'missing';
    throw new Error(`design compound: ${error.message}`);
  }
  return readDesignCompound((data as any)?.compound);
}

/** The clean pictures (no words, plate or frame) of a design's slot sources, one per template slot, in order. */
export async function loadSlotSourcePictures(db: SupabaseClient, slots: SlotDef[], slotSources: string[]): Promise<SlotPicture[]> {
  if (slotSources.length !== slots.length) throw new Error(`Choose one slot picture for each pet (${slots.length}).`);
  const out: SlotPicture[] = [];
  for (let i = 0; i < slots.length; i++) {
    const n = i + 1;
    const { data, error } = await db.from('image_catalog').select('id, cloudinary_public_id').eq('id', slotSources[i]).maybeSingle();
    if (error) throw new Error(`slot picture ${n}: ${error.message}`);
    if (!data) throw new Error(`Slot picture ${n} was not found.`);
    const current = (data as any).cloudinary_public_id as string | null;
    const cleanId = (await cleanPictureId(db, slotSources[i], current)) ?? current;
    if (!cleanId) throw new Error(`Slot picture ${n} was not found.`);
    const dims = await cloudinaryService.getSourceDimensions(cleanId);
    if (!dims) throw new Error(`Could not read slot picture ${n}.`);
    out.push({ slot: slots[i].id, publicId: cleanId, width: dims.width, height: dims.height });
  }
  return out;
}
