/** Compound designs editor: small pure helpers for the editor components (pointer conversion, number fields). Client-safe. */

/** A pointer position on the shown preview, in canvas pixels. `box` is the shown image's bounding rectangle. */
export function pointerToCanvas(
  clientX: number, clientY: number,
  box: { left: number; top: number; width: number; height: number },
  canvas: { width: number; height: number },
): { x: number; y: number } | null {
  if (!(box.width > 0) || !(box.height > 0)) return null;
  return { x: ((clientX - box.left) * canvas.width) / box.width, y: ((clientY - box.top) * canvas.height) / box.height };
}

/** A number field shown in friendly units: shown = stored × scale, rounded to `decimals`, limited to lo..hi (shown units) */
export interface NumberSpec { scale: number; lo: number; hi: number; decimals: number }
export const LETTER_SIZE_SPEC: NumberSpec = { scale: 100, lo: 0.2, hi: 50, decimals: 1 };
export const TEXT_WIDTH_SPEC: NumberSpec = { scale: 100, lo: 5, hi: 100, decimals: 1 };
export const RULE_LENGTH_SPEC: NumberSpec = { scale: 100, lo: 2, hi: 100, decimals: 1 };
export const THICKNESS_SPEC: NumberSpec = { scale: 1000, lo: 0.5, hi: 50, decimals: 1 };

const roundTo = (n: number, d: number) => { const p = Math.pow(10, d); return Math.round(n * p) / p; };

/** The stored value as it is shown (no floating point noise) */
export const displayValue = (stored: number, spec: NumberSpec): number => roundTo(stored * spec.scale, spec.decimals);

/** What was typed, as the value to store; null when it is not a number. Out of range values are clamped. */
export function storedValue(text: string, spec: NumberSpec): number | null {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  const shown = Math.min(spec.hi, Math.max(spec.lo, n));
  return Math.round((shown / spec.scale) * 1e4) / 1e4;
}

/** Inserts `token` into `text` at the selection (appended when the selection is unknown); returns the new text and cursor */
export function insertAt(text: string, token: string, start: number | null, end: number | null): { text: string; cursor: number } {
  const s = start === null || start > text.length ? text.length : Math.max(0, start);
  const e = end === null || end > text.length ? s : Math.max(s, end);
  return { text: text.slice(0, s) + token + text.slice(e), cursor: s + token.length };
}

/** '#rrggbb' for a colour reference (a name is looked up in the template's colours); null when unknown */
export function colourHex(ref: unknown, colours: Record<string, string>): string | null {
  if (typeof ref !== 'string') return null;
  const v = ref in colours ? colours[ref] : ref;
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null;
}
