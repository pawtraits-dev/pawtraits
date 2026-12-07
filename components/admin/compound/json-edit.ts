/** Compound designs admin: small pure helpers for editing a template definition as JSON text. Client-safe. */
import type { ChoiceList, TemplateDefinition } from '@/lib/compound/types';

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

export function parseJson(text: string): ParseResult {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: `That isn't valid JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
}

type Obj = Record<string, any>;

function parseOrThrow(text: string): Obj {
  const r = JSON.parse(text);
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error("That isn't valid JSON: the definition must be an object");
  return r as Obj;
}

/** The master layout: 3:2 when the definition lists a landscape shape, else 2:3 (created empty when missing) */
function master(def: Obj): Obj {
  if (!def.layouts || typeof def.layouts !== 'object') def.layouts = {};
  const key = Array.isArray(def.shapes) && (def.shapes.includes('3:2') || def.shapes.includes('4:3')) ? '3:2' : '2:3';
  if (!def.layouts[key] || typeof def.layouts[key] !== 'object') def.layouts[key] = {};
  return def.layouts[key];
}

/** Sets the master (2:3, or 3:2 for landscape) background to a picture, keeping fit, contentBox and adjust. Throws on invalid JSON. */
export function withBackground(definitionText: string, bg: { publicId: string; width: number; height: number }): string {
  const def = parseOrThrow(definitionText);
  const layout = master(def);
  const existing = layout.background && typeof layout.background === 'object' ? layout.background : {};
  layout.background = { ...existing, kind: 'image', fit: existing.fit ?? 'stretch', publicId: bg.publicId, width: bg.width, height: bg.height };
  return JSON.stringify(def, null, 2);
}

/** Sets the paper box on the master (2:3, or 3:2 for landscape) background (fractions rounded to 3 decimals). Throws on invalid JSON. */
export function withContentBox(definitionText: string, box: { x: number; y: number; w: number; h: number }): string {
  const def = parseOrThrow(definitionText);
  const layout = master(def);
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const existing = layout.background && typeof layout.background === 'object' ? layout.background : {};
  layout.background = { ...existing, contentBox: { x: r(box.x), y: r(box.y), w: r(box.w), h: r(box.h) } };
  return JSON.stringify(def, null, 2);
}

function cloneDef<T>(def: T): T { return JSON.parse(JSON.stringify(def)) as T; }

/** Object version of withBackground: returns a new definition, never changes the one passed in. */
export function definitionWithBackground(def: TemplateDefinition, bg: { publicId: string; width: number; height: number }): TemplateDefinition {
  return JSON.parse(withBackground(JSON.stringify(def), bg)) as TemplateDefinition;
}

/** Object version of withContentBox: returns a new definition, never changes the one passed in. */
export function definitionWithContentBox(def: TemplateDefinition, box: { x: number; y: number; w: number; h: number }): TemplateDefinition {
  return JSON.parse(withContentBox(JSON.stringify(cloneDef(def)), box)) as TemplateDefinition;
}

export const EXAMPLE_NAMES = ['Daisy', 'Biscuit', 'Luna', 'Pip'];

/** Example words: names by slot order, first option for each choice. */
export function exampleValues(definition: TemplateDefinition, lists: ChoiceList[]): Record<string, string> {
  const out: Record<string, string> = {};
  const slots = Array.isArray(definition?.slots) ? definition.slots : [];
  let seen = 0;
  for (const v of Array.isArray(definition?.variables) ? definition.variables : []) {
    if (v.kind === 'name') {
      const i = slots.findIndex(s => s.id === v.slot);
      out[v.key] = EXAMPLE_NAMES[(i >= 0 ? i : seen) % EXAMPLE_NAMES.length];
      seen++;
    } else if (v.kind === 'choice') {
      const list = lists.find(l => l.key === v.list);
      if (list && list.options.length > 0) out[v.key] = list.options[0];
    }
  }
  return out;
}
