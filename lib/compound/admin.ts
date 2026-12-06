/**
 * Compound designs, admin side (server only): overview, starter templates, template saving, choice lists, design reading.
 * Every function takes the service client. A missing table or column (migration not run) answers 'missing'.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { cloudinaryService } from '@/lib/cloudinary';
import { fetchAll } from '@/lib/marketing/audiences';
import { designTitle, templateChangeProblems, validateChoiceListInput } from './admin-rules';
import { NO_BACKGROUND_WARNING, validateDefinition } from './definition';
import { readChoiceList, readDesignCompound } from './read';
import { COMPOUND_MIGRATION, compoundEnabled, isCompoundMissing, loadChoiceLists } from './server';
import { STARTER_TEMPLATES } from './starters';
import type { ChoiceList, DesignCompound, TemplateDefinition } from './types';

export { COMPOUND_MIGRATION };

export type TemplateStatus = 'draft' | 'live' | 'retired';
const STATUSES: TemplateStatus[] = ['draft', 'live', 'retired'];

class MissingError extends Error {}
/** Throws for a real error; throws MissingError when the migration has not been run. */
function check(error: { code?: string; message?: string } | null | undefined, what: string): void {
  if (!error) return;
  if (isCompoundMissing(error)) throw new MissingError();
  throw new Error(`${what}: ${error.message}`);
}
async function guard<T>(fn: () => Promise<T>): Promise<T | 'missing'> {
  try { return await fn(); } catch (e) { if (e instanceof MissingError) return 'missing'; throw e; }
}

export interface OverviewTemplate { id: string; key: string; name: string; status: TemplateStatus; version: number | null; designs: number }
export interface OverviewDesign { id: string; title: string; templateId: string; templateName: string; isPublic: boolean; thumbUrl: string }
export interface Overview { enabled: boolean; templates: OverviewTemplate[]; choiceLists: ChoiceList[]; designs: OverviewDesign[] }

function thumbOf(publicId: string | null | undefined): string {
  if (!publicId) return '';
  try { return cloudinaryService.getPublicVariantUrl(publicId, 'thumbnail'); } catch { return ''; }
}

export async function adminOverview(db: SupabaseClient): Promise<Overview | 'missing'> {
  return guard(async () => {
    const { data: tpls, error } = await db.from('compound_templates').select('id, key, name, status, current_version_id').order('created_at');
    check(error, 'compound templates');
    const versionIds = (tpls ?? []).map((t: any) => t.current_version_id).filter(Boolean) as string[];
    const versionOf = new Map<string, number>();
    if (versionIds.length > 0) {
      const { data: vs, error: ve } = await db.from('compound_template_versions').select('id, version').in('id', versionIds);
      check(ve, 'compound template versions');
      for (const v of (vs ?? []) as any[]) versionOf.set(v.id, v.version);
    }
    const lists = await loadChoiceLists(db);
    if (lists === 'missing') throw new MissingError();

    let rows: any[];
    try {
      rows = (await fetchAll<any>((a, b) =>
        db.from('image_catalog').select('id, description, is_public, cloudinary_public_id, compound')
          .not('compound', 'is', null).order('created_at', { ascending: false }).order('id').range(a, b))).rows;
    } catch (e: any) {
      if (isCompoundMissing({ message: e?.message })) throw new MissingError();
      throw e;
    }
    const nameOf = new Map<string, string>((tpls ?? []).map((t: any) => [t.id as string, t.name as string]));
    const designs: OverviewDesign[] = [];
    const count = new Map<string, number>();
    for (const r of rows) {
      const c = readDesignCompound(r.compound);
      if (!c) continue;
      count.set(c.templateId, (count.get(c.templateId) ?? 0) + 1);
      designs.push({
        id: r.id, title: designTitle(r.description) || 'Untitled', templateId: c.templateId,
        templateName: nameOf.get(c.templateId) ?? 'Unknown template', isPublic: r.is_public === true, thumbUrl: thumbOf(r.cloudinary_public_id),
      });
    }
    const templates: OverviewTemplate[] = (tpls ?? []).map((t: any) => ({
      id: t.id, key: t.key, name: t.name, status: t.status, version: t.current_version_id ? versionOf.get(t.current_version_id) ?? null : null, designs: count.get(t.id) ?? 0,
    }));
    return { enabled: await compoundEnabled(), templates, choiceLists: lists, designs };
  });
}

/** Adds each starter template that is not there yet (by key). Never touches an existing template. */
export async function addStarterTemplates(db: SupabaseClient, by: string): Promise<{ added: string[] } | 'missing'> {
  return guard(async () => {
    const { data: have, error } = await db.from('compound_templates').select('key');
    check(error, 'compound templates');
    const keys = new Set((have ?? []).map((r: any) => r.key as string));
    const added: string[] = [];
    for (const s of STARTER_TEMPLATES) {
      if (keys.has(s.key)) continue;
      const { data: t, error: te } = await db.from('compound_templates').insert({ key: s.key, name: s.name, status: 'draft' }).select('id').single();
      check(te, `add template ${s.key}`);
      const { data: v, error: ve } = await db.from('compound_template_versions')
        .insert({ template_id: (t as any).id, version: 1, definition: s.definition, notes: 'Starter template', created_by: by }).select('id').single();
      check(ve, `add template ${s.key} version`);
      const { error: ue } = await db.from('compound_templates').update({ current_version_id: (v as any).id, updated_at: new Date().toISOString() }).eq('id', (t as any).id);
      check(ue, `add template ${s.key} current version`);
      added.push(s.key);
    }
    return { added };
  });
}

export interface TemplateInfo { id: string; key: string; name: string; status: TemplateStatus; currentVersionId: string | null }
export interface TemplateDetail {
  template: TemplateInfo; definition: unknown; version: number | null;
  versions: Array<{ id: string; version: number; notes: string | null; createdAt: string; createdBy: string | null }>;
  designs: Array<{ id: string; title: string }>;
}

export async function getTemplate(db: SupabaseClient, id: string): Promise<TemplateDetail | null | 'missing'> {
  return guard(async () => {
    const { data: t, error } = await db.from('compound_templates').select('id, key, name, status, current_version_id').eq('id', id).maybeSingle();
    check(error, 'compound template');
    if (!t) return null;
    const { data: vs, error: ve } = await db.from('compound_template_versions')
      .select('id, version, definition, notes, created_at, created_by').eq('template_id', id).order('version', { ascending: false });
    check(ve, 'compound template versions');
    const versions = (vs ?? []) as any[];
    const cur = versions.find(v => v.id === (t as any).current_version_id) ?? null;
    let designRows: any[] = [];
    try {
      designRows = (await fetchAll<any>((a, b) =>
        db.from('image_catalog').select('id, description').eq('compound->>templateId', id).order('created_at', { ascending: false }).order('id').range(a, b))).rows;
    } catch (e: any) {
      if (isCompoundMissing({ message: e?.message })) throw new MissingError();
      throw e;
    }
    return {
      template: { id: (t as any).id, key: (t as any).key, name: (t as any).name, status: (t as any).status, currentVersionId: (t as any).current_version_id ?? null },
      definition: cur ? cur.definition : null,
      version: cur ? cur.version : null,
      versions: versions.map(v => ({ id: v.id, version: v.version, notes: v.notes ?? null, createdAt: v.created_at, createdBy: v.created_by ?? null })),
      designs: designRows.map(r => ({ id: r.id, title: designTitle(r.description) || 'Untitled' })),
    };
  });
}

export type SaveTemplateResult = { ok: true; version: number | null } | { ok: false; errors: string[] };

export async function saveTemplate(
  db: SupabaseClient, id: string,
  input: { name?: string; status?: TemplateStatus; definition?: unknown; notes?: string },
  by: string,
): Promise<SaveTemplateResult | null | 'missing'> {
  return guard(async () => {
    const { data: t, error } = await db.from('compound_templates').select('id, current_version_id').eq('id', id).maybeSingle();
    check(error, 'compound template');
    if (!t) return null;
    const errors: string[] = [];
    let name: string | undefined;
    if (input.name !== undefined) {
      name = String(input.name).trim();
      if (name.length < 1 || name.length > 60) errors.push('The name must be 1 to 60 characters.');
    }
    if (input.status !== undefined && !STATUSES.includes(input.status)) errors.push('The status must be draft, live or retired.');

    const lists = await loadChoiceLists(db);
    if (lists === 'missing') throw new MissingError();
    const keys = lists.map(l => l.key);

    // The definition that will be current once this is saved
    let checked: { ok: true; definition: TemplateDefinition; warnings: string[] } | { ok: false; errors: string[] } | null = null;
    if (input.definition !== undefined) {
      checked = validateDefinition(input.definition, keys);
      if (!checked.ok) errors.push(...checked.errors);
      else {
        const cvId = (t as any).current_version_id as string | null;
        if (cvId) {
          const [{ data: pv, error: pe }, { count, error: ce }] = await Promise.all([
            db.from('compound_template_versions').select('definition').eq('id', cvId).maybeSingle(),
            db.from('image_catalog').select('id', { count: 'exact', head: true }).eq('compound->>templateId', id),
          ]);
          check(pe, 'compound template version');
          check(ce, 'compound designs');
          const prev = validateDefinition((pv as any)?.definition, keys);
          if (prev.ok) errors.push(...templateChangeProblems(prev.definition, checked.definition, count ?? 0));
        }
      }
    } else if (input.status === 'live') {
      const cvId = (t as any).current_version_id as string | null;
      if (!cvId) errors.push('This template has no layout yet.');
      else {
        const { data: v, error: ve } = await db.from('compound_template_versions').select('definition').eq('id', cvId).maybeSingle();
        check(ve, 'compound template version');
        checked = validateDefinition((v as any)?.definition, keys);
        if (!checked.ok) errors.push(...checked.errors);
      }
    }
    if (input.status === 'live' && checked && checked.ok && checked.warnings.includes(NO_BACKGROUND_WARNING)) errors.push('Add the background picture first.');
    if (errors.length > 0) return { ok: false, errors } as SaveTemplateResult;

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { updated_at: now };
    if (name !== undefined) patch.name = name;
    if (input.status !== undefined) patch.status = input.status;
    let version: number | null = null;
    if (input.definition !== undefined) {
      const { data: top, error: te } = await db.from('compound_template_versions').select('version').eq('template_id', id).order('version', { ascending: false }).limit(1);
      check(te, 'compound template versions');
      version = ((top ?? [])[0] as any)?.version ? (top as any[])[0].version + 1 : 1;
      const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim().slice(0, 500) : null;
      const { data: nv, error: ie } = await db.from('compound_template_versions')
        .insert({ template_id: id, version, definition: input.definition, notes, created_by: by }).select('id').single();
      check(ie, 'save template version');
      patch.current_version_id = (nv as any).id;
    }
    const { error: ue } = await db.from('compound_templates').update(patch).eq('id', id);
    check(ue, 'save template');
    return { ok: true, version } as SaveTemplateResult;
  });
}

export async function saveChoiceList(
  db: SupabaseClient, input: { key: unknown; label: unknown; options: unknown; maxLength: unknown },
): Promise<{ ok: true; list: ChoiceList } | { ok: false; error: string } | 'missing'> {
  const v = validateChoiceListInput(input);
  if (!v.ok) return v;
  return guard(async () => {
    const l = v.list;
    const { data, error } = await db.from('compound_choice_lists')
      .upsert({ key: l.key, label: l.label, options: l.options, max_length: l.maxLength, updated_at: new Date().toISOString() }, { onConflict: 'key' })
      .select('key, label, options, max_length').single();
    check(error, 'save choice list');
    return { ok: true as const, list: readChoiceList(data) ?? l };
  });
}

export async function getDesign(db: SupabaseClient, imageCatalogId: string): Promise<{ id: string; title: string; isPublic: boolean; compound: DesignCompound; templateName: string } | null | 'missing'> {
  return guard(async () => {
    const { data, error } = await db.from('image_catalog').select('id, description, is_public, compound').eq('id', imageCatalogId).maybeSingle();
    check(error, 'compound design');
    const r = data as any;
    const compound = r ? readDesignCompound(r.compound) : null;
    if (!r || !compound) return null;
    const { data: t, error: te } = await db.from('compound_templates').select('name').eq('id', compound.templateId).maybeSingle();
    check(te, 'compound template');
    return { id: r.id, title: designTitle(r.description) || 'Untitled', isPublic: r.is_public === true, compound, templateName: (t as any)?.name ?? 'Unknown template' };
  });
}
