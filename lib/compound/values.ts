/** Compound designs: customer variables, value checking and placeholder filling. Pure and client-safe. */
import { PET_NAME_MAX, cleanPetName } from '../picture-words';
import { photoIndexOf } from './pets';
import type { ChoiceList, TemplateDefinition } from './types';

export interface CustomerVariable {
  key: string; kind: 'name' | 'choice'; label: string;
  /** position of this pet in the customer's photo list (0-based): slots in order, pets left to right inside a slot */
  maxLength?: number; slotIndex?: number; options?: string[]; default?: string;
}

/** The variables the customer fills in (name and choice), in template order. */
export function customerVariables(def: TemplateDefinition, lists: ChoiceList[]): CustomerVariable[] {
  const out: CustomerVariable[] = [];
  for (const v of def.variables) {
    if (v.kind === 'name') {
      out.push({ key: v.key, kind: 'name', label: v.label, maxLength: Math.min(v.maxLength, PET_NAME_MAX), slotIndex: photoIndexOf(def, v.slot, v.pet ?? 1) });
    } else if (v.kind === 'choice') {
      const list = lists.find(l => l.key === v.list);
      const options = list ? list.options.slice() : [];
      const def0 = v.default !== undefined && options.includes(v.default) ? v.default : options[0];
      out.push({ key: v.key, kind: 'choice', label: v.label, options, ...(def0 !== undefined ? { default: def0 } : {}) });
    }
  }
  return out;
}

/** "FRIDAY 4 DECEMBER 2026" (London time) */
export function formatLongUpperDate(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(d);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return `${get('weekday')} ${get('day')} ${get('month')} ${get('year')}`.toLocaleUpperCase('en-GB');
}

/** A name on a compound design: the usual pet-name rules, plus commas between parts ("RUSSELL, JACK").
 *  Commas are fine here because compound pictures are drawn by our own renderer, not Cloudinary text. */
export function cleanCompoundName(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!s.includes(',')) return cleanPetName(s);
  const parts = s.split(',').map(p => p.trim());
  if (parts.some(p => !p)) return null;               // no leading, trailing or doubled commas
  const cleaned = parts.map(p => cleanPetName(p));
  if (cleaned.some(c => c === null)) return null;
  const out = cleaned.join(', ');
  if (out.length > PET_NAME_MAX || cleanPetName(out.replace(/,/g, '')) === null) return null;  // length and the rude-word check on the whole name
  return out;
}

export type ValidateValuesResult = { ok: true; values: Record<string, string> } | { ok: false; errors: Record<string, string> };

export function validateValues(def: TemplateDefinition, lists: ChoiceList[], raw: Record<string, unknown>, now: Date = new Date()): ValidateValuesResult {
  const errors: Record<string, string> = {};
  const values: Record<string, string> = {};
  const cvars = customerVariables(def, lists);
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const cv of cvars) {
    const r = (src as Record<string, unknown>)[cv.key];
    if (cv.kind === 'name') {
      const blank = r === undefined || r === null || String(r).trim() === '';
      if (blank) { errors[cv.key] = 'Please add your pet’s name.'; continue; }
      const max = cv.maxLength ?? PET_NAME_MAX;
      const cleaned = cleanCompoundName(r);
      if (cleaned === null || cleaned.length > max || /[{}]/.test(cleaned)) {
        errors[cv.key] = `Please check the name: letters only (spaces, commas, hyphens and apostrophes are fine), up to ${max}, and nothing rude.`;
        continue;
      }
      values[cv.key] = cleaned;
    } else {
      const options = cv.options ?? [];
      if (options.length === 0) { errors._design = 'This design isn’t available just now.'; continue; }
      const blank = r === undefined || r === null || (typeof r === 'string' && r.trim() === '');
      if (blank) { values[cv.key] = cv.default ?? options[0]; continue; }
      const t = typeof r === 'string' ? r.trim() : '';
      if (!options.includes(t)) { errors[cv.key] = 'Please pick one of the choices.'; continue; }
      values[cv.key] = t;
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  for (const v of def.variables) if (v.kind === 'date') values[v.key] = formatLongUpperDate(now);
  return { ok: true, values };
}

const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;

/** Replaces {key} with its value ({name} means name_1). Two passes, so an option may itself hold {name} or {date}. */
export function fillContent(content: string, values: Record<string, string>): { text: string; unknown: string[] } {
  const lookup = (k: string): string | undefined => (k === 'name' ? values.name_1 : values[k]);
  const pass = (s: string) => s.replace(PLACEHOLDER, (m, k: string) => { const v = lookup(k); return v === undefined ? m : v; });
  let text = pass(pass(content));
  const unknown: string[] = [];
  text = text.replace(PLACEHOLDER, (_m, k: string) => { if (!unknown.includes(k)) unknown.push(k); return ''; });
  return { text: text.replace(/ {2,}/g, ' ').trim(), unknown };
}

export function applyCase(text: string, c?: 'upper' | 'none'): string {
  return c === 'upper' ? text.toLocaleUpperCase('en-GB') : text;
}
