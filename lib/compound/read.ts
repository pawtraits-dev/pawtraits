/** Compound designs: tolerant readers for stored JSON. Pure and client-safe; bad input gives null, never an error. */
import { COMPOUND_TAG, MAX_SLOTS, type ChoiceList, type CompoundStored, type DesignCompound } from './types';

const UUID = /^[0-9a-f-]{36}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function readDesignCompound(v: unknown): DesignCompound | null {
  if (!isObj(v) || v.schema !== 1) return null;
  if (typeof v.templateId !== 'string' || !UUID.test(v.templateId)) return null;
  const src = v.slotSources;
  if (!Array.isArray(src) || src.length === 0 || src.length > MAX_SLOTS) return null;
  if (!src.every(s => typeof s === 'string' && UUID.test(s))) return null;
  const example: Record<string, string> = {};
  if (isObj(v.example)) for (const k of Object.keys(v.example)) if (typeof v.example[k] === 'string') example[k] = v.example[k] as string;
  const out: DesignCompound = { schema: 1, templateId: v.templateId, slotSources: src as string[], example };
  if (isObj(v.overrides)) out.overrides = v.overrides as DesignCompound['overrides'];
  const b = v.baked;
  if (isObj(b) && typeof b.versionId === 'string' && isObj(b.spec) && b.spec.schema === 1 && isObj(b.renders) && b.at != null) {
    out.baked = { versionId: b.versionId, spec: b.spec as unknown as NonNullable<DesignCompound['baked']>['spec'], renders: b.renders as Record<string, string>, at: String(b.at) };
  }
  return out;
}

export function readCompoundStored(v: unknown): CompoundStored | null {
  if (!isObj(v) || !isObj(v.spec) || v.spec.schema !== 1 || !isObj(v.renders)) return null;
  const out: CompoundStored = {
    spec: v.spec as unknown as CompoundStored['spec'],
    renders: v.renders as CompoundStored['renders'],
    slotPaintings: Array.isArray(v.slotPaintings) ? (v.slotPaintings as CompoundStored['slotPaintings']) : [],
    changes: typeof v.changes === 'number' && Number.isFinite(v.changes) ? v.changes : 0,
  };
  if (isObj(v.slotMasters)) out.slotMasters = v.slotMasters as CompoundStored['slotMasters'];
  return out;
}

/** From a compound_choice_lists row. */
export function readChoiceList(row: any): ChoiceList | null {
  if (!row || typeof row !== 'object' || typeof row.key !== 'string') return null;
  const seen = new Set<string>();
  const options: string[] = [];
  if (Array.isArray(row.options)) {
    for (const o of row.options) {
      if (typeof o !== 'string') continue;
      const t = o.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      options.push(t);
    }
  }
  const ml = row.max_length;
  return { key: row.key, label: typeof row.label === 'string' ? row.label : row.key, options, maxLength: typeof ml === 'number' && Number.isFinite(ml) ? ml : 20 };
}

export function isCompoundTagged(row: { tags?: string[] | null } | null | undefined): boolean {
  return !!row && Array.isArray(row.tags) && row.tags.includes(COMPOUND_TAG);
}
