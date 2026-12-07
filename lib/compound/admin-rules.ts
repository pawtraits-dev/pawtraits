/** Compound designs, admin side: pure rules for choice lists, subjects and titles. Client-safe. */
import { COMPOUND_TAG, type ChoiceList, type TemplateDefinition } from './types';
import { totalPets } from './pets';

const KEY = /^[a-z][a-z0-9_]{1,39}$/;
const PLACEHOLDERS = /\{(?:name|name_[1-4]|date)\}/g;
const PUNCT = " &'’-.,!?$£";
/** Letters (any language), digits and the few punctuation marks above */
const isAllowedChar = (ch: string) => PUNCT.includes(ch) || /[0-9]/.test(ch) || ch.toLowerCase() !== ch.toUpperCase();

export type ChoiceListResult = { ok: true; list: ChoiceList } | { ok: false; error: string };

export function validateChoiceListInput(input: { key: unknown; label: unknown; options: unknown; maxLength: unknown }): ChoiceListResult {
  const fail = (error: string): ChoiceListResult => ({ ok: false, error });
  const key = typeof input.key === 'string' ? input.key : '';
  if (!KEY.test(key)) return fail('The list name must be 2 to 40 characters: lower-case letters, digits and underscores, starting with a letter.');
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (label.length < 1 || label.length > 40) return fail('The list title must be 1 to 40 characters.');
  const maxLength = input.maxLength;
  if (typeof maxLength !== 'number' || !Number.isInteger(maxLength) || maxLength < 1 || maxLength > 60) return fail('The longest allowed choice must be a whole number from 1 to 60.');
  if (!Array.isArray(input.options) || input.options.length < 1 || input.options.length > 60) return fail('A list needs 1 to 60 choices.');
  const seen = new Set<string>();
  const options: string[] = [];
  for (const raw of input.options) {
    if (typeof raw !== 'string') return fail('Every choice must be text.');
    const o = raw.trim().replace(/\s+/g, ' ');
    if (o.length < 1) return fail('A choice is empty.');
    if (o.length > maxLength) return fail(`“${o}” is longer than ${maxLength} characters.`);
    const rest = o.replace(PLACEHOLDERS, '');
    if (/[{}]/.test(rest)) return fail(`“${o}” has a { or } that is not {name}, {name_1} to {name_4} or {date}.`);
    if (!Array.from(rest).every(isAllowedChar)) return fail(`“${o}” uses a character that is not allowed. Use letters, digits, spaces and & ' ’ - . , ! ? $ £.`);
    if (seen.has(o)) return fail(`“${o}” is there twice.`);
    seen.add(o);
    options.push(o);
  }
  return { ok: true, list: { key, label, options, maxLength } };
}

export interface SlotSubject { subjectOrder: number; isPrimary: boolean; breedId: string | null; position: 'left' | 'middle' | 'right' | null }

/** image_catalog.subjects for a design with several pets (empty for one). */
export function subjectsForSlots(breedIds: (string | null)[]): SlotSubject[] {
  if (breedIds.length <= 1) return [];
  const positions: Array<SlotSubject['position']> = breedIds.length === 2 ? ['left', 'right'] : breedIds.length === 3 ? ['left', 'middle', 'right'] : [];
  return breedIds.map((breedId, i) => ({ subjectOrder: i + 1, isPrimary: i === 0, breedId, position: positions[i] ?? null }));
}

export function withCompoundTag(tags: string[] | null | undefined): string[] {
  const t = Array.isArray(tags) ? tags.filter(x => typeof x === 'string') : [];
  return t.includes(COMPOUND_TAG) ? t : [...t, COMPOUND_TAG];
}

/** The design's title: the first line of its description. */
export function designTitle(description: string | null | undefined): string {
  return String(description ?? '').split(/\r?\n/)[0].trim();
}

export type ShowInShopResult = { ok: true } | { ok: false; message: string };

/** Whether a design may be shown in the shop. Hiding is always allowed. Used by the route and the design page. */
export function canShowInShop(input: { shown: boolean; enabled: boolean; templateStatus: string | null | undefined; baked: boolean }): ShowInShopResult {
  if (!input.shown) return { ok: true };
  if (!input.enabled) return { ok: false, message: 'Turn on “Customers can make compound designs” first.' };
  if (input.templateStatus !== 'live') return { ok: false, message: 'Set the template to Live first.' };
  if (!input.baked) return { ok: false, message: 'Save the design first so its pictures are drawn.' };
  return { ok: true };
}

/** A template that already has designs keeps its orientation and number of pets: those designs' pictures,
 *  catalogue format and per-shape adjustments were made for them. Returns plain messages; empty means fine. */
export function templateChangeProblems(prev: TemplateDefinition | null | undefined, next: TemplateDefinition, designCount: number): string[] {
  if (!prev || designCount === 0) return [];
  const landscape = (d: TemplateDefinition) => (d.shapes ?? []).some(sh => sh === '3:2' || sh === '4:3');
  const out: string[] = [];
  if (landscape(prev) !== landscape(next)) out.push(`This template already has designs, so it must stay ${landscape(prev) ? 'landscape' : 'portrait'}. Start a new template for ${landscape(next) ? 'landscape' : 'portrait'}.`);
  if (totalPets(prev) !== totalPets(next)) out.push('This template already has designs, so the number of pets can’t change. Start a new template instead.');
  return out;
}
