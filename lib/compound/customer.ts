/**
 * Compound designs, the customer side (server only): can this design be made now, what a finished picture offers
 * (words they can change), and changing the words without a new painting. Brief 05a.
 * Never calls AI. Ordered pictures never change (order lines keep what was bought).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { cloudinaryService } from '@/lib/cloudinary';
import { joinPetNames } from '@/lib/text/pet-names';
import { validateDefinition } from './definition';
import { shapeCanvas, type TextMeasurer } from './layout';
import { isCompoundTagged, readCompoundStored } from './read';
import { nodeMeasurer } from './render-server';
import { compoundEnabled, loadChoiceLists, loadDesignCompound, loadTemplate, loadTemplateVersion } from './server';
import { customerFitMessage, fitProblems } from './spec';
import { renderAndUpload, STORED_LONG_PX } from './store';
import { specMasterShape, type ChoiceList, type DesignCompound, type RenderSpec, type Shape, type TemplateDefinition } from './types';
import { customerVariables, validateValues } from './values';

export const MAX_WORD_CHANGES = 30;
export const COMPOUND_RENDER_FOLDER = 'customer-custom-images/compound';
const UNAVAILABLE = 'This design isn’t available just now.';

export type CompoundReady = {
  status: 'ok'; design: DesignCompound; template: { id: string; key: string; name: string };
  versionId: string; definition: TemplateDefinition; lists: ChoiceList[];
};
export type CompoundForGeneration = { status: 'not-compound' } | { status: 'unavailable' } | CompoundReady;

/** Reads ONLY the tags of that design. Never throws (false on any error). */
export async function isCompoundDesignId(db: SupabaseClient, id: string): Promise<boolean> {
  try {
    const { data, error } = await db.from('image_catalog').select('tags').eq('id', id).maybeSingle();
    if (error) return false;
    return isCompoundTagged(data as any);
  } catch {
    return false;
  }
}

/** Is this design a compound one, and if so can it be made right now? Never throws. */
export async function loadCompoundForGeneration(db: SupabaseClient, catalogImageId: string, deps: { enabled?: () => Promise<boolean> } = {}): Promise<CompoundForGeneration> {
  let design: DesignCompound | null | 'missing';
  try {
    design = await loadDesignCompound(db, catalogImageId);
  } catch {
    // A read problem must not turn a compound design into an ordinary one: decide by its tag
    return (await isCompoundDesignId(db, catalogImageId)) ? { status: 'unavailable' } : { status: 'not-compound' };
  }
  if (design === 'missing') return { status: 'not-compound' };
  // No readable compound value: an ordinary design, unless it is tagged as compound (then never paint it as a plain picture)
  if (design === null) return (await isCompoundDesignId(db, catalogImageId)) ? { status: 'unavailable' } : { status: 'not-compound' };
  try {
    if (!(await (deps.enabled ?? compoundEnabled)())) return { status: 'unavailable' };
    const template = await loadTemplate(db, design.templateId);
    if (template === 'missing' || !template || template.status !== 'live' || !template.currentVersionId) return { status: 'unavailable' };
    const version = await loadTemplateVersion(db, template.currentVersionId);
    if (version === 'missing' || !version) return { status: 'unavailable' };
    const lists = await loadChoiceLists(db);
    if (lists === 'missing') return { status: 'unavailable' };
    const checked = validateDefinition(version.definition, lists.map(l => l.key));
    if (!checked.ok) return { status: 'unavailable' };
    return { status: 'ok', design, template: { id: template.id, key: template.key, name: template.name }, versionId: version.id, definition: checked.definition, lists };
  } catch (e) {
    console.warn('compound design check failed', catalogImageId, e instanceof Error ? e.message : 'error');
    return { status: 'unavailable' };
  }
}

/** The customer's name values in slot order (for pet_name, "Daisy & Biscuit") */
export function nameValuesInSlotOrder(def: TemplateDefinition, lists: ChoiceList[], values: Record<string, string>): string[] {
  return customerVariables(def, lists)
    .filter(v => v.kind === 'name')
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map(v => values[v.key])
    .filter((v): v is string => typeof v === 'string');
}

export interface CompoundViewData { values: Record<string, string>; canChange: boolean; thumbs: Partial<Record<Shape, string>> }

/** What the customer page needs of a finished compound picture; null when it is not one. */
export function compoundView(gm: any, ordered: boolean): CompoundViewData | null {
  const stored = readCompoundStored(gm?.compound);
  if (!stored) return null;
  const { date: _date, ...values } = stored.spec.values;   // system values are not customer-editable
  const thumbs: Partial<Record<Shape, string>> = {};
  for (const shape of Object.keys(stored.renders) as Shape[]) {
    const id = stored.renders[shape];
    if (typeof id === 'string' && id) thumbs[shape] = cloudinaryService.getPublicVariantUrl(id, 'catalog_watermarked', { width: 240, format: 'jpg' });
  }
  return { values, canChange: !ordered && (stored.changes ?? 0) < MAX_WORD_CHANGES, thumbs };
}

export type ChangeResult =
  | { ok: true; payload: { ok: true; generated_image_url: string; pet_name: string; compound: CompoundViewData | null } }
  | { ok: false; status: number; error: string };

export interface ChangeDeps {
  render: typeof renderAndUpload;
  measurer: TextMeasurer;
  enabled: () => Promise<boolean>;
  loadVersion: typeof loadTemplateVersion;
  loadLists: typeof loadChoiceLists;
}
const REAL_DEPS: ChangeDeps = { render: renderAndUpload, measurer: nodeMeasurer, enabled: compoundEnabled, loadVersion: loadTemplateVersion, loadLists: loadChoiceLists };

const previewUrl = (publicId: string) => cloudinaryService.getPublicVariantUrl(publicId, 'catalog_watermarked', { format: process.env.CUSTOMER_PREVIEW_FORMAT || 'webp' });

/** Change the words on a finished compound picture: no AI, a new render. Owner check is the caller's job. */
export async function changeCompoundValues(db: SupabaseClient, imageId: string, raw: unknown, deps: Partial<ChangeDeps> = {}): Promise<ChangeResult> {
  const d: ChangeDeps = { ...REAL_DEPS, ...deps };
  const { data: row, error } = await db.from('customer_custom_images')
    .select('id, status, catalog_image_id, generated_cloudinary_id, generation_metadata, metadata, pet_name').eq('id', imageId).maybeSingle();
  if (error || !row) return { ok: false, status: 404, error: 'Picture not found' };
  const r = row as any;
  const gm: any = r.generation_metadata ?? {};
  const stored = readCompoundStored(gm.compound);
  if (!stored) return { ok: false, status: 409, error: 'This picture can’t be changed.' };
  if (r.status !== 'complete') return { ok: false, status: 409, error: 'Your picture is not ready yet.' };
  if (!(await d.enabled())) return { ok: false, status: 503, error: UNAVAILABLE };

  const { data: ordered, error: oErr } = await db.from('order_items').select('id').eq('image_id', imageId).limit(1);
  if (oErr) return { ok: false, status: 500, error: 'Could not check your orders just now. Please try again.' };
  if ((ordered ?? []).length > 0) {
    return { ok: false, status: 409, error: 'This picture has already been ordered, so its words can no longer be changed. Make a new picture to try other words.' };
  }
  const changes = stored.changes ?? 0;
  if (changes >= MAX_WORD_CHANGES) return { ok: false, status: 429, error: 'You’ve changed the words lots of times. Make a new picture to keep going.' };

  // The version it was made with, and the lists as they are now
  const version = await d.loadVersion(db, stored.spec.templateVersionId);
  if (version === 'missing' || !version) return { ok: false, status: 503, error: UNAVAILABLE };
  const lists = await d.loadLists(db);
  if (lists === 'missing') return { ok: false, status: 503, error: UNAVAILABLE };
  const checked = validateDefinition(version.definition, lists.map(l => l.key));
  if (!checked.ok) return { ok: false, status: 503, error: UNAVAILABLE };
  const def = checked.definition;
  const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const v = validateValues(def, lists, body);
  if (!v.ok) {
    const first = Object.values(v.errors)[0] ?? UNAVAILABLE;
    return { ok: false, status: 400, error: first };
  }

  // The date (a system value) keeps what it was when the picture was made
  const values: Record<string, string> = { ...v.values };
  for (const variable of def.variables) if (variable.kind === 'date' && stored.spec.values[variable.key] !== undefined) values[variable.key] = stored.spec.values[variable.key];

  const current = (): ChangeResult => ({
    ok: true,
    payload: { ok: true, generated_image_url: previewUrl(r.generated_cloudinary_id ?? ''), pet_name: r.pet_name ?? '', compound: compoundView(gm, false) },
  });
  const same = Object.keys(values).length === Object.keys(stored.spec.values).length && Object.keys(values).every(k => stored.spec.values[k] === values[k]);
  if (same) return current();

  const spec: RenderSpec = { ...stored.spec, values };
  const fit = customerFitMessage(fitProblems(spec, d.measurer), spec);
  if (fit) return { ok: false, status: 400, error: fit };

  const renders: Partial<Record<Shape, string>> = {};
  let masterUrl = '';
  const m = specMasterShape(spec);
  for (const shape of Object.keys(spec.layouts) as Shape[]) {
    const out = await d.render(spec, { shape, ...shapeCanvas(shape, STORED_LONG_PX) }, { folder: COMPOUND_RENDER_FOLDER, tags: ['compound-render'] });
    renders[shape] = out.publicId;
    if (shape === m) masterUrl = out.secureUrl;
  }
  const masterId = renders[m];
  if (!masterId) return { ok: false, status: 503, error: UNAVAILABLE };

  const petName = joinPetNames(nameValuesInSlotOrder(def, lists, values));
  const customerValues = { ...values };
  for (const variable of def.variables) if (variable.kind === 'date') delete customerValues[variable.key];
  const generatedUrl = previewUrl(masterId);
  const newGm = { ...gm, full_size_url: masterUrl, compound: { ...stored, spec, renders, changes: changes + 1 } };
  const { error: uErr } = await db.from('customer_custom_images').update({
    generated_cloudinary_id: masterId,
    generated_image_url: generatedUrl,
    pet_name: petName,
    metadata: { ...(r.metadata ?? {}), compound: { values: customerValues } },
    generation_metadata: newGm,
  }).eq('id', imageId);
  if (uErr) return { ok: false, status: 500, error: 'Could not save the change' };
  // Signed-in baskets show the new words too (guest baskets live in the browser). A failure here never fails the change.
  try {
    const { error: cErr } = await db.from('cart_items').update({ image_url: generatedUrl }).eq('image_id', imageId);
    if (cErr) console.warn('basket picture update failed', imageId, cErr.message);
  } catch (e) {
    console.warn('basket picture update failed', imageId, e instanceof Error ? e.message : 'error');
  }
  return { ok: true, payload: { ok: true, generated_image_url: generatedUrl, pet_name: petName, compound: compoundView(newGm, false) } };
}
