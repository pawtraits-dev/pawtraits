/** Compound designs: registers the three fonts with node-canvas, once. Server only.
 *  The files ship with every /api route through next.config.js outputFileTracingIncludes (./lib/fonts/**\/*.ttf). */
import path from 'path';
import { registerFont } from 'canvas';
import { FONT_FILES } from './fonts';
import { FONT_KEYS } from './types';

let registered = false;

/** Idempotent. node-canvas needs fonts registered before the canvases that use them are made. */
export function ensureCompoundFonts(): void {
  if (registered) return;
  for (const key of FONT_KEYS) {
    registerFont(path.join(process.cwd(), 'lib', 'fonts', 'compound', FONT_FILES[key].file), { family: key });
  }
  registered = true;
}
