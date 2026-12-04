/** Compound designs: render spec building, hashing and fit checks. Pure and client-safe (no crypto import). */
import { layoutSpec, shapeCanvas, type TextMeasurer } from './layout';
import { resolveLayouts } from './patch';
import type { DesignCompound, Layout, Problem, RenderSpec, Shape, SlotPicture, TemplateDefinition } from './types';

export function buildRenderSpec(input: {
  template: { id: string; key: string }; versionId: string; definition: TemplateDefinition; designId: string;
  overrides?: DesignCompound['overrides']; values: Record<string, string>; slots: SlotPicture[];
}): RenderSpec {
  const slots = input.definition.slots.map(s => {
    const p = input.slots.find(x => x.slot === s.id);
    if (!p) throw new Error(`Missing picture for slot ${s.id}`);
    return p;
  });
  return {
    schema: 1,
    templateId: input.template.id, templateKey: input.template.key, templateVersionId: input.versionId,
    designId: input.designId,
    values: { ...input.values },
    colours: { ...input.definition.colours },
    slots,
    layouts: resolveLayouts(input.definition, input.overrides),
  };
}

export function stableStringify(v: unknown): string {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(x => stableStringify(x)).join(',')}]`;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o).filter(k => o[k] !== undefined).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
}

/** cyrb53: a small 53-bit string hash */
function cyrb53(str: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** 16 lower-case hex characters */
export function specHash(spec: RenderSpec): string {
  const s = stableStringify(spec);
  const part = (seed: number) => (cyrb53(s, seed) % 4294967296).toString(16).padStart(8, '0');
  return part(1) + part(2);
}

/** Layout problems for every shape in the spec, at the size the fit is checked on */
export function fitProblems(spec: RenderSpec, m: TextMeasurer): Array<Problem & { shape: Shape }> {
  const out: Array<Problem & { shape: Shape }> = [];
  for (const shape of Object.keys(spec.layouts) as Shape[]) {
    const { width, height } = shapeCanvas(shape, 2688);
    for (const p of layoutSpec(spec, { shape, width, height }, m).problems) out.push({ ...p, shape });
  }
  return out;
}

function contentOf(spec: RenderSpec, id: string): string | null {
  let found: string | null = null;
  const visit = (o: any) => {
    if (!o || typeof o !== 'object' || found !== null) return;
    if (o.id === id && typeof o.content === 'string') { found = o.content; return; }
    if (Array.isArray(o.items)) o.items.forEach(visit);
    if (Array.isArray(o.cells)) o.cells.forEach(visit);
  };
  for (const l of Object.values(spec.layouts) as Layout[]) l?.layers.forEach(visit);
  return found;
}

/** What to tell the customer (null = nothing wrong) */
export function customerFitMessage(problems: Problem[], spec: RenderSpec): string | null {
  if (problems.length === 0) return null;
  const fit = problems.filter(p => p.code === 'too_small' || p.code === 'no_room');
  if (fit.some(p => p.itemId && (contentOf(spec, p.itemId) ?? '').includes('{name'))) return 'That name is too long to fit on the picture. Try a shorter one.';
  if (fit.length > 0) return 'Those words don’t fit this design. Please choose another.';
  return 'This design isn’t available just now.';
}
