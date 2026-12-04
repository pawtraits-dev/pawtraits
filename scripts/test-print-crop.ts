/**
 * Checks for the print crop position (lib/print/print-geometry.ts positionedCrop, lib/print/print-crop*.ts,
 * resolveOrderImage, trade files, framed prints). No network, no database: fake Supabase clients only.
 * Run: env <dummy env from run-checks> npx tsx scripts/test-print-crop.ts
 */
export {};
const assert = require('node:assert/strict');
const g = require('../lib/print/print-geometry');
const pc = require('../lib/print/print-crop');
const ps = require('../lib/print/print-crop-server');
const { cloudinaryService } = require('../lib/cloudinary');
const { linePrint } = require('../lib/stock/trade-prints');
const { framedPrintTransformation } = require('../lib/frames/print');
const { resolveOrderImage } = require('../lib/orders/order-image');

let n = 0;
const t = (name: string, fn: () => void | Promise<void>) => { const r = fn(); n++; return Promise.resolve(r).then(() => console.log('  ok', name)); };
const near = (a: number, b: number, tol = 0.006) => assert.ok(Math.abs(a - b) <= tol, `${a} not near ${b}`);

const portrait = { width: 1664, height: 2496 };   // 2:3
const landscape = { width: 2496, height: 1664 };  // 3:2
const square = { width: 2048, height: 2048 };
const p34 = { width: 1536, height: 2048 };
const l43 = { width: 2048, height: 1536 };

// fake Supabase: records each select; the handler answers by table and select text
function fake(handler: (st: any) => { data: any; error: any }) {
  const calls: any[] = [];
  return {
    calls,
    from(table: string) {
      const st: any = { table, select: '', filters: {} };
      const b: any = {
        select(s: string) { st.select = s; return b; },
        eq(k: string, v: any) { st.filters[k] = v; return b; },
        in(k: string, v: any) { st.filters[k] = v; return b; },
        maybeSingle() { calls.push(st); return Promise.resolve(handler(st)); },
        then(res: any, rej: any) { calls.push(st); return Promise.resolve(handler(st)).then(res, rej); },
      };
      return b;
    },
  };
}

async function main() {
  console.log('positionAlong');
  await t('centre for missing or invalid', () => {
    for (const v of [null, undefined, '', 'abc', NaN, {}, true]) assert.equal(g.positionAlong(v), 0.5);
  });
  await t('clamps and reads numeric strings', () => {
    assert.equal(g.positionAlong(-1), 0); assert.equal(g.positionAlong(2), 1);
    assert.equal(g.positionAlong(0.3), 0.3); assert.equal(g.positionAlong('0.25'), 0.25);
  });

  console.log('normalisePosition / readCropPosition');
  await t('normalisePosition', () => {
    assert.equal(pc.normalisePosition(null), null); assert.equal(pc.normalisePosition(0.5), null);
    assert.equal(pc.normalisePosition(0.499), null); assert.equal(pc.normalisePosition(0.123), 0.12);
    assert.equal(pc.normalisePosition(1.5), 1); assert.equal(pc.normalisePosition(-0.2), 0);
    assert.equal(pc.normalisePosition('x'), null); assert.equal(pc.normalisePosition('0.300'), 0.3);
  });
  await t('readCropPosition', () => {
    assert.equal(pc.readCropPosition({ print_crop_x: null, print_crop_y: null }), null);
    assert.deepEqual(pc.readCropPosition({ print_crop_y: 0.2 }), { x: null, y: 0.2 });
    assert.equal(pc.readCropPosition(undefined), null);
  });

  console.log('positionedCrop / planPrint');
  await t('no position equals the centre crop', () => {
    const cases: Array<[any, number, number]> = [[portrait, 15, 20], [portrait, 20, 30], [portrait, 30, 40], [landscape, 15, 20], [square, 15, 20], [p34, 20, 30]];
    for (const [src, w, h] of cases) {
      const size = g.printSizeFor(w, h, src);
      const centre = g.centreCrop(src.width, src.height, size.widthMm, size.heightMm);
      for (const pos of [null, undefined, {}, { x: 0.5, y: 0.5 }]) {
        assert.deepEqual(g.planPrint(src, w, h, { position: pos }).crop, centre);
        assert.deepEqual(g.positionedCrop(src.width, src.height, size.widthMm, size.heightMm, pos), centre);
      }
    }
  });
  await t('2:3 at Small: y moves the crop, size does not change', () => {
    const at = (position: any) => g.planPrint(portrait, 15, 20, { position }).crop;
    assert.equal(at({ y: 0 }).y, 0); assert.equal(at({ y: 1 }).y, 277); assert.equal(at({ y: 0.25 }).y, 69); assert.equal(at(null).y, 139);
    for (const p of [{ y: 0 }, { y: 1 }, { y: 0.25 }, null]) { assert.equal(at(p).height, 2219); assert.equal(at(p).width, 1664); }
    assert.equal(at({ x: 0 }).y, 139);
  });
  await t('3:4 at Medium trims the sides', () => {
    const at = (position: any) => g.planPrint(p34, 20, 30, { position }).crop;
    assert.equal(at(null).trims, 'left_right'); assert.equal(at(null).width, 1365);
    assert.equal(at(null).x, 86); assert.equal(at({ x: 0 }).x, 0); assert.equal(at({ x: 1 }).x, 171);
    assert.equal(at({ y: 0 }).x, 86); assert.equal(at({ y: 0 }).y, 0);
  });
  await t('3:4 at Small trims nothing', () => {
    for (const position of [null, { x: 0 }, { y: 1 }, { x: 1, y: 1 }]) {
      const c = g.planPrint(p34, 15, 20, { position }).crop;
      assert.equal(c.trims, 'none'); assert.equal(c.kept, 1);
    }
  });
  await t('4:3 at Medium', () => {
    const p = g.planPrint(l43, 20, 30, { position: { y: 1 } });
    assert.deepEqual([p.size.widthMm, p.size.heightMm], [300, 200]);
    assert.equal(p.crop.trims, 'top_bottom'); assert.equal(p.crop.y, 171);
  });
  await t('a position does not change dpi, output, quality or upscale', () => {
    for (const [src, w, h] of [[portrait, 15, 20], [{ width: 800, height: 1200 }, 15, 20], [p34, 20, 30]] as any) {
      const a = g.planPrint(src, w, h), b = g.planPrint(src, w, h, { position: { x: 1, y: 1 } });
      assert.equal(a.effectiveDpi, b.effectiveDpi); assert.deepEqual(a.outputPx, b.outputPx);
      assert.equal(a.crop.width, b.crop.width); assert.equal(a.crop.height, b.crop.height);
      assert.equal(a.quality, b.quality); assert.deepEqual(g.planUpscale(a), g.planUpscale(b));
    }
  });
  await t('bleed keeps the position', () => {
    const c = g.planPrint(portrait, 15, 20, { bleedMm: 1.5, position: { y: 1 } }).crop;
    assert.equal(c.y, 288); assert.equal(c.height, 2208);
  });
  await t('out of range is clamped', () => {
    assert.deepEqual(g.planPrint(portrait, 15, 20, { position: { y: 5 } }).crop, g.planPrint(portrait, 15, 20, { position: { y: 1 } }).crop);
  });

  console.log('urls and framed prints');
  await t('cropped print url', () => {
    const url = cloudinaryService.getCroppedPrintUrl('pawtraits/test', g.planPrint(portrait, 15, 20, { position: { y: 0 } }));
    assert.match(url, /c_crop,h_2219,w_1664,x_0,y_0\/c_scale,h_2362,q_100,w_1772\//);
    assert.ok(cloudinaryService.getCroppedPrintUrl('pawtraits/test', g.planPrint(portrait, 15, 20)).includes('y_139'));
  });
  await t('trade linePrint', () => {
    const base = linePrint('pawtraits/test', portrait, 'S');
    assert.equal(linePrint('pawtraits/test', portrait, 'S', null).url, base.url);
    assert.equal(linePrint('pawtraits/test', portrait, 'S', {}).url, base.url);
    const top = linePrint('pawtraits/test', portrait, 'S', { y: 0 });
    assert.ok(top.url.includes('c_crop,h_2219,w_1664,x_0,y_0'));
    assert.equal(top.finalDpi, base.finalDpi); assert.equal(top.effectiveDpi, base.effectiveDpi);
  });
  await t('framed print differs only in its first segment', () => {
    const card = { title: 'ARIES', tagline: 'First through every door', medallion: { symbol: 'aries' } };
    const centred = framedPrintTransformation(g.planPrint(portrait, 15, 20), null, card, '3:4');
    const top = framedPrintTransformation(g.planPrint(portrait, 15, 20, { position: { y: 0 } }), null, card, '3:4');
    assert.equal(top.split('/')[0], 'c_crop,x_0,y_0,w_1664,h_2219');
    assert.notEqual(top.split('/')[0], centred.split('/')[0]);
    assert.equal(top.slice(top.indexOf('/')), centred.slice(centred.indexOf('/')));
  });

  console.log('customer and admin helpers');
  await t('cssObjectPosition', () => {
    assert.equal(pc.cssObjectPosition(null), '50% 50%'); assert.equal(pc.cssObjectPosition({ y: 0 }), '50% 0%');
    assert.equal(pc.cssObjectPosition({ x: 1, y: 0.25 }), '100% 25%');
  });
  await t('shadeBands', () => {
    const b = pc.shadeBands(portrait, g.planPrint(portrait, 15, 20).crop);
    near(b.top, 5.57); near(b.bottom, 5.53); assert.equal(b.left, 0); assert.equal(b.right, 0);
    const t0 = pc.shadeBands(portrait, g.planPrint(portrait, 15, 20, { position: { y: 0 } }).crop);
    assert.equal(t0.top, 0); near(t0.bottom, 11.10);
  });
  await t('trimmedAxes', () => {
    assert.deepEqual(pc.trimmedAxes(portrait), { x: false, y: true });
    assert.deepEqual(pc.trimmedAxes(p34), { x: true, y: false });
    assert.deepEqual(pc.trimmedAxes(landscape), { x: true, y: false });
    assert.deepEqual(pc.trimmedAxes(square), { x: true, y: false });
    assert.deepEqual(pc.trimmedAxes(l43), { x: false, y: true });
  });

  console.log('server helpers');
  await t('isMissingCropColumn', () => {
    assert.equal(ps.isMissingCropColumn({ code: '42703' }), true); assert.equal(ps.isMissingCropColumn({ code: 'PGRST204' }), true);
    assert.equal(ps.isMissingCropColumn({ message: 'column image_catalog.print_crop_x does not exist' }), true);
    assert.equal(ps.isMissingCropColumn({ code: '23505' }), false); assert.equal(ps.isMissingCropColumn(null), false);
  });
  await t('loadPrintCrops', async () => {
    const ok = fake(() => ({ data: [{ id: 'a', print_crop_x: null, print_crop_y: 0.2 }, { id: 'b', print_crop_x: 0.5, print_crop_y: null }], error: null }));
    const m = await ps.loadPrintCrops(ok, ['a', 'b', 'a']);
    assert.deepEqual(Array.from(m.entries()), [['a', { x: null, y: 0.2 }]]);
    const bad = fake(() => ({ data: null, error: { code: '42703', message: 'x' } }));
    assert.equal((await ps.loadPrintCrops(bad, ['a'])).size, 0);
    const boom = { from() { throw new Error('boom'); } };
    assert.equal((await ps.loadPrintCrops(boom as any, ['a'])).size, 0);
    const many = fake(() => ({ data: [], error: null }));
    await ps.loadPrintCrops(many, Array.from({ length: 250 }, (_, i) => `id${i}`));
    assert.equal(many.calls.length, 2);
    const none = fake(() => ({ data: [], error: null }));
    await ps.loadPrintCrops(none, []); await ps.loadPrintCrops(none, [null, '']);
    assert.equal(none.calls.length, 0);
  });
  await t('resolveOrderImage', async () => {
    const catRow = { id: 'C', cloudinary_public_id: 'pawtraits/c', public_url: 'u', image_variants: null, filename: 'f.jpg' };
    const answer = (custom: any, cropErr: any = null) => (st: any) => {
      if (st.table === 'image_catalog' && /print_crop_/.test(st.select)) return cropErr ? { data: null, error: cropErr } : { data: [{ id: st.filters.id?.[0], print_crop_x: null, print_crop_y: 0.2 }], error: null };
      if (st.table === 'image_catalog' && st.select === 'frame_overlay') return { data: null, error: null };
      if (st.table === 'image_catalog') return st.filters.id === 'C' ? { data: catRow, error: null } : { data: null, error: null };
      if (st.table === 'customer_custom_images') return { data: custom, error: null };
      return { data: null, error: null };
    };
    const c1 = fake(answer(null));
    assert.equal((await resolveOrderImage(c1, 'C')).printCrop, null);
    assert.ok(!c1.calls.some((s: any) => /print_crop/.test(s.select)));
    const c2 = fake(answer(null));
    assert.deepEqual((await resolveOrderImage(c2, 'C', { printCrop: true })).printCrop, { x: null, y: 0.2 });
    const custom = { id: 'U1', pet_name: 'Rex', generated_cloudinary_id: 'g', generation_metadata: {}, generated_image_url: 'p', catalog_image_id: 'D' };
    const c3 = fake(answer(custom));
    const r3 = await resolveOrderImage(c3, 'U1', { printCrop: true });
    assert.deepEqual(r3.printCrop, { x: null, y: 0.2 });
    assert.ok(c3.calls.some((s: any) => /print_crop_/.test(s.select) && s.filters.id[0] === 'D'));
    const c4 = fake(answer({ ...custom, generation_metadata: { kind: 'mug' } }));
    assert.equal((await resolveOrderImage(c4, 'U1', { printCrop: true })).printCrop, null);
    const c5 = fake(answer(null, { code: '42703', message: 'no column' }));
    const r5 = await resolveOrderImage(c5, 'C', { printCrop: true });
    assert.equal(r5.printCrop, null); assert.equal(r5.id, 'C'); assert.equal(r5.cloudinaryPublicId, 'pawtraits/c'); assert.equal(r5.kind, 'catalog');
  });
  await t('custom pictures use the design position', () => { assert.equal(pc.CUSTOM_PICTURES_USE_DESIGN_CROP, true); });

  console.log(`print-crop: ${n} passed`);
}
main().catch(e => { console.error(e); process.exit(1); });
