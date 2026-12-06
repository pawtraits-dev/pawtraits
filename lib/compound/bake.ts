/**
 * Compound designs, admin side (server only): resolving a spec for the admin pages, previews, the option check and
 * baking a catalogue design (renders the template's shapes and creates or updates the image_catalog row).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { catalogVariants, registerCloudinaryImage } from '@/lib/catalog/register-image';
import { cleanDescriptionTitle } from '@/lib/catalogue/title-hygiene';
import { subjectsForSlots, withCompoundTag } from './admin-rules';
import { petBreedIds } from './pets';
import { validateDefinition, validateOverrides } from './definition';
import { editorGeometry, shapeCanvas, type EditorGeometry } from './layout';
import { encodeCanvas, loadSpecImages, nodeMeasurer, renderToCanvas } from './render-server';
import { readDesignCompound } from './read';
import { buildRenderSpec, fitProblems } from './spec';
import { COMPOUND_MIGRATION, isCompoundMissing, loadChoiceLists, loadSlotSourcePictures, loadTemplate, loadTemplateVersion } from './server';
import { CATALOGUE_LONG_PX, renderAndUpload } from './store';
import { validateValues } from './values';
import { COMPOUND_TAG, shapeIdSuffix, specMasterShape, specOrientation, type ChoiceList, type DesignCompound, type Problem, type RenderSpec, type Shape, type TemplateDefinition } from './types';

export { COMPOUND_MIGRATION };
const UUID = /^[0-9a-f-]{36}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export type ResolveResult =
  | { ok: true; spec: RenderSpec; definition: TemplateDefinition; lists: ChoiceList[]; template: { id: string; key: string; name: string }; versionId: string }
  | { ok: false; errors: string[] }
  | 'missing';

export async function resolveForAdmin(
  db: SupabaseClient,
  input: { templateId: string; definition?: unknown; slotSources: string[]; overrides?: unknown; values: Record<string, unknown> },
): Promise<ResolveResult> {
  const lists = await loadChoiceLists(db);
  if (lists === 'missing') return 'missing';
  const template = await loadTemplate(db, input.templateId);
  if (template === 'missing') return 'missing';
  if (!template) return { ok: false, errors: ['That template was not found.'] };

  let rawDef: unknown = input.definition;
  let versionId = template.currentVersionId ?? 'unsaved';
  if (rawDef === undefined || rawDef === null) {
    if (!template.currentVersionId) return { ok: false, errors: ['This template has no layout yet.'] };
    const v = await loadTemplateVersion(db, template.currentVersionId);
    if (v === 'missing') return 'missing';
    if (!v) return { ok: false, errors: ['This template’s current version was not found.'] };
    rawDef = v.definition;
  } else versionId = 'unsaved';

  const checked = validateDefinition(rawDef, lists.map(l => l.key));
  if (!checked.ok) return { ok: false, errors: checked.errors };
  const definition = checked.definition;

  const overrideErrors = validateOverrides(definition, input.overrides);
  if (overrideErrors.length > 0) return { ok: false, errors: overrideErrors };

  const vals = validateValues(definition, lists, isObj(input.values) ? input.values : {});
  if (!vals.ok) return { ok: false, errors: Object.values(vals.errors) };

  if (!Array.isArray(input.slotSources) || !input.slotSources.every(s => typeof s === 'string' && UUID.test(s))) {
    return { ok: false, errors: ['Choose a slot picture for each pet.'] };
  }
  let slots;
  try { slots = await loadSlotSourcePictures(db, definition.slots, input.slotSources); }
  catch (e: any) { return { ok: false, errors: [e?.message || 'Could not load the slot pictures.'] }; }

  const spec = buildRenderSpec({
    template: { id: template.id, key: template.key }, versionId, definition, designId: 'preview',
    overrides: input.overrides as DesignCompound['overrides'], values: vals.values, slots,
  });
  return { ok: true, spec, definition, lists, template: { id: template.id, key: template.key, name: template.name }, versionId };
}

/** One picture for the admin page: a JPEG data URL, any layout problems, and `geometry` (where every layer and item was
 *  drawn, and the frame its fractions are measured against) so the editor can outline them. */
export async function previewImage(spec: RenderSpec, shape: Shape, longPx: number): Promise<{ image: string; problems: Problem[]; geometry: EditorGeometry }> {
  if (!spec.layouts[shape]) throw new Error(`This template has no ${shape} layout.`);
  const long = Math.round(Math.min(1400, Math.max(400, Number.isFinite(longPx) ? longPx : 900)));
  const { width, height } = shapeCanvas(shape, long);
  const images = await loadSpecImages(spec, shape);
  const { canvas, layout } = renderToCanvas(spec, { shape, width, height }, images);
  return { image: `data:image/jpeg;base64,${encodeCanvas(canvas, 'preview').toString('base64')}`, problems: layout.problems, geometry: editorGeometry(layout) };
}

/** Every option of every choice variable, one at a time, through the fit check; returns only those that fail. */
export function checkEveryOption(spec: RenderSpec, def: TemplateDefinition, lists: ChoiceList[]): Array<{ variable: string; option: string; problems: Problem[] }> {
  const out: Array<{ variable: string; option: string; problems: Problem[] }> = [];
  for (const v of def.variables) {
    if (v.kind !== 'choice') continue;
    const list = lists.find(l => l.key === v.list);
    if (!list) continue;
    for (const option of list.options) {
      const problems = fitProblems({ ...spec, values: { ...spec.values, [v.key]: option } }, nodeMeasurer);
      if (problems.length > 0) out.push({ variable: v.key, option, problems });
    }
  }
  return out;
}

export type BakeResult =
  | { ok: true; id: string; publicId: string }
  | { ok: false; errors?: string[]; problems?: Problem[]; notFound?: boolean }
  | 'missing';

export async function bakeDesign(
  db: SupabaseClient,
  input: { id?: string; title: string; templateId: string; slotSources: string[]; overrides?: unknown; example: Record<string, unknown> },
  by: string,
): Promise<BakeResult> {
  void by;
  const title = typeof input.title === 'string' ? input.title.trim().replace(/\s+/g, ' ') : '';
  if (title.length < 1 || title.length > 80) return { ok: false, errors: ['The title must be 1 to 80 characters.'] };

  // An existing design must exist and be a compound design
  let existing: { description: string | null; tags: string[] | null } | null = null;
  let existingCompound: DesignCompound | null = null;
  if (input.id) {
    const { data, error } = await db.from('image_catalog').select('id, description, tags, compound').eq('id', input.id).maybeSingle();
    if (error) {
      if (isCompoundMissing(error)) return 'missing';
      throw new Error(`design: ${error.message}`);
    }
    if (!data || !(data as any).compound) return { ok: false, notFound: true, errors: ['That design was not found.'] };
    existing = { description: (data as any).description ?? null, tags: (data as any).tags ?? null };
    existingCompound = readDesignCompound((data as any).compound);
  }

  const resolved = await resolveForAdmin(db, { templateId: input.templateId, slotSources: input.slotSources, overrides: input.overrides, values: input.example });
  if (resolved === 'missing') return 'missing';
  if (!resolved.ok) return resolved;
  const { spec, template, versionId } = resolved;
  if (versionId === 'unsaved') return { ok: false, errors: ['Save the template first.'] };

  // An existing design keeps its catalogue format, so it cannot move to a template of the other orientation
  const bakedSpec = existingCompound?.baked?.spec;
  if (bakedSpec && isObj(bakedSpec.layouts) && specOrientation(bakedSpec) !== specOrientation(spec)) {
    return { ok: false, errors: ['This design was made in the other orientation. Make a new design for this template.'] };
  }

  const problems = fitProblems(spec, nodeMeasurer);
  if (problems.length > 0) return { ok: false, problems };

  // Slot sources: breed, theme and style come from the first; every slot's breed becomes a subject
  const { data: srcRows, error: srcErr } = await db.from('image_catalog').select('id, breed_id, theme_id, style_id, subjects, generation_parameters').in('id', input.slotSources);
  if (srcErr) throw new Error(`slot sources: ${srcErr.message}`);
  const srcOf = new Map<string, any>((srcRows ?? []).map((r: any) => [r.id as string, r]));
  const first = srcOf.get(input.slotSources[0]);
  const subjects = subjectsForSlots(petBreedIds(resolved.definition.slots, input.slotSources.map(id => srcOf.get(id))));

  // Format for a new design: the active Portrait 2:3 (or Landscape 3:2) with the lowest sort order
  let formatId: string | null = null;
  if (!input.id) {
    const { data: fmt, error: fe } = await db.from('formats').select('id').eq('aspect_ratio', specMasterShape(spec)).eq('is_active', true).order('sort_order', { ascending: true }).limit(1);
    if (fe) throw new Error(`formats: ${fe.message}`);
    formatId = (fmt as any[] | null)?.[0]?.id ?? null;
    if (!formatId) return { ok: false, errors: [specMasterShape(spec) === '3:2' ? 'There is no active Landscape 3:2 format.' : 'There is no active Portrait 2:3 format.'] };
  }

  // Render and upload each shape under a new public id (so caches never show the old picture)
  const stamp = Date.now().toString(36);
  const renders: Partial<Record<Shape, string>> = {};
  const uploaded: Partial<Record<Shape, { publicId: string; secureUrl: string }>> = {};
  for (const shape of (Object.keys(spec.layouts) as Shape[])) {
    const { width, height } = shapeCanvas(shape, CATALOGUE_LONG_PX);
    const r = await renderAndUpload(spec, { shape, width, height }, { folder: 'pawtraits/compound-designs', publicId: `${template.key}-${stamp}-${shapeIdSuffix(shape)}` });
    uploaded[shape] = { publicId: r.publicId, secureUrl: r.secureUrl };
    renders[shape] = r.publicId;
  }
  const master = uploaded[specMasterShape(spec)]!;
  const at = new Date().toISOString();
  const compoundFor = (designId: string): DesignCompound => ({
    schema: 1, templateId: template.id, slotSources: input.slotSources,
    ...(input.overrides && isObj(input.overrides) ? { overrides: input.overrides as DesignCompound['overrides'] } : {}),
    example: spec.values,
    baked: { versionId, spec: { ...spec, designId }, renders, at },
  });

  if (!input.id) {
    const row = await registerCloudinaryImage(db, {
      cloudinary_public_id: master.publicId, cloudinary_secure_url: master.secureUrl,
      original_filename: `${master.publicId}.jpg`, file_size: 0, mime_type: 'image/jpeg',
      prompt_text: `Compound design: ${template.name}`, description: title, tags: [COMPOUND_TAG],
      breed_id: first?.breed_id ?? null, theme_id: first?.theme_id ?? null, style_id: first?.style_id ?? null,
      format_id: formatId, is_public: false,
    });
    const upd: Record<string, unknown> = { compound: compoundFor(row.id) };
    if (subjects.length > 0) upd.subjects = subjects;
    const { error } = await db.from('image_catalog').update(upd).eq('id', row.id);
    if (error) {
      if (isCompoundMissing(error)) return 'missing';
      throw new Error(`save compound design: ${error.message}`);
    }
    return { ok: true, id: row.id, publicId: master.publicId };
  }

  const variants = catalogVariants(master.publicId, master.secureUrl);
  const rest = (existing?.description ?? '').split(/\r?\n/).slice(1).join('\n');
  const { error } = await db.from('image_catalog').update({
    cloudinary_public_id: master.publicId,
    public_url: variants.mid_size?.url || master.secureUrl,
    image_variants: variants,
    description: cleanDescriptionTitle(rest ? `${title}\n${rest}` : title),
    tags: withCompoundTag(existing?.tags),
    compound: compoundFor(input.id),
    subjects,
    updated_at: at,
  }).eq('id', input.id);
  if (error) {
    if (isCompoundMissing(error)) return 'missing';
    throw new Error(`update compound design: ${error.message}`);
  }
  return { ok: true, id: input.id, publicId: master.publicId };
}
