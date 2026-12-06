/** Compound designs: layout patches (per shape and per design). Pure and client-safe. */
import type { DesignCompound, Layout, LayoutPatch, Shape, TemplateDefinition } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const MERGE_KEYS = ['box', 'size', 'focus', 'lines', 'border', 'nudge'];

function patchObject(target: Record<string, unknown>, patch: Record<string, unknown>) {
  for (const k of Object.keys(patch)) {
    if (k === 'id' || k === 'type') continue;
    const pv = patch[k];
    if (MERGE_KEYS.includes(k) && isObj(pv) && isObj(target[k])) target[k] = { ...(target[k] as Record<string, unknown>), ...pv };
    else target[k] = JSON.parse(JSON.stringify(pv === undefined ? null : pv));
  }
}

/** A deep copy of the layout with the patch applied. Ids in the patch that match nothing are ignored. */
export function applyPatch(layout: Layout, patch?: LayoutPatch | null): Layout {
  const out: Layout = JSON.parse(JSON.stringify(layout));
  if (!patch || !isObj(patch)) return out;
  if (patch.background === null) out.background = null;
  else if (isObj(patch.background)) {
    if (out.background) out.background = { ...(out.background as object), ...patch.background } as Layout['background'];
    else if ('kind' in patch.background) out.background = JSON.parse(JSON.stringify(patch.background));
  }
  if (isObj(patch.safe)) out.safe = { ...out.safe, ...patch.safe };
  const items = isObj(patch.items) ? patch.items : null;
  if (items) {
    const visit = (o: unknown) => {
      if (!isObj(o)) return;
      const id = o.id;
      if (typeof id === 'string' && Object.prototype.hasOwnProperty.call(items, id) && isObj(items[id])) patchObject(o, items[id]);
      if (Array.isArray(o.items)) o.items.forEach(visit);
      if (Array.isArray(o.cells)) o.cells.forEach(visit);
    };
    out.layers.forEach(visit);
  }
  return out;
}

/** Final layout for each shape the template offers: template 2:3, template 3:4 patch, design `all`, design shape. */
export function resolveLayouts(def: TemplateDefinition, overrides?: DesignCompound['overrides']): Partial<Record<Shape, Layout>> {
  const out: Partial<Record<Shape, Layout>> = {};
  for (const shape of def.shapes) {
    let l = def.layouts['2:3'];
    if (shape === '3:4') l = applyPatch(l, def.layouts['3:4']);
    else l = applyPatch(l, null);
    l = applyPatch(l, overrides?.all);
    l = applyPatch(l, overrides?.[shape]);
    out[shape] = l;
  }
  return out;
}

export function patchIds(patch?: LayoutPatch | null): string[] {
  return patch && isObj(patch) && isObj(patch.items) ? Object.keys(patch.items) : [];
}
