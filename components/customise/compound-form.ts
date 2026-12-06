/** Compound designs, the customer's words form: pure helpers (client-safe). Brief 05b. */
import { cleanCompoundName } from '@/lib/compound/values';
import type { CustomerVariable } from '@/lib/compound/values';

export const NAME_ERROR = 'Letters only please (spaces, commas, hyphens and apostrophes are fine), and nothing rude.';

export function initialValues(variables: CustomerVariable[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of variables) out[v.key] = v.kind === 'name' ? '' : (v.default ?? '');
  return out;
}

/** Fills that slot's name with the pet's name, only when it is still empty. Returns a new object. */
export function prefillName(values: Record<string, string>, variables: CustomerVariable[], slotIndex: number, petName: string): Record<string, string> {
  const next = { ...values };
  const v = variables.find(x => x.kind === 'name' && x.slotIndex === slotIndex);
  if (!v || (next[v.key] ?? '').trim()) return next;
  next[v.key] = (petName ?? '').slice(0, v.maxLength ?? 16);
  return next;
}

export function nameError(variable: CustomerVariable, value: string): string {
  if (!value || !value.trim()) return '';
  if (variable.maxLength !== undefined && value.length > variable.maxLength) return NAME_ERROR;
  return cleanCompoundName(value) ? '' : NAME_ERROR;
}

export function valuesReady(variables: CustomerVariable[], values: Record<string, string>): boolean {
  return variables.every(v => {
    const val = values[v.key] ?? '';
    if (v.kind === 'name') return !!cleanCompoundName(val) && (v.maxLength === undefined || val.length <= v.maxLength);
    return (v.options ?? []).includes(val);
  });
}

export function sameValues(a: Record<string, string>, b: Record<string, string>, variables?: CustomerVariable[]): boolean {
  const keys = variables ? variables.map(v => v.key) : Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
  return keys.every(k => (a[k] ?? '') === (b[k] ?? ''));
}
