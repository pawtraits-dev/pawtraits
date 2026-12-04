/** Compound designs: draws a LayoutResult with node-canvas (server only). Background, pictures with their effects,
 *  then each ink plate (text, rules, borders) drawn in white, given its chalk or worn-ink grain, and coloured. */
import fs from 'fs/promises';
import path from 'path';
import { v2 as cloudinary } from 'cloudinary';
import { createCanvas, loadImage, type Canvas, type CanvasRenderingContext2D, type Image } from 'canvas';
import { ensureCompoundFonts } from './fonts-server';
import { layoutSpec, type DrawOp, type LayoutResult, type Rect, type RenderTarget, type TextMeasurer } from './layout';
import { adjustImage, applyDuotone, applySpot, applyVignette, hexToRgb, spotMask, textureAlpha } from './raster';
import type { FontKey, Layout, RenderSpec, Shape, SlotPicture } from './types';

ensureCompoundFonts();

/** Cloudinary from env, as lib/phone-cases/case-art.ts configure() does (not imported: that module loads the AI client) */
export function configureCloudinary(): void {
  if (!cloudinary.config().cloud_name) {
    cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
  }
}

const fontString = (font: FontKey, sizePx: number) => `${sizePx}px "${font}"`;

let measureCtx: CanvasRenderingContext2D | null = null;
function mctx(): CanvasRenderingContext2D {
  ensureCompoundFonts();
  measureCtx ??= createCanvas(8, 8).getContext('2d');
  return measureCtx;
}

export const nodeMeasurer: TextMeasurer = {
  measure(text, font, sizePx) {
    const g = mctx();
    g.font = fontString(font, sizePx);
    const m = g.measureText(text);
    return { width: m.width, ascent: Math.max(0, m.actualBoundingBoxAscent), descent: Math.max(0, m.actualBoundingBoxDescent) };
  },
};

export interface RenderImages { slots: Record<string, Image>; background: Image | null }

// Background pictures after brightness/contrast, at their own size: adjusted once per publicId + adjust
const adjustedCache = new Map<string, { src: Image; canvas: Canvas }>();
function adjustedBackground(publicId: string, img: Image, adjust: { brightness?: number; contrast?: number } | null): Canvas | Image {
  if (!adjust || ((adjust.brightness ?? 1) === 1 && (adjust.contrast ?? 1) === 1)) return img;
  const key = `${publicId}|${JSON.stringify(adjust)}`;
  const hit = adjustedCache.get(key);
  if (hit && hit.src === img) return hit.canvas;
  const c = createCanvas(img.width, img.height);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, img.width, img.height);
  adjustImage(id.data, img.width, img.height, adjust);
  g.putImageData(id, 0, 0);
  adjustedCache.set(key, { src: img, canvas: c });
  if (adjustedCache.size > 4) adjustedCache.delete(adjustedCache.keys().next().value as string);
  return c;
}

function smooth(g: CanvasRenderingContext2D) {
  g.imageSmoothingEnabled = true;
  (g as unknown as { quality: string }).quality = 'best';
  (g as unknown as { patternQuality: string }).patternQuality = 'best';
}

/** Ink extent of one op on the canvas (text from the real font metrics, including overhang) */
function opBounds(op: DrawOp): Rect | null {
  if (op.op === 'text') {
    const g = mctx();
    g.font = fontString(op.font, op.sizePx);
    const m = g.measureText(op.text);
    const x0 = op.align === 'center' ? op.x - m.width / 2 : op.align === 'left' ? op.x : op.x - m.width;
    const left = Math.min(x0, op.x - m.actualBoundingBoxLeft), right = Math.max(x0 + m.width, op.x + m.actualBoundingBoxRight);
    const asc = Math.max(m.actualBoundingBoxAscent, op.sizePx), desc = Math.max(m.actualBoundingBoxDescent, op.sizePx * 0.3);
    return { x: left, y: op.baseline - asc, w: right - left, h: asc + desc };
  }
  if (op.op === 'line') {
    const hw = op.widthPx / 2;
    const x1 = Math.min(op.x1, op.x2), x2 = Math.max(op.x1, op.x2), y1 = Math.min(op.y1, op.y2), y2 = Math.max(op.y1, op.y2);
    return { x: x1 - hw, y: y1 - hw, w: x2 - x1 + op.widthPx, h: y2 - y1 + op.widthPx };
  }
  if (op.op === 'stroke-rect') {
    const hw = op.widthPx / 2;
    return { x: op.rect.x - hw, y: op.rect.y - hw, w: op.rect.w + op.widthPx, h: op.rect.h + op.widthPx };
  }
  return null;
}

function drawPicture(main: CanvasRenderingContext2D, op: Extract<DrawOp, { op: 'picture' }>, img: Image) {
  const dx = Math.round(op.dest.x), dy = Math.round(op.dest.y);
  const w = Math.max(1, Math.round(op.dest.x + op.dest.w) - dx), h = Math.max(1, Math.round(op.dest.y + op.dest.h) - dy);
  const off = createCanvas(w, h);
  const g = off.getContext('2d');
  smooth(g);
  g.drawImage(img, op.crop.x, op.crop.y, op.crop.w, op.crop.h, 0, 0, w, h);
  if (op.effects.length) {
    const id = g.getImageData(0, 0, w, h);
    const original = new Uint8ClampedArray(id.data);
    let grey: Uint8Array | null = null;
    for (const e of op.effects) {
      if (e.type === 'duotone') grey = applyDuotone(id.data, w, h, e);
      else if (e.type === 'spot_colour') {
        if (!grey) continue; // duotone must run first; a spot colour without it has nothing to colour
        applySpot(id.data, grey, spotMask(original, w, h, e.detect, e.zone), e.black, e.mid ?? null, e.white);
      } else if (e.type === 'vignette') applyVignette(id.data, w, h, e);
    }
    g.putImageData(id, 0, 0);
  }
  main.globalCompositeOperation = op.blend === 'multiply' ? 'multiply' : 'source-over';
  main.drawImage(off, dx, dy);
  main.globalCompositeOperation = 'source-over';
}

function drawPlate(main: CanvasRenderingContext2D, layout: LayoutResult, plate: LayoutResult['plates'][number]) {
  const ops = layout.ops.filter(o => (o.op === 'text' || o.op === 'line' || o.op === 'stroke-rect') && o.plate === plate.key);
  const rects = ops.map(opBounds).filter((r): r is Rect => !!r);
  if (!rects.length) return;
  const PAD = 8;
  const x0 = Math.max(0, Math.floor(Math.min(...rects.map(r => r.x)) - PAD));
  const y0 = Math.max(0, Math.floor(Math.min(...rects.map(r => r.y)) - PAD));
  const x1 = Math.min(layout.canvas.width, Math.ceil(Math.max(...rects.map(r => r.x + r.w)) + PAD));
  const y1 = Math.min(layout.canvas.height, Math.ceil(Math.max(...rects.map(r => r.y + r.h)) + PAD));
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  const c = createCanvas(w, h);
  const g = c.getContext('2d');
  g.translate(-x0, -y0);
  g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff';
  g.textBaseline = 'alphabetic';
  g.lineCap = 'butt';
  for (const op of ops) {
    if (op.op === 'text') {
      g.font = fontString(op.font, op.sizePx);
      g.textAlign = op.align;
      g.fillText(op.text, op.x, op.baseline);
    } else if (op.op === 'line') {
      g.lineWidth = op.widthPx;
      g.beginPath(); g.moveTo(op.x1, op.y1); g.lineTo(op.x2, op.y2); g.stroke();
    } else if (op.op === 'stroke-rect') {
      g.lineWidth = op.widthPx;
      g.strokeRect(op.rect.x, op.rect.y, op.rect.w, op.rect.h);
    }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  const id = g.getImageData(0, 0, w, h);
  if (plate.texture) textureAlpha(id.data, x0, y0, w, h, layout.trim.h, plate.texture);
  const [r, gg, b] = hexToRgb(plate.colour);
  const d = id.data;
  for (let p = 0; p < d.length; p += 4) { d[p] = r; d[p + 1] = gg; d[p + 2] = b; }
  g.putImageData(id, 0, 0);
  main.drawImage(c, x0, y0);
}

export function drawLayout(layout: LayoutResult, images: RenderImages): Canvas {
  ensureCompoundFonts();
  const canvas = createCanvas(layout.canvas.width, layout.canvas.height);
  const g = canvas.getContext('2d');
  smooth(g);
  for (const op of layout.ops) {
    if (op.op === 'fill') { g.fillStyle = op.colour; g.fillRect(op.rect.x, op.rect.y, op.rect.w, op.rect.h); }
    else if (op.op === 'background') {
      if (!images.background) continue;
      const src = adjustedBackground(op.publicId, images.background, op.adjust);
      if (op.crop) g.drawImage(src, op.crop.x, op.crop.y, op.crop.w, op.crop.h, op.rect.x, op.rect.y, op.rect.w, op.rect.h);
      else g.drawImage(src, op.rect.x, op.rect.y, op.rect.w, op.rect.h);
    } else if (op.op === 'picture') {
      const img = images.slots[op.slot];
      if (img) drawPicture(g, op, img);
    }
  }
  for (const plate of layout.plates) drawPlate(g, layout, plate);
  return canvas;
}

/** The spec with the slot sizes (and the background size) of the pictures actually loaded, so crops are in their pixels
 *  (print masters can be larger than the paintings the spec was made with). */
function specForImages(spec: RenderSpec, shape: Shape, images: RenderImages): RenderSpec {
  const slots = spec.slots.map(s => {
    const img = images.slots[s.slot];
    return img && (img.width !== s.width || img.height !== s.height) ? { ...s, width: img.width, height: img.height } : s;
  });
  const l = spec.layouts[shape];
  let layouts = spec.layouts;
  if (l?.background?.kind === 'image' && images.background && (images.background.width !== l.background.width || images.background.height !== l.background.height)) {
    const nl: Layout = { ...l, background: { ...l.background, width: images.background.width, height: images.background.height } };
    layouts = { ...spec.layouts, [shape]: nl };
  }
  return { ...spec, slots, layouts };
}

export function renderToCanvas(spec: RenderSpec, target: RenderTarget, images: RenderImages): { canvas: Canvas; layout: LayoutResult } {
  ensureCompoundFonts();
  const layout = layoutSpec(specForImages(spec, target.shape, images), target, nodeMeasurer);
  return { canvas: drawLayout(layout, images), layout };
}

// Loaded pictures, at most 12, oldest dropped
const imageCache = new Map<string, Image>();
async function load(publicId: string): Promise<Image> {
  const hit = imageCache.get(publicId);
  if (hit) return hit;
  let img: Image;
  if (publicId.startsWith('fixture:')) {
    const dir = process.env.COMPOUND_FIXTURES;
    if (!dir) throw new Error('COMPOUND_FIXTURES is not set');
    img = await loadImage(await fs.readFile(path.join(dir, path.basename(publicId.slice('fixture:'.length)))));
  } else {
    configureCloudinary();
    img = await loadImage(cloudinary.url(publicId, { secure: true, type: 'upload', format: 'png' }));
  }
  imageCache.set(publicId, img);
  if (imageCache.size > 12) imageCache.delete(imageCache.keys().next().value as string);
  return img;
}

/** Drop every decoded picture held for reuse (the print-size render calls this so 4K pictures do not stay in memory) */
export function clearImageCache(): void {
  imageCache.clear();
  adjustedCache.clear();
}

export async function loadSpecImages(spec: RenderSpec, shape: Shape, opts?: { slots?: Record<string, SlotPicture> }): Promise<RenderImages> {
  ensureCompoundFonts();
  const slots: Record<string, Image> = {};
  await Promise.all(spec.slots.map(async s => {
    const pic = opts?.slots?.[s.slot] ?? s;
    slots[s.slot] = await load(pic.publicId);
  }));
  const bg = spec.layouts[shape]?.background;
  const background = bg && bg.kind === 'image' && bg.publicId ? await load(bg.publicId) : null;
  return { slots, background };
}

export function encodeCanvas(canvas: Canvas, kind: 'store' | 'print' | 'preview'): Buffer {
  if (kind === 'print') return canvas.toBuffer('image/jpeg', { quality: 0.95, chromaSubsampling: false });
  return canvas.toBuffer('image/jpeg', { quality: kind === 'store' ? 0.92 : 0.85 });
}
