/**
 * Print crop position helpers (pure, safe for the browser). Where the Small / Medium / Large crops
 * sit on a design's picture is stored per design (image_catalog.print_crop_x / print_crop_y);
 * the maths is in print-geometry.ts (positionedCrop).
 */
import { positionAlong, planPrint, type CropBox, type CropPosition } from './print-geometry';

/** Customised pictures (customer_custom_images) are printed with their design's position: the pet sits roughly where the design's pet sat. Set to false to print them centred. */
export const CUSTOM_PICTURES_USE_DESIGN_CROP = true;

/** The sizes previewed in admin (cm, short × long; turned to the picture's orientation). Extra large is the same shape as Medium. */
export const PREVIEW_SIZES = [
  { code: 'S', name: 'Small', widthCm: 15, heightCm: 20 },
  { code: 'M', name: 'Medium', widthCm: 20, heightCm: 30 },
  { code: 'L', name: 'Large', widthCm: 30, heightCm: 40 },
] as const;

/** Storage form of one axis: null / undefined / '' / non-finite → null; clamp 0..1; round to 2 decimals; exactly 0.5 after rounding → null (centre). */
export function normalisePosition(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
  return r === 0.5 ? null : r;
}

/** From a row with print_crop_x / print_crop_y; null when both are centre or unset. */
export function readCropPosition(row: { print_crop_x?: unknown; print_crop_y?: unknown } | null | undefined): CropPosition | null {
  if (!row) return null;
  const x = normalisePosition(row.print_crop_x);
  const y = normalisePosition(row.print_crop_y);
  return x === null && y === null ? null : { x, y };
}

/** CSS object-position for a picture shown with object-fit: cover; "50% 50%" for null. Same maths as positionedCrop. */
export function cssObjectPosition(p?: CropPosition | null): string {
  return `${Math.round(positionAlong(p?.x) * 100)}% ${Math.round(positionAlong(p?.y) * 100)}%`;
}

const pct = (n: number) => Math.round(n * 10000) / 100;

/** Shaded (cut-off) bands as percentages of the source, 2 decimals: top = crop.y/H, bottom = (H - crop.y - crop.height)/H, left/right likewise. */
export function shadeBands(source: { width: number; height: number }, crop: CropBox): { top: number; bottom: number; left: number; right: number } {
  return {
    top: pct(crop.y / source.height),
    bottom: pct((source.height - crop.y - crop.height) / source.height),
    left: pct(crop.x / source.width),
    right: pct((source.width - crop.x - crop.width) / source.width),
  };
}

/** Which sides any of PREVIEW_SIZES trims at centre (a size counts when crop.kept < 0.995). */
export function trimmedAxes(source: { width: number; height: number }): { x: boolean; y: boolean } {
  const out = { x: false, y: false };
  for (const s of PREVIEW_SIZES) {
    const crop = planPrint(source, s.widthCm, s.heightCm).crop;
    if (crop.kept < 0.995) {
      if (crop.trims === 'left_right') out.x = true;
      else if (crop.trims === 'top_bottom') out.y = true;
    }
  }
  return out;
}
