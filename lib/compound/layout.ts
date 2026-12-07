/** Compound designs: the layout engine. Turns a RenderSpec into positioned draw operations. Pure and client-safe:
 *  the text measurer is passed in, so tests use a fake one and the renderer uses real fonts. Never throws on a bad spec. */
import { applyCase, fillContent } from './values';
import {
  SHAPE_ASPECT, SMALLEST_PRINT_HEIGHT_CM,
  type BorderDef, type ColourRef, type FontKey, type Layout, type PictureCell, type PictureEffect, type PictureLayer, type Problem,
  type RenderSpec, type RowItem, type Shape, type SlotPicture, type StackLayer, type TextItem, type TextureDef,
} from './types';

export interface TextMetrics { width: number; ascent: number; descent: number }
export interface TextMeasurer { measure(text: string, font: FontKey, sizePx: number): TextMetrics }
export interface RenderTarget { shape: Shape; width: number; height: number; bleed?: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Plate { key: string; colour: string; texture: TextureDef | null }
export type DrawOp =
  | { op: 'fill'; rect: Rect; colour: string }
  | { op: 'background'; publicId: string; rect: Rect; crop: Rect | null; adjust: { brightness?: number; contrast?: number } | null }
  | { op: 'picture'; id: string; slot: string; dest: Rect; crop: Rect; effects: PictureEffect[]; blend: 'normal' | 'multiply' }
  | { op: 'text'; id: string; plate: string; text: string; font: FontKey; sizePx: number; x: number; baseline: number; align: 'center' | 'left' | 'right' }
  | { op: 'line'; id: string; plate: string; x1: number; y1: number; x2: number; y2: number; widthPx: number }
  | { op: 'stroke-rect'; id: string; plate: string; rect: Rect; widthPx: number };
export type PlaceKind = 'picture' | 'stack' | 'text' | 'rule' | 'cell-picture';
/** Where a layer or item was drawn (rect) and the frame its fractions (box, nudge, sizes) are measured against */
export interface Place { kind: PlaceKind; rect: Rect; frame: Rect }
export interface EditorGeometry { canvas: { width: number; height: number }; trim: Rect; content: Rect; safe: Rect; places: Record<string, Place> }
export interface LayoutResult {
  canvas: { width: number; height: number }; trim: Rect; content: Rect;
  ops: DrawOp[]; plates: Plate[]; inkBoxes: Record<string, Rect>; problems: Problem[];
  places: Record<string, Place>; safe: Rect;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const roundRect = (r: Rect): Rect => ({ x: r1(r.x), y: r1(r.y), w: r1(r.w), h: r1(r.h) });
/** What the editor needs from a layout, every number rounded to one decimal place. Does not change `r`. */
export function editorGeometry(r: LayoutResult): EditorGeometry {
  const places: Record<string, Place> = {};
  for (const k of Object.keys(r.places)) places[k] = { kind: r.places[k].kind, rect: roundRect(r.places[k].rect), frame: roundRect(r.places[k].frame) };
  return { canvas: { width: r1(r.canvas.width), height: r1(r.canvas.height) }, trim: roundRect(r.trim), content: roundRect(r.content), safe: roundRect(r.safe), places };
}

export function shapeCanvas(shape: Shape, longPx: number): { width: number; height: number } {
  const a = SHAPE_ASPECT[shape];
  return a <= 1 ? { width: Math.round(longPx * a), height: longPx } : { width: longPx, height: Math.round(longPx / a) };
}

/** Smallest letter size in pixels on the trim of `target`, given the template's minimum in points on the smallest print */
export function minPxFor(minPt: number, target: RenderTarget): number {
  return target.height / (SMALLEST_PRINT_HEIGHT_CM[target.shape] / 2.54) * minPt / 72;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** The largest source rectangle with the aspect of the destination, positioned by focus (PIL ImageOps.fit) */
function coverCrop(srcW: number, srcH: number, destAspect: number, focus?: { x: number; y: number }): Rect {
  const a = destAspect > 0 && Number.isFinite(destAspect) ? destAspect : 1;
  let cw: number, ch: number;
  if (srcW / srcH > a) { ch = srcH; cw = srcH * a; } else { cw = srcW; ch = srcW / a; }
  const fx = focus?.x ?? 0.5, fy = focus?.y ?? 0.5;
  return { x: (srcW - cw) * fx, y: (srcH - ch) * fy, w: cw, h: ch };
}

function unionRect(rs: Rect[]): Rect {
  const x1 = Math.min(...rs.map(r => r.x)), y1 = Math.min(...rs.map(r => r.y));
  const x2 = Math.max(...rs.map(r => r.x + r.w)), y2 = Math.max(...rs.map(r => r.y + r.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Fitted text: lines at a final size */
interface TextFit { lines: string[]; size: number; lh: number; metrics: TextMetrics[]; height: number; asc0: number; descLast: number; widest: number }

function wordsOf(t: string) { return t.split(' ').filter(Boolean); }

function greedyWrap(text: string, font: FontKey, size: number, maxW: number, m: TextMeasurer): string[] {
  const words = wordsOf(text);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (cur && m.measure(cand, font, size).width > maxW) { lines.push(cur); cur = w; } else cur = cand;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [text];
}

function balancedTwo(text: string, font: FontKey, size: number, m: TextMeasurer): string[] {
  const words = wordsOf(text);
  if (words.length < 2) return [text];
  let best: string[] = [text], bestW = Infinity;
  for (let k = 1; k < words.length; k++) {
    const a = words.slice(0, k).join(' '), b = words.slice(k).join(' ');
    const w = Math.max(m.measure(a, font, size).width, m.measure(b, font, size).width);
    if (w < bestW) { bestW = w; best = [a, b]; }
  }
  return best;
}

function fitText(item: TextItem, text: string, maxW: number, maxSize: number, m: TextMeasurer): TextFit {
  const lim = item.lines ?? { max: 1, wrap: false };
  const gap = item.lineGap ?? 0.15;
  let size = Math.max(1, Math.floor(maxSize));
  const wrapFor = (s: number): string[] => {
    if (lim.clip) return greedyWrap(text, item.font, s, maxW, m);
    if (lim.max === 1 || !lim.wrap) return [text];
    if (lim.max === 2) return balancedTwo(text, item.font, s, m);
    return greedyWrap(text, item.font, s, maxW, m);
  };
  const widest = (ls: string[], s: number) => Math.max(...ls.map(l => m.measure(l, item.font, s).width));
  let lines = wrapFor(size);
  if (!lim.clip) {
    for (let i = 0; i < 60; i++) {
      const w = widest(lines, size);
      const tooMany = lines.length > lim.max;
      if (!tooMany && w <= maxW) break;
      if (size <= 1) break;
      size = tooMany ? Math.max(1, Math.floor(size * 0.95)) : Math.max(1, Math.min(size - 1, Math.floor(size * maxW / w)));
      lines = wrapFor(size);
    }
  }
  const metrics = lines.map(l => m.measure(l, item.font, size));
  const lh = size * (1 + gap);
  const asc0 = metrics[0].ascent, descLast = metrics[metrics.length - 1].descent;
  return { lines, size, lh, metrics, height: asc0 + (lines.length - 1) * lh + descLast, asc0, descLast, widest: Math.max(...metrics.map(x => x.width)) };
}

export function layoutSpec(spec: RenderSpec, target: RenderTarget, m: TextMeasurer): LayoutResult {
  const problems: Problem[] = [];
  const bleed = target.bleed ?? 0;
  const cw = target.width + 2 * bleed, ch = target.height + 2 * bleed;
  const canvasRect: Rect = { x: 0, y: 0, w: cw, h: ch };
  const trim: Rect = { x: bleed, y: bleed, w: target.width, h: target.height };
  let content: Rect = trim;
  const result: LayoutResult = { canvas: { width: cw, height: ch }, trim, content, ops: [], plates: [], inkBoxes: {}, problems, places: {}, safe: trim };
  const layout: Layout | undefined = spec.layouts?.[target.shape];
  if (!layout) { problems.push({ code: 'bad_definition', message: `The design has no ${target.shape} layout` }); return result; }

  const badColours = new Set<string>();
  const colourOf = (ref: ColourRef | undefined): string => {
    if (typeof ref === 'string') {
      if (HEX.test(ref)) return ref.toLowerCase();
      const c = spec.colours?.[ref];
      if (typeof c === 'string' && HEX.test(c)) return c.toLowerCase();
    }
    const k = String(ref);
    if (!badColours.has(k)) { badColours.add(k); problems.push({ code: 'bad_definition', message: `Colour "${k}" is not defined` }); }
    return '#000000';
  };
  const resolveEffects = (es?: PictureEffect[]): PictureEffect[] => (es ?? []).map(e => {
    if (e.type === 'vignette') return { ...e };
    const out: PictureEffect = { ...e, black: colourOf(e.black), white: colourOf(e.white) } as PictureEffect;
    if ('mid' in e && e.mid !== undefined) (out as { mid?: string }).mid = colourOf(e.mid);
    if (e.type === 'spot_colour' && e.detect.method === 'key') (out as typeof e).detect = { ...e.detect, colour: e.detect.colour.toLowerCase() };
    return out;
  });

  const bgOps: DrawOp[] = [];
  const picOps: DrawOp[] = [];
  const inkOps: DrawOp[] = [];
  const plates: Plate[] = [];
  const plateFor = (colour: string, texture?: TextureDef): string => {
    const key = `${colour}|${texture?.type ?? 'none'}|${texture?.seed ?? 0}`;
    if (!plates.some(p => p.key === key)) plates.push({ key, colour, texture: texture ? { type: texture.type, seed: texture.seed ?? 0 } : null });
    return key;
  };
  const inkBoxes: Record<string, Rect> = {};
  const safeChecks: Array<{ id: string; rect: Rect }> = [];

  // 2. background
  const bg = layout.background;
  if (bg && bg.kind === 'colour') bgOps.push({ op: 'fill', rect: canvasRect, colour: colourOf(bg.colour) });
  else if (bg && bg.kind === 'image') {
    const adjust = bg.adjust ? { ...bg.adjust } : null;
    let crop: Rect | null = null;
    if (bg.fit === 'cover') crop = coverCrop(bg.width, bg.height, cw / ch);
    if (!bg.publicId) problems.push({ code: 'bad_definition', message: 'No background picture yet' });
    else bgOps.push({ op: 'background', publicId: bg.publicId, rect: canvasRect, crop, adjust });
    if (bg.contentBox) {
      const cb = bg.contentBox;
      if (crop) {
        const sx = (v: number) => (v * bg.width - crop!.x) / crop!.w * cw;
        const sy = (v: number) => (v * bg.height - crop!.y) / crop!.h * ch;
        content = { x: sx(cb.x), y: sy(cb.y), w: cb.w * bg.width / crop.w * cw, h: cb.h * bg.height / crop.h * ch };
      } else content = { x: cb.x * cw, y: cb.y * ch, w: cb.w * cw, h: cb.h * ch };
    }
  }
  result.content = content;

  const slotFrames: Record<string, Rect> = {};
  const slotOf = (id: string): SlotPicture | undefined => spec.slots.find(s => s.slot === id);
  const pushBorder = (id: string, dest: Rect, b: BorderDef) => {
    const widthPx = Math.max(3, Math.round(b.width * cw));
    const grow = b.offset * widthPx;
    const rect: Rect = { x: dest.x - grow, y: dest.y - grow, w: dest.w + 2 * grow, h: dest.h + 2 * grow };
    const plate = plateFor(colourOf(b.colour), b.texture);
    inkOps.push({ op: 'stroke-rect', id: `${id}_border`, plate, rect, widthPx });
    const ink: Rect = { x: rect.x - widthPx / 2, y: rect.y - widthPx / 2, w: rect.w + widthPx, h: rect.h + widthPx };
    inkBoxes[`${id}_border`] = ink;
    safeChecks.push({ id: `${id}_border`, rect: ink });
  };

  const frameOf = (ref: string, id: string): Rect | null => {
    if (ref === 'canvas') return trim;
    if (ref === 'content') return content;
    if (ref.startsWith('slot:')) {
      const f = slotFrames[ref.slice(5)];
      if (f) return f;
    }
    problems.push({ code: 'bad_definition', itemId: id, message: `"${id}" uses the frame "${ref}", which is not available` });
    return null;
  };

  // 3. layers
  for (const layer of layout.layers) {
    if (layer.type === 'picture') {
      const pl = layer as PictureLayer;
      const src = slotOf(pl.slot);
      if (!src) { problems.push({ code: 'missing_slot', itemId: pl.id, message: `No picture for slot "${pl.slot}"` }); continue; }
      let dest: Rect;
      let frameUsed: Rect | null = null;
      if (pl.bleed) dest = canvasRect;
      else {
        const F = pl.frame ? frameOf(pl.frame, pl.id) : null;
        frameUsed = F;
        if (!F || !pl.box) { if (!pl.box) problems.push({ code: 'bad_definition', itemId: pl.id, message: `"${pl.id}" has no box` }); continue; }
        dest = { x: F.x + pl.box.x * F.w, y: F.y + pl.box.y * F.h, w: pl.box.w * F.w, h: pl.box.h * F.h };
      }
      const crop = coverCrop(src.width, src.height, dest.w / dest.h, pl.focus);
      const s = dest.w / crop.w;
      slotFrames[pl.slot] = { x: dest.x - crop.x * s, y: dest.y - crop.y * s, w: src.width * s, h: src.height * s };
      picOps.push({ op: 'picture', id: pl.id, slot: pl.slot, dest, crop, effects: resolveEffects(pl.effects), blend: pl.blend ?? 'normal' });
      result.places[pl.id] = { kind: 'picture', rect: dest, frame: pl.bleed ? canvasRect : frameUsed! };
      if (pl.border) pushBorder(pl.id, dest, pl.border);
      continue;
    }
    if (layer.type !== 'stack') continue;
    layoutStack(layer as StackLayer);
  }

  function layoutStack(st: StackLayer) {
    const F = frameOf(st.frame, st.id);
    if (!F) return;
    const B: Rect = { x: F.x + st.box.x * F.w, y: F.y + st.box.y * F.h, w: st.box.w * F.w, h: st.box.h * F.h };
    result.places[st.id] = { kind: 'stack', rect: B, frame: F };

    const fillText = (t: TextItem): string => {
      const f = fillContent(t.content, spec.values);
      for (const k of f.unknown) problems.push({ code: 'unknown_variable', itemId: t.id, message: `"${t.id}" uses {${k}}, which has no value` });
      return applyCase(f.text, t.case);
    };
    const fit = (t: TextItem, text: string, maxW: number): TextFit => {
      const f = fitText(t, text, maxW, t.size.max * F.h, m);
      const minPx = minPxFor(t.size.minPt, target);
      if (f.size < minPx) problems.push({ code: 'too_small', itemId: t.id, message: `"${t.id}" would be ${f.size}px; the smallest allowed is ${Math.ceil(minPx)}px` });
      return f;
    };

    type CellM = { cell: PictureCell | TextItem; cw: number; text?: string; fit?: TextFit };
    type Placed =
      | { kind: 'text'; item: TextItem; fit: TextFit; maxW: number; h: number; gap: number }
      | { kind: 'rule'; item: import('./types').RuleItem; h: number; gap: number }
      | { kind: 'spacer'; item: import('./types').SpacerItem; h: number; gap: number }
      | { kind: 'row'; item: RowItem; cells: CellM[]; flex: boolean; h: number; gap: number; maxAsc: number };

    const placed: Placed[] = [];
    for (const item of st.items) {
      if (item.type === 'text') {
        const text = fillText(item);
        if (!text) continue;
        const maxW = item.width * B.w;
        const f = fit(item, text, maxW);
        placed.push({ kind: 'text', item, fit: f, maxW, h: f.height, gap: (item.gapAfter ?? 0) * F.h });
      } else if (item.type === 'rule') {
        placed.push({ kind: 'rule', item, h: Math.max(3, Math.round(item.thickness * F.h)), gap: (item.gapAfter ?? 0) * F.h });
      } else if (item.type === 'spacer') {
        placed.push({ kind: 'spacer', item, h: item.height * F.h, gap: 0 });
      } else if (item.type === 'row') {
        const flex = item.cells.some(c => c.type === 'picture');
        const cells: CellM[] = [];
        for (const cell of item.cells) {
          const cwid = cell.width * B.w;
          if (cell.type === 'text') {
            const text = fillText(cell);
            if (!text) { cells.push({ cell, cw: cwid }); continue; }
            cells.push({ cell, cw: cwid, text, fit: fit(cell, text, cwid) });
          } else cells.push({ cell, cw: cwid });
        }
        let h = 0, maxAsc = 0;
        if (!flex) {
          const drawn = cells.filter(c => c.fit);
          if (drawn.length === 0) continue;
          maxAsc = Math.max(...drawn.map(c => c.fit!.asc0));
          h = maxAsc + Math.max(...drawn.map(c => (c.fit!.lines.length - 1) * c.fit!.lh + c.fit!.descLast));
        }
        placed.push({ kind: 'row', item, cells, flex, h, gap: (item.gapAfter ?? 0) * F.h, maxAsc });
      }
    }

    // 5. heights
    let fixed = 0;
    placed.forEach((p, i) => { if (!(p.kind === 'row' && p.flex)) fixed += p.h; if (i < placed.length - 1) fixed += p.gap; });
    const flexRow = placed.find(p => p.kind === 'row' && p.flex) as Extract<Placed, { kind: 'row' }> | undefined;
    let picH = 0;
    if (flexRow) {
      const pics = flexRow.cells.filter(c => c.cell.type === 'picture');
      const nominalH = Math.min(...pics.map(c => c.cw / (c.cell as PictureCell).aspect));
      picH = Math.min(nominalH, B.h - fixed);
      const minH = Math.max(...pics.map(c => ((c.cell as PictureCell).minHeight ?? 0) * F.h));
      if (picH < minH || picH <= 0) {
        problems.push({ code: 'no_room', itemId: flexRow.item.id, message: `"${flexRow.item.id}" does not fit: only ${Math.max(0, Math.round(picH))}px left for the pictures` });
        picH = Math.max(minH, 1);
      }
    } else if (fixed > B.h) {
      problems.push({ code: 'no_room', itemId: st.id, message: `"${st.id}" is taller than its box` });
    }

    // 6. placement
    const total = fixed + picH;
    let y = st.valign === 'center' ? B.y + (B.h - total) / 2 : B.y;

    const emitText = (id: string, t: TextItem, f: TextFit, colLeft: number, colW: number, top: number, maxBottom?: number): Rect[] => {
      const align = t.align ?? 'center';
      const ax = align === 'center' ? colLeft + colW / 2 : align === 'left' ? colLeft : colLeft + colW;
      const plate = plateFor(colourOf(t.colour), t.texture);
      const boxes: Rect[] = [];
      const dx = (t.nudge?.x ?? 0) * F.w, dy = (t.nudge?.y ?? 0) * F.h;
      f.lines.forEach((line, i) => {
        const mt = f.metrics[i];
        const baseline = top + f.asc0 + i * f.lh;
        if (maxBottom !== undefined && baseline + mt.descent > maxBottom + 1e-6) return;
        const x0 = align === 'center' ? ax - mt.width / 2 : align === 'left' ? ax : ax - mt.width;
        inkOps.push({ op: 'text', id, plate, text: line, font: t.font, sizePx: f.size, x: ax + dx, baseline: baseline + dy, align });
        boxes.push({ x: x0 + dx, y: baseline + dy - mt.ascent, w: mt.width, h: mt.ascent + mt.descent });
      });
      if (boxes.length) { const u = unionRect(boxes); inkBoxes[id] = u; safeChecks.push({ id, rect: u }); result.places[id] = { kind: 'text', rect: u, frame: F }; }
      return boxes;
    };

    placed.forEach((p) => {
      if (p.kind === 'text') {
        const colLeft = B.x + (B.w - p.maxW) / 2;
        emitText(p.item.id, p.item, p.fit, colLeft, p.maxW, y);
      } else if (p.kind === 'rule') {
        const len = p.item.width * B.w;
        const x1 = B.x + (B.w - len) / 2;
        const plate = plateFor(colourOf(p.item.colour), p.item.texture);
        const dx = (p.item.nudge?.x ?? 0) * F.w, dy = (p.item.nudge?.y ?? 0) * F.h;
        inkOps.push({ op: 'line', id: p.item.id, plate, x1: x1 + dx, y1: y + p.h / 2 + dy, x2: x1 + len + dx, y2: y + p.h / 2 + dy, widthPx: p.h });
        const ink: Rect = { x: x1 + dx, y: y + dy, w: len, h: p.h };
        inkBoxes[p.item.id] = ink; safeChecks.push({ id: p.item.id, rect: ink });
        result.places[p.item.id] = { kind: 'rule', rect: ink, frame: F };
      } else if (p.kind === 'row') {
        const gapPx = p.item.gap * B.w;
        const totalW = p.cells.reduce((a, c) => a + c.cw, 0) + gapPx * (p.cells.length - 1);
        let cx = B.x + (B.w - totalW) / 2;
        for (const c of p.cells) {
          const centre = cx + c.cw / 2;
          cx += c.cw + gapPx;
          if (c.cell.type === 'picture') {
            const pc = c.cell;
            const src = slotOf(pc.slot);
            if (!src) { problems.push({ code: 'missing_slot', itemId: pc.id, message: `No picture for slot "${pc.slot}"` }); continue; }
            const h = picH, w = h * pc.aspect;
            const dx = (pc.nudge?.x ?? 0) * F.w, dy = (pc.nudge?.y ?? 0) * F.h;
            const dest: Rect = { x: centre - w / 2 + dx, y: y + dy, w, h };
            const crop = coverCrop(src.width, src.height, w / h, pc.focus);
            picOps.push({ op: 'picture', id: pc.id, slot: pc.slot, dest, crop, effects: resolveEffects(pc.effects), blend: pc.blend ?? 'normal' });
            result.places[pc.id] = { kind: 'cell-picture', rect: dest, frame: F };
            if (pc.border) pushBorder(pc.id, dest, pc.border);
            else if (pc.nudge) safeChecks.push({ id: pc.id, rect: dest }); // a moved picture with no border is still checked against the safe area
          } else if (c.fit && c.text) {
            const t = c.cell, f = c.fit;
            const top = p.flex ? y : y + p.maxAsc - f.asc0;
            const clip = !!t.lines?.clip;
            if (p.flex && !clip && f.height > picH + 0.5) problems.push({ code: 'no_room', itemId: t.id, message: `"${t.id}" is taller than the pictures beside it` });
            emitText(t.id, t, f, centre - c.cw / 2, c.cw, top, p.flex && clip ? y + picH : undefined);
          }
        }
      }
      const advance = p.kind === 'row' && p.flex ? picH : p.h;
      y += advance + p.gap;
    });
  }

  // 7. safe area
  const sf = layout.safe;
  const safeRect: Rect = {
    x: trim.x + sf.left * trim.w, y: trim.y + sf.top * trim.h,
    w: trim.w * (1 - sf.left - sf.right), h: trim.h * (1 - sf.top - sf.bottom),
  };
  result.safe = safeRect;
  const reported = new Set<string>();
  for (const sc of safeChecks) {
    const r = sc.rect;
    const out = r.x < safeRect.x - 0.5 || r.y < safeRect.y - 0.5 || r.x + r.w > safeRect.x + safeRect.w + 0.5 || r.y + r.h > safeRect.y + safeRect.h + 0.5;
    if (out && !reported.has(sc.id)) {
      reported.add(sc.id);
      problems.push({ code: 'outside_safe_area', itemId: sc.id, message: `"${sc.id}" reaches outside the safe area` });
    }
  }

  result.ops = [...bgOps, ...picOps, ...inkOps];
  result.plates = plates;
  result.inkBoxes = inkBoxes;
  return result;
}
