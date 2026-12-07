/**
 * Compound designs: which picture shape a print size takes (pure, client-safe: used by the buy sheet and the print files).
 * A portrait size gives 2:3 or 3:4; the same size turned (landscape) gives 3:2 or 4:3.
 */
import { framedPrintShape } from '@/lib/frames/print';
import type { Shape } from './types';

export function compoundShapeForSize(size: { widthMm: number; heightMm: number } | null | undefined): Shape | null {
  const w = Number(size?.widthMm), h = Number(size?.heightMm);
  if (!(w > 0 && h > 0) || w === h) return null;
  if (w < h) return framedPrintShape({ widthMm: w, heightMm: h });
  const turned = framedPrintShape({ widthMm: h, heightMm: w });
  return turned === '2:3' ? '3:2' : turned === '3:4' ? '4:3' : null;
}
