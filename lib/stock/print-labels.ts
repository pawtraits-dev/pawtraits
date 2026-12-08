/**
 * Print labels for trade-printed stall stock and customer rear labels (server only): one small frosted
 * label per print, on the CL2163 sheet: A4, 3 across × 7 down, 63.5 × 38.1 mm each, 15.15 mm top margin,
 * 7.75 mm left margin, 2 mm gap between columns, no gap between rows, 1.5 mm corners. Everything is black
 * ink, for legibility. Everything is drawn at least 2.8 mm inside each label.
 *
 *   ┌───────────────────────────────────┐
 *   │ [thumb] PAWTRAITS        ┌──────┐ │   stall labels: thumbnail and QR share a height (22.5 mm)
 *   │ [     ] Labrador         │  QR  │ │   breed, bold, up to 3 lines
 *   │ [     ] (M) 20×30 cm     └──────┘ │   size code in an outline, then the dimensions
 *   │ Scan to purchase, or Pawsonalise… │   call to action, one line
 *   └───────────────────────────────────┘
 *
 * Rear labels (brand: true) start with the brand mark (the logo paw and the word Pawtraits, purple) across the
 * top; the thumbnail, the design's name, "Made for <pet>" and the size sit below it, left of the QR; the call to
 * action at the bottom always prints the referral code in full.
 *
 * The QR is the stall sticker link (/S/<ref><size>[/<stall>]): buy this print at the stall price, or
 * put your own pet in it. QR codes are vectors.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { PDFDocument, LineCapStyle, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { qrMatrix } from '@/lib/qr/render';

export interface LabelSheetLayout {
  pageWidthMm: number; pageHeightMm: number;
  columns: number; rows: number;
  labelWidthMm: number; labelHeightMm: number;
  marginLeftMm: number; marginTopMm: number;
  gapXMm: number; gapYMm: number;
  cornerRadiusMm: number;
}

/** The earlier sheet: A4, 21 labels, 3 across × 7 down, 15 mm strip top and bottom, no gaps: 70 × 38.14 mm each. Not used now. */
export const A4_21: LabelSheetLayout = {
  pageWidthMm: 210, pageHeightMm: 297,
  columns: 3, rows: 7,
  labelWidthMm: 210 / 3, labelHeightMm: (297 - 2 * 15) / 7,
  marginLeftMm: 0, marginTopMm: 15,
  gapXMm: 0, gapYMm: 0,
  cornerRadiusMm: 0,
};

/** CL2163, measured from the supplier template: 63.5 × 38.1 mm, margins 15.15 top / 7.75 left, 2 mm gap across, 1.5 mm corners */
export const CL2163: LabelSheetLayout = {
  pageWidthMm: 210, pageHeightMm: 297,
  columns: 3, rows: 7,
  labelWidthMm: 63.5, labelHeightMm: 38.1,
  marginLeftMm: 7.75, marginTopMm: 15.15,
  gapXMm: 2, gapYMm: 0,
  cornerRadiusMm: 1.5,
};

export interface PrintLabel {
  title: string;           // the print's name: drawn bold under the kicker when `breed` is empty (rear labels)
  breed?: string | null;   // stall-stock labels: the breed name, drawn bold under the kicker
  sizeCode: string;        // S / M / L / XL; empty = no outlined box, the size text starts at the column's left
  sizeText: string;        // "20×30 cm"
  qrUrl: string;
  thumbnailKey?: string | null;
  kicker?: string;         // stall labels: replaces the "PAWTRAITS" line
  ref?: string;            // item reference at the bottom right (stall labels only; rear labels carry none)
  cta?: string;            // this label's call to action; overrides the sheet-wide one
  ctaMaxLines?: 1 | 2;     // 1 (default): one line, shrunk to fit, never wrapped; 2: rear labels
  brand?: boolean;         // rear labels: the brand mark (logo paw + wordmark) as the top line; the layout below it follows rear-label rules
  petLine?: string;        // rear labels: "Made for Biscuit" (already checked); absent when no real pet name is known
  ctaCode?: string;        // rear labels: the referral code at the end of `cta`; always printed in full, in bold
}

/** One address label for a posted parcel: lines[0] is the name (bold), the rest are address lines; the postcode is drawn bold on its own line, then the country (empty for the UK). */
export interface AddressLabel {
  lines: string[];
  postcode: string;
  country?: string;
  ref?: string;            // small, bottom right: the order reference, so the parcel matches its packing slip
}

export interface AddressLabelOptions {
  layout?: LabelSheetLayout;
  startPosition?: number;
  showGuides?: boolean;
}

export interface LabelOptions {
  layout?: LabelSheetLayout;
  startPosition?: number;  // 1-based, to finish a part-used sheet
  showGuides?: boolean;    // label outlines, for a test print on plain paper
  cta?: string;
  thumbnails?: Map<string, Uint8Array>;
}

const MM = 72 / 25.4;
const mm = (v: number) => v * MM;
const BLACK = rgb(0, 0, 0);
const GUIDE = rgb(0.2, 0.65, 0.9);
export const STALL_CTA = 'Scan to purchase, or Pawsonalise with your own pet';

let fontBytes: { bold: Buffer; semi: Buffer } | null = null;
function fonts() {
  const dir = path.join(process.cwd(), 'lib', 'fonts');
  fontBytes ??= {
    bold: readFileSync(path.join(dir, 'LeagueSpartan_700Bold.ttf')),
    semi: readFileSync(path.join(dir, 'LeagueSpartan_600SemiBold.ttf')),
  };
  return fontBytes;
}

// The brand's own font (the site's nav wordmark): embedded only on sheets that carry the brand mark, so stall sheets are unchanged
let brandFontBytes: Buffer | null = null;
const NO_LIGATURES = { features: { liga: false, dlig: false, clig: false, calt: false, rlig: false } } as any;
async function embedBrandFont(pdf: PDFDocument): Promise<PDFFont> {
  brandFontBytes ??= readFileSync(path.join(process.cwd(), 'lib', 'fonts', 'LifeSavers_700Bold.ttf'));
  return pdf.embedFont(brandFontBytes, { subset: false, ...NO_LIGATURES });
}

export async function generatePrintLabels(labels: PrintLabel[], opts: LabelOptions = {}): Promise<Uint8Array> {
  const layout = opts.layout ?? CL2163;
  const perPage = layout.columns * layout.rows;
  const start = Math.min(Math.max(1, Math.floor(opts.startPosition ?? 1)), perPage) - 1;
  const cta = opts.cta ?? STALL_CTA;

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle('Pawtraits print labels');
  pdf.setCreator('Pawtraits admin');
  const f = fonts();
  // No ligatures: pdf-lib + fontkit leave a gap after tt / ff / ll ("Kitt en")
  const noLig = { features: { liga: false, dlig: false, clig: false, calt: false, rlig: false } } as any;
  const bold = await pdf.embedFont(f.bold, { subset: true, ...noLig });
  const semi = await pdf.embedFont(f.semi, { subset: true, ...noLig });
  const brand = labels.some(l => l.brand) ? await embedBrandFont(pdf) : null;

  const thumbs = new Map<string, PDFImage>();
  for (const [key, bytes] of Array.from(opts.thumbnails?.entries() ?? [])) {
    try { thumbs.set(key, bytes[0] === 0x89 ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes)); } catch { /* label without thumbnail */ }
  }

  placeOnSheet(pdf, layout, start, labels.length, (page, box, i) => {
    const label = labels[i];
    drawLabel(page, label, box,
      { bold, semi, brand, cta: label.cta ?? cta, guides: !!opts.showGuides, thumb: label.thumbnailKey ? thumbs.get(label.thumbnailKey) ?? null : null });
  });
  return pdf.save();
}

/** One row of the combined sheet: the parcel's address label, then two copies of one print's rear label */
export interface CombinedLabelRow {
  address: AddressLabel;
  rear: PrintLabel;
}

export interface CombinedLabelOptions {
  layout?: LabelSheetLayout;
  startRow?: number;       // 1-based row on the first sheet (1–7); later sheets start at row 1
  showGuides?: boolean;
  thumbnails?: Map<string, Uint8Array>;
}

/**
 * Combined sheet (CL2163): every row starts in column 1 with the address label, then the print's rear label twice.
 * Each label is drawn by the same functions as on the separate address and rear sheets.
 */
export async function generateCombinedLabels(rows: CombinedLabelRow[], opts: CombinedLabelOptions = {}): Promise<Uint8Array> {
  const layout = opts.layout ?? CL2163;
  const startRow = Math.min(Math.max(1, Math.floor(opts.startRow ?? 1)), layout.rows) - 1;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle('Pawtraits labels');
  pdf.setCreator('Pawtraits admin');
  const f = fonts();
  const noLig = { features: { liga: false, dlig: false, clig: false, calt: false, rlig: false } } as any;
  const bold = await pdf.embedFont(f.bold, { subset: true, ...noLig });
  const semi = await pdf.embedFont(f.semi, { subset: true, ...noLig });
  const brand = await embedBrandFont(pdf);
  const thumbs = new Map<string, PDFImage>();
  for (const [key, bytes] of Array.from(opts.thumbnails?.entries() ?? [])) {
    try { thumbs.set(key, bytes[0] === 0x89 ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes)); } catch { /* label without thumbnail */ }
  }
  // Slots run along each row: column 1 is the address, columns 2 and 3 the rear label (this needs 3 columns)
  placeOnSheet(pdf, layout, startRow * layout.columns, rows.length * layout.columns, (page, box, i) => {
    const row = rows[Math.floor(i / layout.columns)];
    if (i % layout.columns === 0) {
      if (opts.showGuides) roundRect(page, box.x, box.yTop, box.w, box.h, box.r, box.pageH);
      drawAddress(page, row.address, box, bold, semi, brand);
    } else {
      drawLabel(page, row.rear, box,
        { bold, semi, brand, cta: row.rear.cta ?? STALL_CTA, guides: !!opts.showGuides, thumb: row.rear.thumbnailKey ? thumbs.get(row.rear.thumbnailKey) ?? null : null });
    }
  });
  return pdf.save();
}

/** Walks the label slots from `start` (0-based), adding a page at each new sheet; an empty run still gives one blank page */
function placeOnSheet(pdf: PDFDocument, layout: LabelSheetLayout, start: number, count: number, draw: (page: PDFPage, box: Box, i: number) => void) {
  const perPage = layout.columns * layout.rows;
  let page: PDFPage | null = null;
  for (let i = 0; i < count; i++) {
    const pos = (start + i) % perPage;
    if (!page || pos === 0) page = pdf.addPage([mm(layout.pageWidthMm), mm(layout.pageHeightMm)]);
    const col = pos % layout.columns, row = Math.floor(pos / layout.columns);
    const x = layout.marginLeftMm + col * (layout.labelWidthMm + layout.gapXMm);
    const yTop = layout.marginTopMm + row * (layout.labelHeightMm + layout.gapYMm);
    draw(page, { x, yTop, w: layout.labelWidthMm, h: layout.labelHeightMm, pageH: layout.pageHeightMm, r: layout.cornerRadiusMm }, i);
  }
  if (!count) pdf.addPage([mm(layout.pageWidthMm), mm(layout.pageHeightMm)]);
}

/** Address labels on the same sheet (CL2163): the brand mark, the name, the address, the postcode in bold. */
export async function generateAddressLabels(labels: AddressLabel[], opts: AddressLabelOptions = {}): Promise<Uint8Array> {
  const layout = opts.layout ?? CL2163;
  const perPage = layout.columns * layout.rows;
  const start = Math.min(Math.max(1, Math.floor(opts.startPosition ?? 1)), perPage) - 1;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle('Pawtraits address labels');
  pdf.setCreator('Pawtraits admin');
  const f = fonts();
  const noLig = { features: { liga: false, dlig: false, clig: false, calt: false, rlig: false } } as any;
  const bold = await pdf.embedFont(f.bold, { subset: true, ...noLig });
  const semi = await pdf.embedFont(f.semi, { subset: true, ...noLig });
  const brand = await embedBrandFont(pdf);
  placeOnSheet(pdf, layout, start, labels.length, (page, box, i) => {
    if (opts.showGuides) roundRect(page, box.x, box.yTop, box.w, box.h, box.r, box.pageH);
    drawAddress(page, labels[i], box, bold, semi, brand);
  });
  return pdf.save();
}

interface Box { x: number; yTop: number; w: number; h: number; pageH: number; r: number }

const cap = (f: PDFFont, s: number) => (f.heightAtSize(s, { descender: false }) / MM) * 0.82;

/** Real capital-letter height in mm per point of font size (League Spartan caps are 0.7 em; `cap` above is a layout estimate that runs taller) */
const capPerPt = (_f: PDFFont) => 0.7 / MM;

// ---------------------------------------------------------------------------------------------
// Brand mark: the site's logo paw (public/assets/logos/paw-svgrepo-200x200-purple.svg, drawn from its own
// paths) and the word Pawtraits in the nav's font (Life Savers Bold)

export const BRAND_PURPLE = rgb(0x6B / 255, 0x46 / 255, 0xC1 / 255);
const BRAND_RIM = rgb(0xCC / 255, 0xCC / 255, 0xCC / 255);
/** The logo's paths on its 100 × 100 viewBox (the file turns them 180° in a group; drawBrandMark does the same) */
const LOGO_PATHS = [
  'M34.848,40.708c0-5.6-4.542-10.141-10.143-10.141c-5.601,0-10.141,4.541-10.141,10.141c0,5.604,4.539,10.143,10.141,10.143 C30.307,50.851,34.848,46.312,34.848,40.708z',
  'M75.293,32.548c-5.6,0-10.141,4.541-10.141,10.141c0,5.604,4.541,10.141,10.141,10.141c5.601,0,10.142-4.537,10.142-10.141 C85.435,37.089,80.895,32.548,75.293,32.548z',
  'M66.082,53.978c-0.705-0.869-1.703-1.875-2.849-2.93c-3.058-3.963-7.841-6.527-13.233-6.527 c-4.799,0-9.113,2.032-12.162,5.27c-1.732,1.507-3.272,2.978-4.252,4.188l-0.656,0.801c-3.06,3.731-6.869,8.373-6.841,16.25 c0.027,7.315,5.984,13.27,13.278,13.27c4.166,0,7.984-1.926,10.467-5.159c2.481,3.233,6.3,5.159,10.47,5.159 c7.291,0,13.247-5.954,13.275-13.27c0.028-7.877-3.782-12.519-6.841-16.25L66.082,53.978z',
  // the <circle cx="50.703" cy="26.877" r="11.175"/> as a path
  'M39.528,26.877a11.175,11.175,0,1,0,22.35,0a11.175,11.175,0,1,0,-22.35,0z',
];
const LOGO_RIM_WIDTH = 15;                       // the file's grey stroke, in viewBox units
/** After the 180° turn, in viewBox units: the purple shapes span x 14.6–85.5, y 15.8–84.3; the grey rim reaches 7.5 further out */
const LOGO_BOX = { left: 7.1, top: 8.3, width: 85.9, height: 83.5, fillBottom: 84.3, fillHeight: 68.5 };
const LIFE_SAVERS_CAP = 0.821;                   // cap height in em, read from the font file
const BRAND_GAP = 0.25;                          // paw to wordmark, as a share of the paw's height

/**
 * The brand mark: the logo paw (purple pads in a soft grey rim, turned 180° as on the site) and the word
 * "Pawtraits" to its right, purple, in Life Savers Bold with its cap height equal to the purple paw's height.
 * `heightMm` is the whole paw including its rim. Returns the width drawn, in mm.
 */
export function drawBrandMark(page: PDFPage, x: number, yTop: number, heightMm: number, fonts: { brand: PDFFont; pageH: number }): number {
  const s = heightMm / LOGO_BOX.height;           // mm per viewBox unit
  const sc = mm(s);
  // The turn by 180° is a negative scale: pdf-lib maps path (px, py) to (X0 + scale·px, Y0 − scale·py)
  const X0 = mm(x) + sc * (100 - LOGO_BOX.left);
  const Y0 = mm(fonts.pageH - yTop) - sc * (100 - LOGO_BOX.top);
  for (const d of LOGO_PATHS) page.drawSvgPath(d, { x: X0, y: Y0, scale: -sc, borderColor: BRAND_RIM, borderWidth: LOGO_RIM_WIDTH, borderLineCap: LineCapStyle.Round });
  for (const d of LOGO_PATHS) page.drawSvgPath(d, { x: X0, y: Y0, scale: -sc, color: BRAND_PURPLE });
  const pawW = LOGO_BOX.width * s;
  const capMm = LOGO_BOX.fillHeight * s;
  const size = (capMm * MM) / LIFE_SAVERS_CAP;    // pt
  const baseline = yTop + (LOGO_BOX.fillBottom - LOGO_BOX.top) * s;
  const wx = x + pawW + BRAND_GAP * heightMm;
  page.drawText('Pawtraits', { x: mm(wx), y: mm(fonts.pageH - baseline), size, font: fonts.brand, color: BRAND_PURPLE });
  return wx - x + fonts.brand.widthOfTextAtSize('Pawtraits', size) / MM;
}

/** Address label: the brand mark (paw 4 mm tall), name bold (4 mm caps), lines (3.3 mm caps), postcode bold, the order reference small at the bottom right; shrunk in steps to fit inside the 2.8 mm inset */
function drawAddress(page: PDFPage, label: AddressLabel, b: Box, bold: PDFFont, semi: PDFFont, brand: PDFFont) {
  const Y = (topMm: number) => mm(b.pageH - topMm);
  const inset = 2.8, pawSize = 4;
  const refText = (label.ref ?? '').replace(/\s+/g, ' ').trim();
  const refSize = 5.5, refBand = refText ? 2.2 : 0;        // the reference sits in its own strip at the bottom
  const availW = b.w - 2 * inset, availH = b.h - 2 * inset - refBand;
  const top = b.yTop + inset;
  const lines = label.lines.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const name = lines[0] ?? '';
  const rest = lines.slice(1);
  const postcode = (label.postcode ?? '').replace(/\s+/g, ' ').trim();
  const country = (label.country ?? '').replace(/\s+/g, ' ').trim();

  // Each block: text, font, cap height in mm at full size, maximum lines
  type Block = { text: string; font: PDFFont; capMm: number; max: number };
  const blocks: Block[] = [];
  if (name) blocks.push({ text: name, font: bold, capMm: 4, max: 2 });
  for (const l of rest) blocks.push({ text: l, font: semi, capMm: 3.3, max: 2 });
  if (postcode) blocks.push({ text: postcode, font: bold, capMm: 3.3, max: 1 });
  if (country) blocks.push({ text: country, font: semi, capMm: 3.3, max: 1 });

  const layoutAt = (k: number) => {
    const headCap = 0, headGap = 1.6 * k;
    const headH = pawSize * k;
    let h = headH + headGap;
    const placed = blocks.map(bl => {
      const size = (bl.capMm * k) / capPerPt(bl.font);
      const wrapped = bl.max === 1 ? [bl.text] : wrap(bl.text, bl.font, size, mm(availW));
      const ls = limitLines(wrapped, bl.max, bl.font, size, mm(availW));
      const pitch = bl.capMm * k * 1.5;
      const blockH = bl.capMm * k + (ls.length - 1) * pitch;
      const gap = 1.1 * k;
      h += blockH + gap;
      return { bl, size, ls, pitch, blockH, gap, fits: ls.every(l => bl.font.widthOfTextAtSize(l, size) <= mm(availW) + 0.01) };
    });
    return { placed, headH, headGap, headCap, total: h - (placed.length ? placed[placed.length - 1].gap : 0), allFit: placed.every(p => p.fits) };
  };
  // Shrink in 5% steps until it fits (down to 45%); below that long lines are cut with an ellipsis
  let k = 1, lay = layoutAt(k);
  while ((lay.total > availH || !lay.allFit) && k > 0.45) { k -= 0.05; lay = layoutAt(k); }

  // Header: the brand mark
  drawBrandMark(page, b.x + inset, top, pawSize * k, { brand, pageH: b.pageH });
  let y = top + lay.headH + lay.headGap;
  const bottomLimit = b.yTop + b.h - inset - refBand;
  for (const p of lay.placed) {
    p.ls.forEach((l, i) => {
      const base = y + p.bl.capMm * k + i * p.pitch;
      if (base > bottomLimit + 0.01) return;   // never below the inset
      page.drawText(fit(l, p.bl.font, p.size, mm(availW)), { x: mm(b.x + inset), y: Y(base), size: p.size, font: p.bl.font, color: BLACK });
    });
    y += p.blockH + p.gap;
  }
  if (refText) {
    const rw = semi.widthOfTextAtSize(refText, refSize);
    page.drawText(refText, { x: mm(b.x + b.w - inset) - rw, y: Y(b.yTop + b.h - inset), size: refSize, font: semi, color: BLACK });
  }
}

function roundRect(page: PDFPage, x: number, yTop: number, w: number, h: number, r: number, pageH: number) {
  if (r <= 0) {
    page.drawRectangle({ x: mm(x), y: mm(pageH - yTop - h), width: mm(w), height: mm(h), borderColor: GUIDE, borderWidth: 0.35 });
    return;
  }
  const k = 0.5523 * r;
  const p = `M ${x + r} 0 L ${x + w - r} 0 C ${x + w - r + k} 0 ${x + w} ${r - k} ${x + w} ${r} L ${x + w} ${h - r} C ${x + w} ${h - r + k} ${x + w - r + k} ${h} ${x + w - r} ${h} L ${x + r} ${h} C ${x + r - k} ${h} ${x} ${h - r + k} ${x} ${h - r} L ${x} ${r} C ${x} ${r - k} ${x + r - k} 0 ${x + r} 0 Z`;
  page.drawSvgPath(p, { x: 0, y: mm(pageH - yTop), scale: MM, borderColor: GUIDE, borderWidth: 0.35 / MM });
}

function drawLabel(page: PDFPage, label: PrintLabel, b: Box, f: { bold: PDFFont; semi: PDFFont; brand?: PDFFont | null; cta: string; guides: boolean; thumb: PDFImage | null }) {
  const Y = (topMm: number) => mm(b.pageH - topMm);   // pdf-lib origin is bottom-left
  const inset = 2.8, side = 22.5;                       // thumbnail and QR share this height
  const top = b.yTop + inset;

  if (f.guides) roundRect(page, b.x, b.yTop, b.w, b.h, b.r, b.pageH);

  // QR, black, right
  const qx = b.x + b.w - inset - side;
  const { size, isDark } = qrMatrix(label.qrUrl);
  const quiet = 1.5, mod = side / (size + 2 * quiet);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    if (!isDark(c, r)) continue;
    page.drawRectangle({ x: mm(qx + (c + quiet) * mod), y: Y(top + (r + quiet + 1) * mod), width: mm(mod) + 0.05, height: mm(mod) + 0.05, color: BLACK });
  }

  // Rear labels: the brand mark is the top line, so the body (thumbnail and text) starts below it
  const branded = !!label.brand && !!f.brand;
  const brandMm = 3.2;
  if (branded) drawBrandMark(page, b.x + inset, top, brandMm, { brand: f.brand!, pageH: b.pageH });
  const bodyTop = branded ? top + brandMm + 1.8 : top;
  const bodyH = top + side - bodyTop;

  // Thumbnail, left, bottom-aligned with the QR (the same height as the QR on stall labels), aspect kept, no border (width capped so the text column keeps room)
  let tw = 0;
  if (f.thumb) {
    tw = Math.min(bodyH * f.thumb.width / f.thumb.height, 20);
    const th = tw * f.thumb.height / f.thumb.width;
    page.drawImage(f.thumb, { x: mm(b.x + inset), y: Y(bodyTop + th), width: mm(tw), height: mm(th) });
  }

  // Middle column
  const mx = b.x + inset + (f.thumb ? tw + 2 : 0), mw = qx - 2 - mx;
  let y = bodyTop;

  if (!branded) {
    // Kicker (stall labels): up to 2 lines, 6 pt down to 5
    const kx = mx, kw = mw;
    let ks = 6, kl = wrap((label.kicker ?? 'PAWTRAITS').toUpperCase(), f.bold, ks, mm(kw));
    while (kl.length > 2 && ks > 5) { ks -= 0.25; kl = wrap((label.kicker ?? 'PAWTRAITS').toUpperCase(), f.bold, ks, mm(kw)); }
    kl = limitLines(kl, 2, f.bold, ks, mm(kw));
    kl.forEach((l, i) => page.drawText(fit(l, f.bold, ks, mm(kw)), { x: mm(kx), y: Y(y + cap(f.bold, ks) + i * ks * 0.4), size: ks, font: f.bold, color: BLACK }));
    y += cap(f.bold, ks) + (kl.length - 1) * ks * 0.4 + 1.8;

    // Breed (the title when there is none): as big as fits on up to 3 lines, 10 pt down to 6.5
    const breed = (label.breed ?? '').trim() || label.title;
    let bs = 10, bl = wrap(breed, f.bold, bs, mm(mw));
    while ((bl.length > 3 || bl.some(l => f.bold.widthOfTextAtSize(l, bs) > mm(mw))) && bs > 6.5) { bs -= 0.25; bl = wrap(breed, f.bold, bs, mm(mw)); }
    bl = limitLines(bl, 3, f.bold, bs, mm(mw));
    bl.forEach((l, i) => page.drawText(fit(l, f.bold, bs, mm(mw)), { x: mm(mx), y: Y(y + cap(f.bold, bs) + i * bs * 0.4), size: bs, font: f.bold, color: BLACK }));
  } else {
    // The design's name (bold, up to 2 lines, shrunk to fit) and "Made for <pet>" (semi-bold), above the size box
    const sizeBoxTop = top + side - 0.4 + 0.6 - 4.2;
    drawRearText(page, label.title, label.petLine ?? '', f.bold, f.semi, mx, y, mw, sizeBoxTop - 0.8 - y, b.pageH);
  }

  // Size row, bottom-aligned with the QR: outlined size code, then the dimensions
  const rowBase = top + side - 0.4;
  const code = label.sizeCode;
  const hasCode = code.length > 0;
  const codeSize = 8;
  const codeW = hasCode ? f.bold.widthOfTextAtSize(code, codeSize) / MM + 2.2 : 0;
  if (hasCode) {
    page.drawRectangle({ x: mm(mx), y: Y(rowBase + 0.6), width: mm(codeW), height: mm(4.2), borderColor: BLACK, borderWidth: 0.7 });
    page.drawText(code, { x: mm(mx + 1.1), y: Y(rowBase - 0.6), size: codeSize, font: f.bold, color: BLACK });
  }
  const dimOff = hasCode ? codeW + 1.2 : 0;
  // as in the approved mock, an XL "40×60 cm" at the 5.5 pt floor may use 1.5 mm of the 2 mm gap before the QR
  const dimRoom = mm(Math.max(4, mw - dimOff + 1.5));
  let ds = 7.5; while (ds > 5.5 && f.semi.widthOfTextAtSize(label.sizeText, ds) > mm(Math.max(4, mw - dimOff))) ds -= 0.25;
  page.drawText(fit(label.sizeText, f.semi, ds, dimRoom), { x: mm(mx + dimOff), y: Y(rowBase - 0.6), size: ds, font: f.semi, color: BLACK });

  // Bottom band: call to action, centred vertically in the band; the item ref at the bottom right when set
  const bandTop = top + side + 0.8, bandBottom = b.yTop + b.h - inset;
  if (branded) {
    // Rear labels: across the whole label, no reference; the referral code is always printed whole, in bold
    const cw = mm(b.w - 2 * inset);
    const code = label.ctaCode && label.cta && label.cta.endsWith(label.ctaCode) ? label.ctaCode : undefined;
    const prefix = code ? label.cta!.slice(0, label.cta!.length - code.length).trim() : (f.cta ?? '');
    const lay = layoutCta(prefix, code, cw, (t, sz, isBold) => (isBold ? f.bold : f.semi).widthOfTextAtSize(t, sz));
    const lead = lay.size * 0.42;
    const blockH = cap(f.semi, lay.size) + (lay.lines.length - 1) * lead;
    const last = (bandTop + bandBottom) / 2 + blockH / 2 - 0.2;
    lay.lines.forEach((segs, i) => {
      let px = mm(b.x + inset);
      for (const seg of segs) {
        const font = seg.bold ? f.bold : f.semi;
        page.drawText(seg.text, { x: px, y: Y(last - (lay.lines.length - 1 - i) * lead), size: lay.size, font, color: BLACK });
        px += font.widthOfTextAtSize(seg.text, lay.size);
      }
    });
    return;
  }
  const refW = label.ref ? f.semi.widthOfTextAtSize(label.ref, 5.5) / MM + 1.5 : 0;
  const cw = b.w - 2 * inset - refW;
  const maxLines = label.ctaMaxLines === 2 ? 2 : 1;
  let cs = 7.6, cl = wrap(f.cta, f.semi, cs, mm(cw));
  if (maxLines === 1) {
    // One line, never wrapped: shrink until it fits the full width (truncated only below 4 pt)
    cl = [f.cta.replace(/\s+/g, ' ').trim()];
    while (cs > 4 && f.semi.widthOfTextAtSize(cl[0], cs) > mm(cw)) cs -= 0.1;
    cl = [fit(cl[0], f.semi, cs, mm(cw))];
  } else {
    while (cl.length > 2 && cs > 6) { cs -= 0.2; cl = wrap(f.cta, f.semi, cs, mm(cw)); }
    cl = limitLines(cl, 2, f.semi, cs, mm(cw));
  }
  const lead = cs * 0.42;
  const blockH = cap(f.semi, cs) + (cl.length - 1) * lead;
  const last = (bandTop + bandBottom) / 2 + blockH / 2 - 0.2;
  cl.forEach((l, i) => page.drawText(l, { x: mm(b.x + inset), y: Y(last - (cl.length - 1 - i) * lead), size: cs, font: f.semi, color: BLACK }));
  if (label.ref) page.drawText(label.ref, { x: mm(b.x + b.w - inset - refW + 1.5), y: Y(last), size: 5.5, font: f.semi, color: BLACK });
}

/**
 * Rear label text between the brand mark and the size box: the design's name (bold, up to 2 lines, 10 pt shrinking
 * to 6) and, when set, "Made for <pet>" (semi-bold, 6.5 pt shrinking to 5.5, up to 2 lines, never cut). If both do not
 * fit the height, the pet line is dropped before the name is made smaller than 6 pt. The name gets an ellipsis only
 * when it is still too long at 6 pt.
 */
function drawRearText(page: PDFPage, title: string, petLine: string, bold: PDFFont, semi: PDFFont, x: number, yTop: number, wMm: number, hMm: number, pageH: number) {
  const W = mm(wMm);
  const pitch = (sz: number) => sz * 0.4;
  const blockH = (font: PDFFont, sz: number, n: number) => cap(font, sz) + (n - 1) * pitch(sz);
  const titleAt = (sz: number) => wrap(title, bold, sz, W);
  const titleOk = (l: string[], sz: number) => l.length <= 2 && l.every(t => bold.widthOfTextAtSize(t, sz) <= W + 0.01);
  const petAt = (sz: number) => (petLine ? wrap(petLine, semi, sz, W) : []);
  const petOk = (l: string[], sz: number) => l.length > 0 && l.length <= 2 && l.every(t => semi.widthOfTextAtSize(t, sz) <= W + 0.01);
  const GAP = 1.8;

  let ts = 10, tl = titleAt(ts), ps = 6.5, pl: string[] = [];
  const placed = (withPet: boolean) => {
    for (ts = 10; ts >= 6; ts -= 0.25) {
      tl = titleAt(ts);
      if (!titleOk(tl, ts)) continue;
      if (!withPet) { if (blockH(bold, ts, tl.length) <= hMm) return true; continue; }
      for (ps = 6.5; ps >= 5.5; ps -= 0.25) {
        pl = petAt(ps);
        if (petOk(pl, ps) && blockH(bold, ts, tl.length) + GAP + blockH(semi, ps, pl.length) <= hMm) return true;
      }
    }
    return false;
  };
  let withPet = !!petLine;
  if (!(withPet && placed(true))) {
    withPet = false;
    if (!placed(false)) { ts = 6; tl = limitLines(titleAt(ts), 2, bold, ts, W); }
  }
  let y = yTop;
  tl.forEach((l, i) => page.drawText(fit(l, bold, ts, W), { x: mm(x), y: mm(pageH - (y + cap(bold, ts) + i * pitch(ts))), size: ts, font: bold, color: BLACK }));
  y += blockH(bold, ts, tl.length) + GAP;
  if (withPet) pl.forEach((l, i) => page.drawText(l, { x: mm(x), y: mm(pageH - (y + cap(semi, ps) + i * pitch(ps))), size: ps, font: semi, color: BLACK }));
}

export interface CtaSegment { text: string; bold: boolean }
export interface CtaLayout { size: number; lines: CtaSegment[][] }
/** Rear label call to action: from 7.6 pt down to 6.5 pt (about 1.6 mm caps) */
export const CTA_MAX_PT = 7.6;
export const CTA_MIN_PT = 6.5;

/**
 * Fits "<prefix> <CODE>" across `widthPt`: the words wrap, the code is bold, kept whole, and goes at the end of
 * the last line (or alone on a new line when it does not fit there). Two lines at the largest size that works;
 * at the smallest size a third line is allowed. If the code alone is wider than the line at the smallest size the
 * whole text shrinks further, so the code is never cut. `measure(text, pt, bold)` returns a width in pt.
 */
export function layoutCta(prefix: string, code: string | undefined, widthPt: number, measure: (text: string, size: number, bold: boolean) => number): CtaLayout {
  const words = prefix.split(/\s+/).filter(Boolean);
  const build = (size: number): CtaSegment[][] => {
    const lines: string[] = [];
    let line = '';
    for (const w of words) {
      const c = line ? `${line} ${w}` : w;
      if (!line || measure(c, size, false) <= widthPt) line = c; else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    const out: CtaSegment[][] = lines.map(l => [{ text: l, bold: false }]);
    if (code) {
      const last = lines.length ? lines[lines.length - 1] : '';
      const joined = last ? measure(`${last} `, size, false) + measure(code, size, true) : measure(code, size, true);
      if (last && joined <= widthPt) out[out.length - 1] = [{ text: `${last} `, bold: false }, { text: code, bold: true }];
      else out.push([{ text: code, bold: true }]);
    }
    return out;
  };
  const fitsWidth = (lines: CtaSegment[][], size: number) => lines.every(l => l.reduce((n, s) => n + measure(s.text, size, s.bold), 0) <= widthPt + 0.01);
  for (let size = CTA_MAX_PT; size >= CTA_MIN_PT - 0.001; size -= 0.1) {
    const lines = build(size);
    if (lines.length <= 2 && fitsWidth(lines, size)) return { size, lines };
  }
  let size = CTA_MIN_PT;
  let lines = build(size);
  while (!fitsWidth(lines, size) && size > 3) { size -= 0.1; lines = build(size); }
  return { size, lines };
}

/** Keep at most n lines; the last kept line is cut with an ellipsis if lines were dropped */
function limitLines(lines: string[], n: number, font: PDFFont, size: number, maxWidth: number): string[] {
  if (lines.length <= n) return lines;
  const out = lines.slice(0, n);
  out[n - 1] = fit(`${out[n - 1]}…`, font, size, maxWidth);
  return out;
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const c = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(c, size) <= maxWidth) line = c;
    else { if (line) out.push(line); line = w; }
  }
  if (line) out.push(line);
  return out;
}

function fit(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let t = text.replace(/…$/, '');
  while (t.length > 2 && font.widthOfTextAtSize(`${t}…`, size) > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}
