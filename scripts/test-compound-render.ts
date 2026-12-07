// Run: COMPOUND_FIXTURES=/home/claude/ref npx tsx scripts/test-compound-render.ts   (no network; writes /tmp/compound-golden)
import fs from 'fs';
import path from 'path';
import { createCanvas, loadImage, type Canvas } from 'canvas';
import {
  adjustImage, applyVignette, autocontrast, colourise, detectContentBox, hash01, rgbToHsv255, spotMask, textureAlpha,
} from '../lib/compound/raster';
import { drawLayout, loadSpecImages, nodeMeasurer, renderToCanvas, type RenderImages } from '../lib/compound/render-server';
import { buildRenderSpec } from '../lib/compound/spec';
import { STARTER_TEMPLATES } from '../lib/compound/starters';
import { FONT_KEYS, type DesignCompound, type RenderSpec, type Shape, type SlotPicture, type TemplateDefinition } from '../lib/compound/types';
import type { DrawOp, LayoutResult, Rect, RenderTarget } from '../lib/compound/layout';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ---------- unit: raster ----------
{
  // autocontrast: 100 pixels, values 10..109 one each; cutoff 5% drops 5 at each end → lo 15, hi 104
  const g = new Uint8Array(100); for (let i = 0; i < 100; i++) g[i] = 10 + i;
  const a = autocontrast(g, 5);
  ok('autocontrast: lowest kept value maps to 0', a[5] === 0, a[5]);
  ok('autocontrast: highest kept value maps to 255', a[94] === 255, a[94]);
  ok('autocontrast: dropped values clamp', a[0] === 0 && a[99] === 255);
  ok('autocontrast: middle stretched', near(a[50], Math.trunc(((60 - 15) * 255) / (104 - 15)), 1), a[50]);
  const flat = new Uint8Array([7, 7, 7, 7]);
  ok('autocontrast: no change if lo ≥ hi', autocontrast(flat, 1).every(v => v === 7));
}
{
  const B: [number, number, number] = [25, 14, 6], M: [number, number, number] = [140, 98, 58], W: [number, number, number] = [255, 248, 232];
  ok('colourise 0 = black', colourise(0, B, M, W).join() === B.join());
  ok('colourise 127 = mid', colourise(127, B, M, W).join() === M.join(), colourise(127, B, M, W));
  ok('colourise 255 = white', colourise(255, B, M, W).join() === W.join());
  ok('colourise without mid: 0 and 255', colourise(0, B, null, W).join() === B.join() && colourise(255, B, null, W).join() === W.join());
}
{
  ok('hsv red', rgbToHsv255(255, 0, 0).join() === '0,255,255');
  ok('hsv green', rgbToHsv255(0, 255, 0).join() === '85,255,255', rgbToHsv255(0, 255, 0));
  ok('hsv blue', rgbToHsv255(0, 0, 255).join() === '170,255,255', rgbToHsv255(0, 0, 255));
}
{
  // 10×10: column 0..4 red, 5..9 brown (hue ≈ 17 on 0..255); zone from 0.5
  const w = 10, h = 10, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4;
    if (x < 5) { px[p] = 200; px[p + 1] = 20; px[p + 2] = 20; } else { px[p] = 150; px[p + 1] = 90; px[p + 2] = 40; }
    px[p + 3] = 255;
  }
  ok('brown hue is about 15–20', near(rgbToHsv255(150, 90, 40)[0], 17, 3), rgbToHsv255(150, 90, 40));
  const m = spotMask(px, w, h, { method: 'hue', hue: 0, width: 8, feather: 5, minSat: 0.25, satFeather: 0.15, minVal: 0.05, valFeather: 0.1 }, { fromY: 0.5, feather: 0.01 });
  ok('hue mask: red below fromY ≈ 1', m[8 * w + 1] > 0.8, m[8 * w + 1]);
  ok('hue mask: red above fromY = 0', m[1 * w + 1] < 0.05, m[1 * w + 1]);
  ok('hue mask: brown = 0', m[8 * w + 8] < 0.05, m[8 * w + 8]);
  const gpx = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { gpx[i * 4 + 1] = 255; gpx[i * 4 + 3] = 255; }
  const k = spotMask(gpx, w, h, { method: 'key', colour: '#00ff00', tolerance: 0.1, feather: 0.1 });
  ok('key mask: bright green = 1', k[55] > 0.99, k[55]);
}
{
  const w = 21, h = 21, px = new Uint8ClampedArray(w * h * 4).fill(100);
  applyVignette(px, w, h, { start: 0.85, strength: 1.2, floor: 0.75 });
  ok('vignette: centre unchanged', px[(10 * w + 10) * 4] === 100);
  ok('vignette: corner lighter', px[0] > 100, px[0]);
}
{
  const px = new Uint8ClampedArray([100, 100, 100, 255, 200, 200, 200, 255]);
  adjustImage(px, 2, 1, { brightness: 1.1, contrast: 1 });
  ok('adjustImage: brightness', px[0] === 110 && px[4] === 220, Array.from(px));
}
{
  const a = hash01(12, 34, 7), b = hash01(12, 34, 7);
  ok('hash01 deterministic', a === b);
  let inRange = true; for (let i = 0; i < 5000; i++) { const v = hash01(i * 7, i * 13 - 400, 3); if (!(v >= 0 && v < 1)) inRange = false; }
  ok('hash01 in [0, 1)', inRange);
  const mk = () => { const t = new Uint8ClampedArray(30 * 20 * 4); for (let i = 3; i < t.length; i += 4) t[i] = (i >> 2) % 3 ? 255 : 0; return t; };
  const t1 = mk(), t2 = mk();
  textureAlpha(t1, 100, 200, 30, 20, 2688, { type: 'chalk', seed: 7 });
  textureAlpha(t2, 100, 200, 30, 20, 2688, { type: 'chalk', seed: 7 });
  ok('textureAlpha: same inputs give the same result', t1.every((v, i) => v === t2[i]));
  ok('textureAlpha: chalk varies the alpha', new Set(Array.from(t1).filter((_, i) => i % 4 === 3)).size > 10);
}
{
  // dark frame, light centre x 0.2–0.8, y 0.1–0.9
  const w = 400, h = 600, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inside = x >= 80 && x < 320 && y >= 60 && y < 540;
    const p = (y * w + x) * 4; const v = inside ? 220 : 30;
    px[p] = v; px[p + 1] = v; px[p + 2] = v; px[p + 3] = 255;
  }
  const b = detectContentBox(px, w, h);
  ok('detectContentBox: centre ± 2%', near(b.x, 0.2, 0.02) && near(b.y, 0.1, 0.02) && near(b.x + b.w, 0.8, 0.02) && near(b.y + b.h, 0.9, 0.02), b);
  const dark = new Uint8ClampedArray(40 * 40 * 4).fill(10);
  ok('detectContentBox: nothing qualifies → whole frame', JSON.stringify(detectContentBox(dark, 40, 40)) === JSON.stringify({ x: 0, y: 0, w: 1, h: 1 }));
}

// ---------- fonts ----------
{
  const rye = nodeMeasurer.measure('WANTED', 'rye', 100).width;
  const g = createCanvas(8, 8).getContext('2d'); g.font = '100px sans-serif';
  const sans = g.measureText('WANTED').width;
  ok('fonts: Rye is really used (differs from sans-serif by > 5%)', Math.abs(rye - sans) / sans > 0.05, { rye, sans });
  for (const f of FONT_KEYS) ok(`fonts: ${f} ascent > 0`, nodeMeasurer.measure('WANTED', f, 100).ascent > 0);
  const cabin = nodeMeasurer.measure('WANTED', 'cabin-sketch-bold', 100).width, se = nodeMeasurer.measure('WANTED', 'special-elite', 100).width;
  ok('fonts: the three fonts measure differently', new Set([rye, cabin, se].map(v => v.toFixed(1))).size === 3, { rye, cabin, se });
}

// ---------- golden renders ----------
async function golden() {
  const FX = process.env.COMPOUND_FIXTURES;
  const need = ['mugshot-pet-layer.png', 'wanted-background.png', 'wanted-pet-terrier.png', 'wanted-pet-spaniel.png'];
  if (!FX || need.some(f => !fs.existsSync(path.join(FX, f)))) { console.log('NOTE: fixture files missing (set COMPOUND_FIXTURES); golden renders skipped'); return; }
  const OUT = '/tmp/compound-golden';
  fs.mkdirSync(OUT, { recursive: true });
  const def = (key: string): TemplateDefinition => JSON.parse(JSON.stringify(STARTER_TEMPLATES.find(t => t.key === key)!.definition));
  const pic = (slot: string, file: string, width: number, height: number): SlotPicture => ({ slot, publicId: `fixture:${file}`, width, height });
  const spec = (key: string, values: Record<string, string>, slots: SlotPicture[], overrides?: DesignCompound['overrides']): RenderSpec =>
    buildRenderSpec({ template: { id: key, key }, versionId: 'v', definition: def(key), designId: 'd', overrides, values, slots });
  const png = (c: Canvas) => c.toBuffer('image/png');
  const save = (name: string, c: Canvas) => fs.writeFileSync(path.join(OUT, name), png(c));
  const time = <T>(f: () => T): [T, number] => { const t = Date.now(); const r = f(); return [r, Date.now() - t]; };
  const pixels = (c: Canvas) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const only = (layout: LayoutResult, keep: (o: DrawOp) => boolean): LayoutResult => ({ ...layout, ops: layout.ops.filter(keep), plates: [] });
  const picturesOf = (l: LayoutResult) => l.ops.filter((o): o is Extract<DrawOp, { op: 'picture' }> => o.op === 'picture');

  // paper box: the prototype detects it after the brightness/contrast lift, so this does the same
  const bgImg = await loadImage(fs.readFileSync(path.join(FX, 'wanted-background.png')));
  const bc = createCanvas(bgImg.width, bgImg.height); const bg2 = bc.getContext('2d'); bg2.drawImage(bgImg, 0, 0);
  const bd = bg2.getImageData(0, 0, bgImg.width, bgImg.height);
  const rawBox = detectContentBox(new Uint8ClampedArray(bd.data), bgImg.width, bgImg.height);
  const paperDef = def('wanted').layouts['2:3']!.background as Extract<NonNullable<NonNullable<TemplateDefinition['layouts']['2:3']>['background']>, { kind: 'image' }>;
  adjustImage(bd.data, bgImg.width, bgImg.height, paperDef.adjust ?? {});
  const box = detectContentBox(bd.data, bgImg.width, bgImg.height);
  bg2.putImageData(bd, 0, 0);
  const lifted = bc;
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  console.log('Detected paper box (after the lift):', JSON.stringify({ x: r4(box.x), y: r4(box.y), w: r4(box.w), h: r4(box.h) }),
    ' (raw fixture:', JSON.stringify({ x: r4(rawBox.x), y: r4(rawBox.y), w: r4(rawBox.w), h: r4(rawBox.h) }) + ')');
  const paper: DesignCompound['overrides'] = { all: { background: { publicId: 'fixture:wanted-background.png', contentBox: box } } };

  const mug = pic('pet1', 'mugshot-pet-layer.png', 687, 1024);
  const terrier = pic('pet1', 'wanted-pet-terrier.png', 960, 1200);
  const spaniel = pic('pet2', 'wanted-pet-spaniel.png', 960, 1200);

  type Job = { name: string; spec: RenderSpec; target: RenderTarget };
  const T = (shape: Shape, width: number, height: number): RenderTarget => ({ shape, width, height });
  const mugJobs: Job[] = [
    ['DAISY', 'SNACK THIEF'], ['DAISY', 'SOFA HOG'], ['DAISY', 'SOCK BANDIT'], ['SIR WIGGLESWORTH', 'SNACK THIEF'],
  ].map(([n, c], i) => ({ name: `mugshot_3x4_${i}.png`, spec: spec('mugshot', { name_1: n, charge: c }, [mug]), target: T('3:4', 768, 1024) }));
  const mug23: Job = { name: 'mugshot_2x3_0.png', spec: mugJobs[0].spec, target: T('2:3', 683, 1024) };
  const single = spec('wanted', { name_1: 'DAISY', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, [terrier], paper);
  const wantedJobs: Job[] = [
    { name: 'wanted_single_2x3.png', spec: single, target: T('2:3', 1792, 2688) },
    { name: 'wanted_single_3x4.png', spec: single, target: T('3:4', 2016, 2688) },
    { name: 'wanted_pair_2x3.png', spec: spec('wanted-pair', { name_1: 'DAISY', name_2: 'BISCUIT', charge: 'SNACK THIEF', reward: 'TWO BISCUITS' }, [terrier, spaniel], paper), target: T('2:3', 1792, 2688) },
    { name: 'wanted_pair_3x4.png', spec: spec('wanted-pair', { name_1: 'DAISY', name_2: 'SIR WIGGLESWORTH', charge: 'SOCK BANDIT', reward: 'NO QUESTIONS ASKED' }, [terrier, spaniel], paper), target: T('3:4', 2016, 2688) },
  ];

  const results: Record<string, { canvas: Canvas; layout: LayoutResult; images: RenderImages; ms: number }> = {};
  for (const j of [...mugJobs, mug23, ...wantedJobs]) {
    const images = await loadSpecImages(j.spec, j.target.shape);
    const [r, ms] = time(() => renderToCanvas(j.spec, j.target, images));
    save(j.name, r.canvas);
    results[j.name] = { ...r, images, ms };
    ok(`1. no layout problems: ${j.name}`, r.layout.problems.length === 0, r.layout.problems);
    // margins to the safe area (smallest, by item)
    const l = j.spec.layouts[j.target.shape]!, tr = r.layout.trim, sf = l.safe;
    const safe = { x: tr.x + sf.left * tr.w, y: tr.y + sf.top * tr.h, r: tr.x + tr.w * (1 - sf.right), b: tr.y + tr.h * (1 - sf.bottom) };
    const margins = Object.entries(r.layout.inkBoxes).map(([id, b]) => ({ id, m: Math.min(b.x - safe.x, b.y - safe.y, safe.r - (b.x + b.w), safe.b - (b.y + b.h)) }));
    const worst = margins.sort((a, b) => a.m - b.m)[0];
    console.log(`${j.name}: ${ms} ms; tightest to the safe area: ${worst?.id} ${worst?.m.toFixed(1)} px`);
  }
  if (process.env.COMPOUND_DEBUG) for (const j of mugJobs) console.log(j.name, JSON.stringify(results[j.name].layout.inkBoxes));

  // 2. deterministic
  for (const j of [mugJobs[0], wantedJobs[2]]) {
    const again = renderToCanvas(j.spec, j.target, results[j.name].images).canvas;
    ok(`2. same spec twice → identical PNG: ${j.name}`, png(again).equals(png(results[j.name].canvas)));
  }

  // 3. mugshot: photo untouched above 0.65; chalk on the board.
  // Light chalk = luma > 150, not 200: the owner's chalk3.py output has only ~14 pixels above 200 on the board (the grain
  // keeps chalk below full strength), and ~1,000 above 150; this renderer gives ~800–870 above 150 at 768×1024.
  const CHALK_LUMA = 150;
  for (const j of mugJobs) {
    const { canvas, layout, images } = results[j.name];
    const alone = drawLayout(only(layout, o => o.op === 'picture'), images);
    const a = pixels(canvas), b = pixels(alone), W = canvas.width, H = canvas.height;
    let maxd = 0;
    for (let i = 0; i < Math.floor(H * 0.65) * W * 4; i++) { if ((i & 3) === 3) continue; const d = Math.abs(a[i] - b[i]); if (d > maxd) maxd = d; }
    ok(`3. mugshot photo untouched above 0.65: ${j.name}`, maxd <= 1, maxd);
    const p = picturesOf(layout)[0], s = p.dest.w / p.crop.w;
    const fx = p.dest.x - p.crop.x * s, fw = j.spec.slots[0].width * s;
    let chalk = 0, base = 0;
    for (let y = Math.floor(H * 0.68); y < H; y++) for (let x = Math.ceil(fx + 0.27 * fw); x < Math.floor(fx + 0.72 * fw); x++) {
      const q = (y * W + x) * 4;
      if (0.299 * a[q] + 0.587 * a[q + 1] + 0.114 * a[q + 2] > CHALK_LUMA) chalk++;
      if (0.299 * b[q] + 0.587 * b[q + 1] + 0.114 * b[q + 2] > CHALK_LUMA) base++;
    }
    ok(`3. chalk pixels on the board: ${j.name}`, chalk - base > 300, { chalk, base });
  }

  // 4. red kept only on clothing; 5. multiply; 6. charge colour and background edges
  const redShare = (c: Canvas, r: Rect, from: number, to: number) => {
    const g = c.getContext('2d');
    const x0 = Math.ceil(r.x) + 2, x1 = Math.floor(r.x + r.w) - 2, y0 = Math.ceil(r.y + r.h * from) + 2, y1 = Math.floor(r.y + r.h * to) - 2;
    const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    // red: R − max(G, B) > 40 AND max(G, B) < 0.45·R. The first test alone counts sepia multiplied onto the paper as red
    // (about 80% of the owner's own wanted5.py photo box); the second keeps it to the spot colour.
    let n = 0; for (let i = 0; i < d.length; i += 4) { const m = Math.max(d[i + 1], d[i + 2]); if (d[i] - m > 40 && m < 0.45 * d[i]) n++; }
    return n / (d.length / 4);
  };
  for (const j of wantedJobs) {
    const { canvas, layout, images } = results[j.name];
    const pics = picturesOf(layout);
    const t = pics.find(p => p.slot === 'pet1')!;
    const top = redShare(canvas, t.dest, 0, 0.45), bottom = redShare(canvas, t.dest, 0.55, 1);
    ok(`4. terrier top 45% < 0.2% red: ${j.name}`, top < 0.002, top);
    ok(`4. terrier bottom 45% > 1% red: ${j.name}`, bottom > 0.01, bottom);
    const sp = pics.find(p => p.slot === 'pet2');
    if (sp) { const st = redShare(canvas, sp.dest, 0, 0.45); ok(`4. spaniel top 45% < 0.2% red: ${j.name}`, st < 0.002, st); }
    console.log(`${j.name}: red share terrier top ${(top * 100).toFixed(3)}% bottom ${(bottom * 100).toFixed(2)}%` + (sp ? `, spaniel top ${(redShare(canvas, sp.dest, 0, 0.45) * 100).toFixed(3)}% bottom ${(redShare(canvas, sp.dest, 0.55, 1) * 100).toFixed(2)}%` : ''));

    const bgOnly = drawLayout(only(layout, o => o.op === 'background' || o.op === 'fill'), images);
    const a = pixels(canvas), b = pixels(bgOnly), W = canvas.width;
    let worst = -Infinity;
    for (const p of pics) {
      for (let y = Math.ceil(p.dest.y) + 1; y < Math.floor(p.dest.y + p.dest.h) - 1; y++) for (let x = Math.ceil(p.dest.x) + 1; x < Math.floor(p.dest.x + p.dest.w) - 1; x++) {
        const q = (y * W + x) * 4;
        for (let k = 0; k < 3; k++) { const d = a[q + k] - b[q + k]; if (d > worst) worst = d; }
      }
    }
    ok(`5. multiply: photo never lighter than the paper: ${j.name}`, worst <= 2, worst);

    const cb = layout.inkBoxes['charge'];
    const cd = canvas.getContext('2d').getImageData(Math.floor(cb.x), Math.floor(cb.y), Math.ceil(cb.w), Math.ceil(cb.h)).data;
    let red = 0; for (let i = 0; i < cd.length; i += 4) if (Math.abs(cd[i] - 0x7a) <= 12 && Math.abs(cd[i + 1] - 0x16) <= 12 && Math.abs(cd[i + 2] - 0x0e) <= 12) red++;
    ok(`6. charge line pixels near #7a160e: ${j.name}`, red > 50, red);
    const H = canvas.height;
    const corners = [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]];
    // the fixture's own corners are near-black wood, so compare with the lifted fixture stretched here, not with a brightness
    const st = createCanvas(W, H); const sg = st.getContext('2d'); sg.drawImage(lifted, 0, 0, W, H);
    const sd = sg.getImageData(0, 0, W, H).data;
    const cornerOk = corners.every(([x, y]) => { const q = (y * W + x) * 4; return a[q + 3] === 255 && [0, 1, 2].every(k => Math.abs(a[q + k] - sd[q + k]) <= 3); });
    ok(`6. background reaches all four edges: ${j.name}`, cornerOk, corners.map(([x, y]) => { const q = (y * W + x) * 4; return [a[q], a[q + 1], a[q + 2], a[q + 3], sd[q], sd[q + 1], sd[q + 2]].join(','); }));
  }

  // contact sheets
  {
    const ims = mugJobs.map(j => results[j.name].canvas);
    const w = ims[0].width, h = ims[0].height;
    const s = createCanvas(w * 4 + 30, h); const g = s.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s.width, s.height);
    ims.forEach((im, i) => g.drawImage(im, i * (w + 10), 0));
    fs.writeFileSync(path.join(OUT, 'mugshot_contact.jpg'), s.toBuffer('image/jpeg', { quality: 0.88 }));
  }
  {
    const ims = wantedJobs.map(j => results[j.name].canvas);
    const ws = ims.map(im => Math.round(im.width * 700 / im.height));
    const s = createCanvas(ws.reduce((a, b) => a + b, 0) + 60, 700); const g = s.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s.width, s.height);
    (g as unknown as { quality: string }).quality = 'best';
    let x = 0; ims.forEach((im, i) => { g.drawImage(im, x, 0, ws[i], 700); x += ws[i] + 20; });
    fs.writeFileSync(path.join(OUT, 'wanted_contact.jpg'), s.toBuffer('image/jpeg', { quality: 0.88 }));
  }

  // 7. bleed at the Large print size
  {
    const j = wantedJobs[3];
    const target: RenderTarget = { shape: '3:4', width: 3543, height: 4724, bleed: 18 };
    const [r, ms] = time(() => renderToCanvas(j.spec, target, results[j.name].images));
    ok('7. bleed canvas 3579×4760', r.canvas.width === 3579 && r.canvas.height === 4760, [r.canvas.width, r.canvas.height]);
    ok('7. print render under 30 s', ms < 30000, ms);
    ok('7. no layout problems at print size', r.layout.problems.length === 0, r.layout.problems);
    console.log(`Print render wanted pair 3:4 with bleed: ${ms} ms, rss ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
  }

  // ---------- mugshot pair (landscape, one slot, two pets) ----------
  if (!fs.existsSync(path.join(FX, 'mugshot-pair-full.png'))) console.log('NOTE: mugshot-pair-full.png missing; pair golden renders skipped');
  else {
    const pair = pic('pets', 'mugshot-pair-full.png', 2688, 1792);
    const same = { name_1: 'DAISY', name_2: 'BISCUIT', charge_1: 'SNACK THIEF', charge_2: 'SOFA HOG' };
    const long = { name_1: 'SIR WIGGLESWORTH', name_2: 'SIR WIGGLESWORTH', charge_1: 'SOCK BANDIT', charge_2: 'TREAT SMUGGLER' };
    const pairJobs: Job[] = [
      { name: 'mugshot_pair_3x2_0.png', spec: spec('mugshot-pair', same, [pair]), target: T('3:2', 2688, 1792) },
      { name: 'mugshot_pair_4x3_0.png', spec: spec('mugshot-pair', same, [pair]), target: T('4:3', 2688, 2016) },
      { name: 'mugshot_pair_3x2_long.png', spec: spec('mugshot-pair', long, [pair]), target: T('3:2', 2688, 1792) },
      { name: 'mugshot_pair_4x3_long.png', spec: spec('mugshot-pair', long, [pair]), target: T('4:3', 2688, 2016) },
    ];
    // where the owner's picture has its two boards, as fractions of the whole picture (measured by eye)
    const BOARDS = [
      { n: '1', id: 'board1', x0: 0.137, x1: 0.458, top: 0.705 },
      { n: '2', id: 'board2', x0: 0.531, x1: 0.840, top: 0.727 },
    ];
    const pairRes: Record<string, { canvas: Canvas; layout: LayoutResult; images: RenderImages }> = {};
    for (const j of pairJobs) {
      const images = await loadSpecImages(j.spec, j.target.shape);
      const [r, ms] = time(() => renderToCanvas(j.spec, j.target, images));
      save(j.name, r.canvas);
      pairRes[j.name] = { ...r, images };
      ok(`P1 no layout problems: ${j.name}`, r.layout.problems.length === 0, r.layout.problems);
      const sf = j.spec.layouts[j.target.shape]!.safe, tr = r.layout.trim;
      const safe = { x: tr.x + sf.left * tr.w, y: tr.y + sf.top * tr.h, r: tr.x + tr.w * (1 - sf.right), b: tr.y + tr.h * (1 - sf.bottom) };
      const worst = Object.entries(r.layout.inkBoxes).map(([id, b]) => ({ id, m: Math.min(b.x - safe.x, b.y - safe.y, safe.r - (b.x + b.w), safe.b - (b.y + b.h)) })).sort((a, b) => a.m - b.m)[0];
      console.log(`${j.name}: ${ms} ms; tightest to the safe area: ${worst?.id} ${worst?.m.toFixed(1)} px`);

      const { canvas, layout } = r;
      const alone = drawLayout(only(layout, o => o.op === 'picture'), images);
      const a = pixels(canvas), b = pixels(alone), W = canvas.width, H = canvas.height;
      let maxd = 0;
      for (let i = 0; i < Math.floor(H * 0.70) * W * 4; i++) { if ((i & 3) === 3) continue; const d = Math.abs(a[i] - b[i]); if (d > maxd) maxd = d; }
      ok(`P2 photo untouched above 0.70: ${j.name}`, maxd <= 1, maxd);
      for (const bd of BOARDS) {
        const rc = layout.places[bd.id].rect;
        let chalk = 0, base = 0;
        for (let y = Math.max(0, Math.floor(rc.y)); y < Math.min(H, Math.ceil(rc.y + rc.h)); y++) for (let x = Math.max(0, Math.floor(rc.x)); x < Math.min(W, Math.ceil(rc.x + rc.w)); x++) {
          const q = (y * W + x) * 4;
          if (0.299 * a[q] + 0.587 * a[q + 1] + 0.114 * a[q + 2] > CHALK_LUMA) chalk++;
          if (0.299 * b[q] + 0.587 * b[q + 1] + 0.114 * b[q + 2] > CHALK_LUMA) base++;
        }
        ok(`P3 chalk pixels on ${bd.id}: ${j.name}`, chalk - base > 300, { chalk, base });
        const F = layout.places[bd.id].frame;
        const ids = ['name', 'rule', 'charge_label', 'charge'].map(k => k + bd.n);
        const bad = ids.filter(id => {
          const ib = layout.inkBoxes[id];
          if (!ib) return true;
          return ib.x < F.x + bd.x0 * F.w || ib.x + ib.w > F.x + bd.x1 * F.w || ib.y < F.y + bd.top * F.h;
        });
        ok(`P4 words on ${bd.id}: ${j.name}`, bad.length === 0, bad.map(id => ({ id, ink: layout.inkBoxes[id], F })));
      }
    }
    {
      const again = renderToCanvas(pairJobs[0].spec, pairJobs[0].target, pairRes[pairJobs[0].name].images).canvas;
      ok('P5 same spec twice → identical PNG: mugshot_pair_3x2_0.png', png(again).equals(png(pairRes[pairJobs[0].name].canvas)));
    }
    {
      const ims = pairJobs.map(j => pairRes[j.name].canvas);
      const ws = ims.map(im => Math.round(im.width * 600 / im.height));
      const s = createCanvas(ws.reduce((a, b) => a + b, 0) + 30, 600); const g = s.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, s.width, s.height);
      (g as unknown as { quality: string }).quality = 'best';
      let x = 0; ims.forEach((im, i) => { g.drawImage(im, x, 0, ws[i], 600); x += ws[i] + 10; });
      fs.writeFileSync(path.join(OUT, 'mugshot_pair_contact.jpg'), s.toBuffer('image/jpeg', { quality: 0.88 }));
    }
    {
      const j = pairJobs[2];
      const target: RenderTarget = { shape: '3:2', width: 3543, height: 2362, bleed: 18 };
      const [r, ms] = time(() => renderToCanvas(j.spec, target, pairRes[j.name].images));
      ok('P6 pair bleed canvas 3579×2398', r.canvas.width === 3579 && r.canvas.height === 2398, [r.canvas.width, r.canvas.height]);
      ok('P6 pair print render under 30 s', ms < 30000, ms);
      ok('P6 no layout problems at print size', r.layout.problems.length === 0, r.layout.problems);
      console.log(`Print render mugshot pair 3:2 with bleed: ${ms} ms`);
    }
  }
  console.log(`Golden renders written to ${OUT}`);
}

golden().then(() => {
  console.log(`compound-render: ${pass} passed${fail ? `, ${fail} FAILED` : ''}`);
  if (fail) process.exit(1);
}).catch(e => { console.error(e); console.log(`compound-render: ${pass} passed, ERROR`); process.exit(1); });
