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
/** Space below an item or row, as a share of the picture height */
export const SPACE_BELOW_SPEC: NumberSpec = { scale: 100, lo: 0, hi: 20, decimals: 1 };

/** The photo shapes offered for a picture cell: aspect = width / height */
export const PHOTO_SHAPES: ReadonlyArray<{ label: string; aspect: number }> = [
  { label: 'Tall (3:4)', aspect: 0.75 },
  { label: 'Portrait (4:5)', aspect: 0.8 },
  { label: 'Square', aspect: 1 },
  { label: 'Wide (5:4)', aspect: 1.25 },
];
/** The shape button to show as pressed (matched to 2 decimals); null for a custom aspect */
export function currentPhotoShape(aspect: unknown): number | null {
  if (typeof aspect !== 'number' || !Number.isFinite(aspect)) return null;
  const a = Math.round(aspect * 100) / 100;
  const hit = PHOTO_SHAPES.find(s => Math.round(s.aspect * 100) / 100 === a);
  return hit ? hit.aspect : null;
}

/** True when the photo was drawn narrower than asked because the height ran out (more than 2 % short).
 *  drawnWidth: the photo's drawn width; groupWidth: the drawn width of the group (stack) holding it; cellWidth: the
 *  photo's Width setting (share of the group's width). All widths in the same unit (canvas pixels). */
export function photoIsHeightLimited(drawnWidth: number, groupWidth: number, cellWidth: number): boolean {
  if (![drawnWidth, groupWidth, cellWidth].every(n => Number.isFinite(n)) || groupWidth <= 0 || cellWidth <= 0) return false;
  return drawnWidth < cellWidth * groupWidth * 0.98;
}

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
