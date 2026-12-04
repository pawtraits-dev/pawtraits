/** Compound designs: the font files behind each FontKey. Client-safe (names only; the server registers the files). */
import type { FontKey } from './types';

export const FONT_FILES: Record<FontKey, { file: string; label: string }> = {
  'cabin-sketch-bold': { file: 'CabinSketch-Bold.ttf', label: 'Cabin Sketch Bold' },
  rye: { file: 'Rye-Regular.ttf', label: 'Rye' },
  'special-elite': { file: 'SpecialElite-Regular.ttf', label: 'Special Elite' },
};
