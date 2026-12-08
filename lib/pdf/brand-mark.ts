/**
 * The Pawtraits brand mark for PDFs (server only): the site's logo paw and the word Pawtraits in the nav's font
 * (Life Savers Bold). Shared by the label sheets (lib/stock/print-labels.ts) and the packing slips.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { LineCapStyle, rgb, type PDFDocument, type PDFFont, type PDFPage } from 'pdf-lib';

const MM = 72 / 25.4;
const mm = (v: number) => v * MM;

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

// The brand's own font (the site's nav wordmark): embedded only on sheets that carry the brand mark, so stall sheets are unchanged
let brandFontBytes: Buffer | null = null;
const NO_LIGATURES = { features: { liga: false, dlig: false, clig: false, calt: false, rlig: false } } as any;
export async function embedBrandFont(pdf: PDFDocument): Promise<PDFFont> {
  brandFontBytes ??= readFileSync(path.join(process.cwd(), 'lib', 'fonts', 'LifeSavers_700Bold.ttf'));
  return pdf.embedFont(brandFontBytes, { subset: false, ...NO_LIGATURES });
}

