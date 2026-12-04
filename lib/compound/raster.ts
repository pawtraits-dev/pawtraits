/** Compound designs: pixel functions for the renderer (picture effects, ink textures, paper detection).
 *  Pure: typed arrays only, no canvas import, so they can be unit-tested. Reference values come from the owner's
 *  Python prototypes (wanted5.py, chalk3.py); where PIL behaviour is named it is the reference. */
import type { Box, PictureEffect, SpotDetect, TextureDef } from './types';

export type RGB = [number, number, number];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

export function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** PIL "L": (r·299 + g·587 + b·114) / 1000 */
export function luma(r: number, g: number, b: number): number {
  return (r * 299 + g * 587 + b * 114) / 1000;
}

/** Grey (0..255 integers) of an RGBA buffer */
export function greyOf(rgba: Uint8ClampedArray): Uint8Array {
  const n = rgba.length >> 2;
  const out = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) out[i] = Math.round(luma(rgba[p], rgba[p + 1], rgba[p + 2]));
  return out;
}

/** PIL ImageOps.autocontrast(cutoff): drop cutoffPct % of pixels at each end of the histogram, stretch the rest to 0..255.
 *  Returns a new array; unchanged copy when lo ≥ hi. */
export function autocontrast(grey: Uint8Array, cutoffPct: number): Uint8Array {
  const h = new Float64Array(256);
  for (let i = 0; i < grey.length; i++) h[grey[i]]++;
  const n = grey.length;
  let cut = Math.floor((n * cutoffPct) / 100);
  for (let lo = 0; lo < 256 && cut > 0; lo++) {
    if (cut > h[lo]) { cut -= h[lo]; h[lo] = 0; } else { h[lo] -= cut; cut = 0; }
  }
  cut = Math.floor((n * cutoffPct) / 100);
  for (let hi = 255; hi >= 0 && cut > 0; hi--) {
    if (cut > h[hi]) { cut -= h[hi]; h[hi] = 0; } else { h[hi] -= cut; cut = 0; }
  }
  let lo = 0; while (lo < 256 && h[lo] === 0) lo++;
  let hi = 255; while (hi >= 0 && h[hi] === 0) hi--;
  const out = new Uint8Array(grey.length);
  if (lo >= hi) { out.set(grey); return out; }
  const scale = 255 / (hi - lo), offset = -lo * scale;
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) lut[i] = clamp255(Math.trunc(i * scale + offset));
  for (let i = 0; i < grey.length; i++) out[i] = lut[grey[i]];
  return out;
}

/** PIL ImageOps.colorize as a 256-entry lookup table per channel (black at 0, mid at 127, white at 255) */
export function colouriseLut(black: RGB, mid: RGB | null, white: RGB): Uint8Array {
  const lut = new Uint8Array(256 * 3);
  for (let c = 0; c < 3; c++) {
    if (mid) {
      for (let i = 0; i < 127; i++) lut[i * 3 + c] = black[c] + Math.floor((i * (mid[c] - black[c])) / 127);
      for (let i = 0; i < 128; i++) lut[(127 + i) * 3 + c] = mid[c] + Math.floor((i * (white[c] - mid[c])) / 128);
    } else {
      for (let i = 0; i < 255; i++) lut[i * 3 + c] = black[c] + Math.floor((i * (white[c] - black[c])) / 255);
    }
    lut[255 * 3 + c] = white[c];
  }
  return lut;
}

/** PIL ImageOps.colorize for one grey value */
export function colourise(v: number, black: RGB, mid: RGB | null, white: RGB): RGB {
  const lut = colouriseLut(black, mid, white);
  const i = Math.max(0, Math.min(255, Math.round(v))) * 3;
  return [lut[i], lut[i + 1], lut[i + 2]];
}

type Duotone = Extract<PictureEffect, { type: 'duotone' }>;

/** Grey (PIL "L"), autocontrast, colourise. Rewrites the RGB; returns the grey after autocontrast (spot colour reuses it). */
export function applyDuotone(rgba: Uint8ClampedArray, w: number, h: number, effect: Duotone): Uint8Array {
  let grey = greyOf(rgba);
  if (effect.autocontrast !== undefined && effect.autocontrast >= 0) grey = autocontrast(grey, effect.autocontrast);
  const lut = colouriseLut(hexToRgb(effect.black), effect.mid ? hexToRgb(effect.mid) : null, hexToRgb(effect.white));
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const k = grey[i] * 3;
    rgba[p] = lut[k]; rgba[p + 1] = lut[k + 1]; rgba[p + 2] = lut[k + 2];
  }
  return grey;
}

/** PIL HSV: h, s, v each 0..255 (h = hue/360·255), truncated like PIL */
export function rgbToHsv255(r: number, g: number, b: number): [number, number, number] {
  const maxc = Math.max(r, g, b), minc = Math.min(r, g, b);
  if (maxc === minc) return [0, 0, maxc];
  // As PIL's Convert.c rgb2hsv_row: float variables, double arithmetic between them (green → 85, not 84)
  const f = Math.fround;
  const cr = maxc - minc;
  const s = f(cr / maxc);
  const rc = f((maxc - r) / cr), gc = f((maxc - g) / cr), bc = f((maxc - b) / cr);
  let hh: number;
  if (r === maxc) hh = f(bc - gc);
  else if (g === maxc) hh = f(2 + rc - bc);
  else hh = f(4 + gc - rc);
  hh = f((hh / 6 + 1) % 1);
  return [clamp255(Math.trunc(hh * 255)), clamp255(Math.trunc(s * 255)), maxc];
}

/** Bilinear resize of a multi-channel float or byte buffer (pixel centres aligned) */
export function resizeBilinear(src: ArrayLike<number>, w: number, h: number, ch: number, nw: number, nh: number): Float32Array {
  const out = new Float32Array(nw * nh * ch);
  const sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    let fy = (y + 0.5) * sy - 0.5; if (fy < 0) fy = 0; if (fy > h - 1) fy = h - 1;
    const y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < nw; x++) {
      let fx = (x + 0.5) * sx - 0.5; if (fx < 0) fx = 0; if (fx > w - 1) fx = w - 1;
      const x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      const a = (y0 * w + x0) * ch, b = (y0 * w + x1) * ch, c = (y1 * w + x0) * ch, d = (y1 * w + x1) * ch;
      const o = (y * nw + x) * ch;
      for (let k = 0; k < ch; k++) {
        const top = src[a + k] + (src[b + k] - src[a + k]) * tx;
        const bot = src[c + k] + (src[d + k] - src[c + k]) * tx;
        out[o + k] = top + (bot - top) * ty;
      }
    }
  }
  return out;
}

/** One separable box blur pass of radius r (edges clamped), in place */
export function boxBlur(a: Float32Array, w: number, h: number, r: number): void {
  if (r <= 0) return;
  const tmp = new Float32Array(Math.max(w, h));
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    for (let i = -r; i <= r; i++) s += a[row + Math.min(w - 1, Math.max(0, i))];
    for (let x = 0; x < w; x++) {
      tmp[x] = s / n;
      s += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
    }
    for (let x = 0; x < w; x++) a[row + x] = tmp[x];
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += a[Math.min(h - 1, Math.max(0, i)) * w + x];
    for (let y = 0; y < h; y++) {
      tmp[y] = s / n;
      s += a[Math.min(h - 1, y + r + 1) * w + x] - a[Math.max(0, y - r) * w + x];
    }
    for (let y = 0; y < h; y++) a[y * w + x] = tmp[y];
  }
}

/** Separable [1, 2, 1] / 4 pass (edges clamped), in place */
function smooth121(a: Float32Array, w: number, h: number): void {
  const tmp = new Float32Array(Math.max(w, h));
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) tmp[x] = (a[row + Math.max(0, x - 1)] + 2 * a[row + x] + a[row + Math.min(w - 1, x + 1)]) / 4;
    for (let x = 0; x < w; x++) a[row + x] = tmp[x];
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) tmp[y] = (a[Math.max(0, y - 1) * w + x] + 2 * a[y * w + x] + a[Math.min(h - 1, y + 1) * w + x]) / 4;
    for (let y = 0; y < h; y++) a[y * w + x] = tmp[y];
  }
}

/** 5×5 median of 0..255 integer values (PIL MedianFilter(5)); edges clamped */
function median5(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const win = new Uint8Array(25);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0, nonZero = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy)) * w;
        for (let dx = -2; dx <= 2; dx++) {
          const v = m[yy + Math.min(w - 1, Math.max(0, x + dx))];
          win[n++] = v; if (v) nonZero++;
        }
      }
      if (nonZero < 13) continue; // the median is 0
      for (let i = 1; i < 25; i++) { const v = win[i]; let j = i - 1; while (j >= 0 && win[j] > v) { win[j + 1] = win[j]; j--; } win[j + 1] = v; }
      out[y * w + x] = win[12];
    }
  }
  return out;
}

/** Spot colour mask (0..1) from the untouched picture: the colour to keep, only inside the zone. wanted5.py lines 27–33. */
export function spotMask(original: Uint8ClampedArray, w: number, h: number, detect: SpotDetect, zone?: { fromY: number; feather: number }): Float32Array {
  const scale = h > 1000 ? 1000 / h : 1;
  const ww = Math.max(1, Math.round(w * scale)), wh = Math.max(1, Math.round(h * scale));
  const src: ArrayLike<number> = scale < 1 ? resizeBilinear(original, w, h, 4, ww, wh) : original;
  const m = new Uint8Array(ww * wh);
  const key = detect.method === 'key' ? hexToRgb(detect.colour) : null;
  for (let y = 0; y < wh; y++) {
    const zm = zone ? clamp01((y / wh - zone.fromY) / (zone.feather || 1e-6)) : 1;
    for (let x = 0; x < ww; x++) {
      const i = y * ww + x, p = i * 4;
      const r = src[p], g = src[p + 1], b = src[p + 2];
      let v: number;
      if (detect.method === 'hue') {
        const [hh, s, vv] = rgbToHsv255(Math.round(r), Math.round(g), Math.round(b));
        let hd = Math.abs(hh - detect.hue); hd = Math.min(hd, 255 - hd);
        v = clamp01(1 - (hd - detect.width) / (detect.feather || 1e-6))
          * clamp01((s / 255 - detect.minSat) / (detect.satFeather || 1e-6))
          * clamp01((vv / 255 - detect.minVal) / (detect.valFeather || 1e-6));
      } else {
        const d = Math.sqrt((r - key![0]) ** 2 + (g - key![1]) ** 2 + (b - key![2]) ** 2) / 441.67;
        v = clamp01(1 - (d - detect.tolerance) / (detect.feather || 1e-6));
      }
      m[i] = Math.trunc(v * zm * 255);
    }
  }
  const med = median5(m, ww, wh);
  const f = new Float32Array(ww * wh);
  for (let i = 0; i < f.length; i++) f[i] = med[i] / 255;
  // Gaussian σ ≈ 2 as three box passes (radii 1, 1, 2)
  boxBlur(f, ww, wh, 1); boxBlur(f, ww, wh, 1); boxBlur(f, ww, wh, 2);
  if (ww === w && wh === h) return f;
  return resizeBilinear(f, ww, wh, 1, w, h);
}

/** out = lerp(current, colourise(grey), mask) */
export function applySpot(rgba: Uint8ClampedArray, grey: Uint8Array, mask: Float32Array, black: string, mid: string | null | undefined, white: string): void {
  const lut = colouriseLut(hexToRgb(black), mid ? hexToRgb(mid) : null, hexToRgb(white));
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const t = mask[i];
    if (t <= 0) continue;
    const k = grey[i] * 3;
    rgba[p] = rgba[p] + (lut[k] - rgba[p]) * t;
    rgba[p + 1] = rgba[p + 1] + (lut[k + 1] - rgba[p + 1]) * t;
    rgba[p + 2] = rgba[p + 2] + (lut[k + 2] - rgba[p + 2]) * t;
  }
}

/** Lightens towards the corners: c = 255 − (255 − c)·v */
export function applyVignette(rgba: Uint8ClampedArray, w: number, h: number, o: { start: number; strength: number; floor: number }): void {
  const hw = w / 2, hh = h / 2;
  for (let y = 0; y < h; y++) {
    const dy = (y - hh) / hh;
    for (let x = 0; x < w; x++) {
      const dx = (x - hw) / hw;
      const d = Math.sqrt(dx * dx + dy * dy);
      const v = Math.min(1, Math.max(o.floor, 1 - (d - o.start) * o.strength));
      if (v >= 1) continue;
      const p = (y * w + x) * 4;
      rgba[p] = 255 - (255 - rgba[p]) * v;
      rgba[p + 1] = 255 - (255 - rgba[p + 1]) * v;
      rgba[p + 2] = 255 - (255 - rgba[p + 2]) * v;
    }
  }
}

/** PIL ImageEnhance.Brightness (c·b) then ImageEnhance.Contrast (mean of the "L" image, rounded; mean + (c − mean)·k) */
export function adjustImage(rgba: Uint8ClampedArray, w: number, h: number, o: { brightness?: number; contrast?: number }): void {
  const n = w * h;
  const b = o.brightness ?? 1;
  if (b !== 1) for (let p = 0; p < n * 4; p += 4) { rgba[p] = rgba[p] * b; rgba[p + 1] = rgba[p + 1] * b; rgba[p + 2] = rgba[p + 2] * b; }
  const k = o.contrast ?? 1;
  if (k !== 1) {
    let sum = 0;
    for (let p = 0; p < n * 4; p += 4) sum += Math.round(luma(rgba[p], rgba[p + 1], rgba[p + 2]));
    const mean = Math.round(sum / n);
    for (let p = 0; p < n * 4; p += 4) {
      rgba[p] = mean + (rgba[p] - mean) * k; rgba[p + 1] = mean + (rgba[p + 1] - mean) * k; rgba[p + 2] = mean + (rgba[p + 2] - mean) * k;
    }
  }
}

/** Integer hash to [0, 1): the same grain at the same place in the preview and the print */
export function hash01(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Bilinear interpolation of hash01 at the corners of cells cellW × cellH */
export function valueNoise(x: number, y: number, cellW: number, cellH: number, seed: number): number {
  const fx = x / cellW, fy = y / cellH;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const a = hash01(x0, y0, seed), b = hash01(x0 + 1, y0, seed), c = hash01(x0, y0 + 1, seed), d = hash01(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * tx, bot = c + (d - c) * tx;
  return top + (bot - top) * ty;
}

/** Chalk or worn ink grain on the alpha of an RGBA tile drawn at (x0, y0) of the canvas. In place.
 *  refHeight = the trim height; the grain grows with it above 2688 px so prints look like previews. */
export function textureAlpha(alpha: Uint8ClampedArray, x0: number, y0: number, w: number, h: number, refHeight: number, texture: TextureDef): void {
  const k = Math.max(1, refHeight / 2688);
  const seed = texture.seed ?? 0;
  const chalk = texture.type === 'chalk';
  const a = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const Y = y0 + j;
    const gy = Math.floor(Y / k);
    for (let i = 0; i < w; i++) {
      const idx = j * w + i;
      const v = alpha[idx * 4 + 3];
      if (v === 0) continue;
      const X = x0 + i;
      const g = hash01(Math.floor(X / k), gy, seed);
      let f: number;
      if (chalk) f = clamp01(0.35 + 0.75 * g) * clamp01(0.55 + 0.6 * valueNoise(X, Y, 12 * k, 3 * k, seed + 1));
      else f = clamp01(0.82 + 0.3 * g) * clamp01(0.82 + 0.3 * valueNoise(X, Y, 25 * k, 25 * k, seed + 1));
      a[idx] = v * f;
    }
  }
  if (k < 1.5) smooth121(a, w, h);
  else { const r = Math.round(0.6 * k); boxBlur(a, w, h, r); boxBlur(a, w, h, r); }
  for (let i = 0; i < w * h; i++) alpha[i * 4 + 3] = a[i];
}

/** The paper inside a background picture (wanted5.py paper_box), as fractions. Whole frame when nothing qualifies. */
export function detectContentBox(rgba: Uint8ClampedArray, w: number, h: number): Box {
  const scale = h > 800 ? 800 / h : 1;
  const ww = Math.max(1, Math.round(w * scale)), wh = Math.max(1, Math.round(h * scale));
  const src: ArrayLike<number> = scale < 1 ? resizeBilinear(rgba, w, h, 4, ww, wh) : rgba;
  const l = new Float32Array(ww * wh);
  for (let i = 0; i < l.length; i++) l[i] = luma(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]);
  boxBlur(l, ww, wh, 4);
  const rows = new Float64Array(wh), cols = new Float64Array(ww);
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) if (l[y * ww + x] > 95) { rows[y]++; cols[x]++; }
  let y1 = -1, y2 = -1, x1 = -1, x2 = -1;
  for (let y = 0; y < wh; y++) if (rows[y] / ww > 0.6) { if (y1 < 0) y1 = y; y2 = y; }
  for (let x = 0; x < ww; x++) if (cols[x] / wh > 0.6) { if (x1 < 0) x1 = x; x2 = x; }
  if (y1 < 0 || x1 < 0) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x1 / ww, y: y1 / wh, w: (x2 + 1 - x1) / ww, h: (y2 + 1 - y1) / wh };
}
