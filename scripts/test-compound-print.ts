// Run: npx tsx scripts/test-compound-print.ts   (no network, no database)
import { compoundInterimFiles, compoundShapeFor, planCompoundInterim, renderCompoundPrintFiles, slotPrintNeeds, type PrintDeps } from '../lib/compound/print';
import { layoutSpec, type TextMeasurer } from '../lib/compound/layout';
import { buildRenderSpec } from '../lib/compound/spec';
import { STARTER_TEMPLATES } from '../lib/compound/starters';
import { validateValues } from '../lib/compound/values';
import { createOrderItems } from '../lib/orders/order-items';
import { compoundShapeForSize } from '../lib/compound/print-shape';
import { mmToPx } from '../lib/print/print-geometry';
import type { ChoiceList, RenderSpec, TemplateDefinition } from '../lib/compound/types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const fake: TextMeasurer = { measure: (text, _f, size) => ({ width: 0.6 * size * text.length, ascent: 0.7 * size, descent: /[gjpqy,]/.test(text) ? 0.2 * size : 0 }) };
const LISTS: ChoiceList[] = [
  { key: 'charges', label: 'c', options: ['SNACK THIEF'], maxLength: 40 },
  { key: 'rewards', label: 'r', options: ['ONE BISCUIT'], maxLength: 40 },
];
const starter = (key: string): TemplateDefinition => clone(STARTER_TEMPLATES.find(t => t.key === key)!.definition);
function specFor(key: string, w: number, h: number): RenderSpec {
  const def = starter(key);
  const v = validateValues(def, LISTS, { name_1: 'Daisy', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, new Date('2026-12-04T12:00:00Z'));
  if (!v.ok) throw new Error(JSON.stringify(v.errors));
  return buildRenderSpec({ template: { id: 't', key }, versionId: 'v', definition: def, designId: 'd', values: v.values, slots: def.slots.map(s => ({ slot: s.id, publicId: `test/${s.id}`, width: w, height: h })) });
}
const prod = (w: number, h: number) => ({ product_type: 'physical_print', width_cm: w, height_cm: h });

// 1. compoundShapeFor
ok('15x20 is 3:4', compoundShapeFor(prod(15, 20)) === '3:4');
ok('20x30 is 2:3', compoundShapeFor(prod(20, 30)) === '2:3');
ok('30x40 is 3:4', compoundShapeFor(prod(30, 40)) === '3:4');
ok('40x60 is 2:3', compoundShapeFor(prod(40, 60)) === '2:3');
ok('20x15 is 3:4', compoundShapeFor(prod(20, 15)) === '3:4');
ok('30x30 is null', compoundShapeFor(prod(30, 30)) === null);
ok('wide is null', compoundShapeFor(prod(20, 40)) === null);
ok('no sizes is null', compoundShapeFor({ product_type: 'physical_print' }) === null && compoundShapeFor(null) === null);

// 2. planCompoundInterim
const mug = specFor('mugshot', 1696, 2528);
const compound = { spec: mug, renders: { '2:3': 'r/23', '3:4': 'r/34' } };
const dims = (id: string) => (id === 'r/23' ? { width: 2400, height: 3600 } : id === 'r/34' ? { width: 2700, height: 3600 } : null);
const small = planCompoundInterim(compound, prod(15, 20), dims)!;
ok('small uses the 3:4 render', small.sourceId === 'r/34' && small.shape === '3:4' && Math.abs(small.plan.crop.kept - 1) < 0.01, small.plan.crop);
ok('small is pending', small.meta.compound.state === 'pending' && small.meta.mismatch === null, small.meta);
const medium = planCompoundInterim(compound, prod(20, 30), dims)!;
ok('medium uses the 2:3 render', medium.sourceId === 'r/23' && medium.shape === '2:3' && Math.abs(medium.plan.crop.kept - 1) < 0.01);
const square = planCompoundInterim(compound, prod(30, 30), dims)!;
ok('square is skipped with the sentence', square.meta.compound.state === 'skipped' && square.meta.mismatch === 'Not a 2:3 or 3:4 print: printed from the 2:3 picture' && square.sourceId === 'r/23', square.meta);
for (const [n, p] of [['small', small], ['medium', medium], ['square', square]] as const) ok(`${n} meta has no print_master key`, !('print_master' in p.meta) && p.meta.source === 'compound' && p.meta.version === 3);
ok('no 3:4 render falls back to 2:3', planCompoundInterim({ spec: mug, renders: { '2:3': 'r/23' } }, prod(15, 20), dims)!.sourceId === 'r/23');
ok('layout missing for the shape is skipped', (() => { const s2 = clone(mug); delete (s2.layouts as any)['3:4']; return planCompoundInterim({ spec: s2, renders: compound.renders }, prod(15, 20), dims)!.meta.compound.state === 'skipped'; })());
ok('no sizes or no dims gives null', planCompoundInterim(compound, { product_type: 'physical_print' }, dims) === null && planCompoundInterim(compound, prod(15, 20), () => null) === null);

// 2b. Landscape (brief 03)
ok('size to shape: portrait and landscape', compoundShapeForSize({ widthMm: 200, heightMm: 300 }) === '2:3' && compoundShapeForSize({ widthMm: 150, heightMm: 200 }) === '3:4'
  && compoundShapeForSize({ widthMm: 300, heightMm: 200 }) === '3:2' && compoundShapeForSize({ widthMm: 200, heightMm: 150 }) === '4:3' && compoundShapeForSize({ widthMm: 400, heightMm: 300 }) === '4:3');
ok('size to shape: square, wide, empty are null', compoundShapeForSize({ widthMm: 300, heightMm: 300 }) === null && compoundShapeForSize({ widthMm: 400, heightMm: 200 }) === null && compoundShapeForSize({ widthMm: 0, heightMm: 0 }) === null);
ok('landscape shapes per product', compoundShapeFor(prod(20, 30), 'landscape') === '3:2' && compoundShapeFor(prod(15, 20), 'landscape') === '4:3' && compoundShapeFor(prod(30, 40), 'landscape') === '4:3'
  && compoundShapeFor(prod(40, 60), 'landscape') === '3:2' && compoundShapeFor(prod(30, 30), 'landscape') === null && compoundShapeFor(prod(20, 40), 'landscape') === null);
ok('explicit portrait equals the default', compoundShapeFor(prod(20, 30), 'portrait') === compoundShapeFor(prod(20, 30)) && compoundShapeFor(prod(15, 20), 'portrait') === '3:4');
const land: RenderSpec = clone(mug);
land.layouts = { '3:2': clone(mug.layouts['2:3']), '4:3': clone(mug.layouts['3:4']) } as any;
land.slots = land.slots.map(sl => ({ ...sl, width: 2688, height: 1792 }));
const landC = { spec: land, renders: { '3:2': 'r32', '4:3': 'r43' } };
const landDims = (id: string) => (id === 'r32' ? { width: 3600, height: 2400 } : id === 'r43' ? { width: 3600, height: 2700 } : null);
{
  const m = planCompoundInterim(landC, prod(20, 30), landDims)!;
  ok('landscape medium: 3:2 pending, turned print', m.sourceId === 'r32' && m.meta.compound.shape === '3:2' && m.meta.compound.state === 'pending'
    && m.meta.print_mm[0] === 300 && m.meta.print_mm[1] === 200 && m.meta.orientation === 'landscape', m.meta);
  const sm = planCompoundInterim(landC, prod(15, 20), landDims)!;
  ok('landscape small: 4:3 render', sm.sourceId === 'r43' && sm.shape === '4:3' && sm.meta.compound.state === 'pending', sm.meta);
  const sq = planCompoundInterim(landC, prod(30, 30), landDims)!;
  ok('landscape square: skipped, 3:2 text', sq.meta.compound.state === 'skipped' && sq.shape === '3:2' && sq.meta.mismatch === 'Not a 3:2 or 4:3 print: printed from the 3:2 picture' && sq.sourceId === 'r32', sq.meta);
  ok('landscape without 4:3 render falls back to 3:2', planCompoundInterim({ spec: land, renders: { '3:2': 'r32' } }, prod(15, 20), landDims)!.sourceId === 'r32');
}
ok('portrait skipped message unchanged', square.meta.mismatch === 'Not a 2:3 or 3:4 print: printed from the 2:3 picture');

// 3. slotPrintNeeds
const large = { shape: '3:4' as const, width: 3543, height: 4724 };
const mugNeeds = slotPrintNeeds(layoutSpec(mug, large, fake), mug);
ok('mugshot painting 1696x2528 at Large is below 200 dpi', mugNeeds.pet1 > 0 && mugNeeds.pet1 < 200, mugNeeds);
const wanted = specFor('wanted', 1792, 2240);
const wNeeds = slotPrintNeeds(layoutSpec(wanted, large, fake), wanted);
ok('wanted painting 1792x2240 at Large is above 200 dpi', wNeeds.pet1 > 200, wNeeds);

// 4. createOrderItems
function fakeDb(tables: Record<string, any[]>, opts: { missing?: string[] } = {}) {
  const inserts: any[][] = [];
  const from = (table: string) => {
    const filters: Array<(r: any) => boolean> = [];
    let op: 'select' | 'update' = 'select'; let patch: any = null; let cols = '*';
    const api: any = {
      select: (c?: string) => { cols = c || '*'; return api; },
      eq: (c: string, v: any) => { filters.push(r => r[c] === v); return api; },
      in: (c: string, vs: any[]) => { filters.push(r => vs.includes(r[c])); return api; },
      update: (p: any) => { op = 'update'; patch = p; return api; },
      insert: (rows: any[]) => {
        inserts.push(rows);
        const bad = rows.flatMap(r => Object.keys(r)).find(k => (opts.missing || []).includes(k));
        if (bad) return { select: () => Promise.resolve({ data: null, error: { message: `Could not find the '${bad}' column of '${table}' in the schema cache`, code: 'PGRST204' } }) };
        const stored = rows.map((r, i) => ({ id: `line-${inserts.length}-${i}`, ...r }));
        (tables[table] ||= []).push(...stored);
        return { select: () => Promise.resolve({ data: stored, error: null }) };
      },
      maybeSingle: () => run().then((r: any) => ({ data: r.data?.[0] ?? null, error: r.error ?? null })),
      then: (res: any, rej: any) => run().then(res, rej),
    };
    const run = async () => {
      const hit = (tables[table] || []).filter(r => filters.every(f => f(r)));
      if (op === 'update') { hit.forEach(r => Object.assign(r, patch)); return { data: hit, error: null }; }
      const bad = cols.split(',').map(c => c.trim()).find(c => c !== '*' && (opts.missing || []).includes(c));
      if (bad) return { data: null, error: { message: `column ${table}.${bad} does not exist`, code: '42703' } };
      return { data: hit, error: null };
    };
    return api;
  };
  return { client: { from } as any, inserts };
}
const cat = { id: 'cat-1', cloudinary_public_id: 'c/1', public_url: 'https://x/1.jpg', image_variants: null, filename: 'one.jpg' };
const customCompound = { id: 'cust-1', pet_name: 'Daisy', generated_cloudinary_id: 'g/1', generated_image_url: 'https://x/g.jpg', generation_metadata: { compound: { spec: mug, renders: { '2:3': 'r/23', '3:4': 'r/34' }, slotPaintings: [] } }, catalog_image_id: null };
const snapshot = (imageId: string) => [{ productId: 'not-a-product-id', imageId, imageTitle: 'T', quantity: 1, unitPrice: 1000 }];
// An order marked "collected" needs no print file, so buildPrintFiles (Cloudinary) is never reached; the print planners are covered above.
const order = { id: 'ord-1', fulfillment_type: 'collected' };
(async () => {
  const origError = console.error; console.error = () => {};
  {
    const db = fakeDb({ image_catalog: [cat], customer_custom_images: [customCompound], order_items: [] });
    const rows = await createOrderItems(db.client, order, snapshot('cat-1'));
    ok('ordinary line has no render_spec key', !('render_spec' in db.inserts[0][0]) && !('render_spec' in rows[0]));
    ok('ordinary line row is as before', JSON.stringify(Object.keys(db.inserts[0][0]).sort()) === JSON.stringify(['image_id', 'image_ids', 'image_title', 'image_url', 'is_digital', 'is_physical', 'order_id', 'original_price', 'print_file_meta', 'print_image_url', 'product_data', 'product_id', 'quantity', 'self_print_file_url', 'total_price', 'unit_price']), Object.keys(db.inserts[0][0]));
  }
  {
    const db = fakeDb({ image_catalog: [cat], customer_custom_images: [customCompound], order_items: [] });
    const rows = await createOrderItems(db.client, order, snapshot('cust-1'));
    ok('compound custom line keeps its spec', JSON.stringify(db.inserts[0][0].render_spec) === JSON.stringify(mug) && rows.length === 1);
  }
  {
    const db = fakeDb({ image_catalog: [cat], customer_custom_images: [customCompound], order_items: [] }, { missing: ['render_spec'] });
    const rows = await createOrderItems(db.client, order, snapshot('cust-1'));
    ok('missing render_spec: lines still inserted without it', rows.length === 1 && db.inserts.length === 2 && !('render_spec' in db.inserts[1][0]));
  }
  {
    const db = fakeDb({ image_catalog: [cat], customer_custom_images: [customCompound], order_items: [] }, { missing: ['render_spec', 'print_file_meta'] });
    const rows = await createOrderItems(db.client, order, snapshot('cust-1'));
    ok('both fallbacks apply in order', rows.length === 1 && db.inserts.length >= 2 && !('render_spec' in db.inserts[db.inserts.length - 1][0]) && !('print_file_meta' in db.inserts[db.inserts.length - 1][0]));
  }
  {
    // the catalogue's compound column missing must not break an ordinary catalogue line
    const db = fakeDb({ image_catalog: [cat], order_items: [] }, { missing: ['compound'] });
    const rows = await createOrderItems(db.client, order, snapshot('cat-1'));
    ok('missing compound column: ordinary catalogue line unaffected', rows.length === 1 && !('render_spec' in db.inserts[0][0]));
  }

  // 5. renderCompoundPrintFiles
  const calls = { masters: [] as string[], renders: [] as string[], uploads: [] as string[], sleeps: 0, released: 0 };
  const mkDeps = (over: Partial<PrintDeps> = {}): PrintDeps => ({
    resolveSpec: async () => null,
    measurer: async () => fake,
    render: async (_s, t, publicId) => { calls.renders.push(`${publicId}:${t.width}x${t.height}+${t.bleed}`); return { secureUrl: `https://cdn/${publicId}.jpg` }; },
    fetchPainting: async () => 'b64',
    makeMaster: async (_b, id) => { calls.masters.push(id); return 'm64'; },
    uploadMaster: async (_d, id) => { calls.uploads.push(id); return { publicId: `pawtraits/print-masters/${id}`, width: 3392, height: 5056 }; },
    sleep: async () => { calls.sleeps++; },
    releaseImages: async () => { calls.released++; },
    ...over,
  });
  const interimMeta = { ...small.meta, compound: { shape: '3:4', state: 'pending' } };
  const lineOf = (spec: RenderSpec | null, imageId: string) => ({ id: 'L1', image_id: imageId, render_spec: spec, product_data: prod(30, 40), print_image_url: 'https://interim/p', self_print_file_url: 'https://interim/s', print_file_meta: interimMeta });
  const reset = () => { calls.masters.length = 0; calls.renders.length = 0; calls.uploads.length = 0; calls.sleeps = 0; calls.released = 0; };

  { // custom image, low dpi slot: one master, then ready
    reset();
    const cust: any = { ...clone(customCompound), id: 'cust-9' };
    const tables: any = { order_items: [lineOf(mug, 'cust-9')], customer_custom_images: [cust] };
    const db = fakeDb(tables);
    const r = await renderCompoundPrintFiles(db.client, tables.order_items[0], mkDeps());
    const row = tables.order_items[0];
    ok('custom low dpi: ready', r === 'ready', row.print_file_meta);
    ok('custom low dpi: both urls and spec_hash', row.print_image_url === 'https://cdn/L1-trim.jpg' && row.self_print_file_url === 'https://cdn/L1-bleed.jpg' && typeof row.print_file_meta.compound.spec_hash === 'string' && row.print_file_meta.compound.state === 'ready', row.print_file_meta);
    ok('custom low dpi: one master for the slot', calls.masters.length === 1 && calls.uploads[0] === 'master-cust-9-pet1' && row.print_file_meta.compound.masters[0] === 'pet1');
    ok('custom low dpi: master stored, other keys kept', cust.generation_metadata.compound.slotMasters.pet1.width === 3392 && !!cust.generation_metadata.compound.spec);
    ok('custom low dpi: trim and bleed targets', calls.renders[0] === 'L1-trim:3543x4724+0' && calls.renders[1] === 'L1-bleed:3543x4724+18', calls.renders);
    ok('meta has no print_master key', !('print_master' in row.print_file_meta) && row.print_file_meta.ai_upscaled === false && row.print_file_meta.final_dpi <= 300);
    // second line for the same picture reuses the master
    reset();
    tables.order_items.push({ ...lineOf(mug, 'cust-9'), id: 'L2' });
    await renderCompoundPrintFiles(db.client, tables.order_items[1], mkDeps());
    ok('stored master is reused', calls.masters.length === 0);
  }
  { // custom image, high dpi slot: no master
    reset();
    const w = specFor('wanted', 1792, 2240);
    const tables: any = { order_items: [lineOf(w, 'cust-8')], customer_custom_images: [{ id: 'cust-8', generation_metadata: { compound: { spec: w } } }] };
    const r = await renderCompoundPrintFiles(fakeDb(tables).client, tables.order_items[0], mkDeps());
    ok('custom high dpi: ready without a master', r === 'ready' && calls.masters.length === 0);
  }
  { // catalogue design: never a master
    reset();
    const tables: any = { order_items: [lineOf(mug, 'cat-1')], customer_custom_images: [] };
    const r = await renderCompoundPrintFiles(fakeDb(tables).client, tables.order_items[0], mkDeps());
    ok('catalogue design: ready, never a master', r === 'ready' && calls.masters.length === 0 && tables.order_items[0].print_file_meta.compound.masters.length === 0);
  }
  { // master failure is not fatal
    reset();
    const tables: any = { order_items: [lineOf(mug, 'cust-7')], customer_custom_images: [{ id: 'cust-7', generation_metadata: { compound: { spec: mug } } }] };
    const r = await renderCompoundPrintFiles(fakeDb(tables).client, tables.order_items[0], mkDeps({ makeMaster: async () => { throw new Error('gemini down'); } }));
    ok('master failure: still ready, noted', r === 'ready' && /gemini down/.test(tables.order_items[0].print_file_meta.compound.notes?.[0] ?? ''), tables.order_items[0].print_file_meta);
  }
  { // failing render: state failed, interim untouched
    reset();
    const tables: any = { order_items: [lineOf(mug, 'cat-1')], customer_custom_images: [] };
    const r = await renderCompoundPrintFiles(fakeDb(tables).client, tables.order_items[0], mkDeps({ render: async () => { throw new Error('x'.repeat(900)); } }));
    const row = tables.order_items[0];
    ok('failing render: failed, interim urls untouched', r === 'failed' && row.print_image_url === 'https://interim/p' && row.self_print_file_url === 'https://interim/s');
    ok('failing render: state and capped error', row.print_file_meta.compound.state === 'failed' && row.print_file_meta.compound.error.length === 500);
  }
  { // no spec / not a compound shape
    const t1: any = { order_items: [{ ...lineOf(null, 'cat-1') }], customer_custom_images: [] };
    ok('no render spec: failed', await renderCompoundPrintFiles(fakeDb(t1).client, t1.order_items[0], mkDeps()) === 'failed' && t1.order_items[0].print_file_meta.compound.error === 'No render spec');
    const t2: any = { order_items: [{ ...lineOf(mug, 'cat-1'), product_data: prod(30, 30) }], customer_custom_images: [] };
    ok('square product: skipped, nothing changed', await renderCompoundPrintFiles(fakeDb(t2).client, t2.order_items[0], mkDeps()) === 'skipped' && t2.order_items[0].print_image_url === 'https://interim/p');
    const t3: any = { order_items: [{ ...lineOf(null, 'cat-1') }], customer_custom_images: [] };
    ok('spec resolved from the image when the line has none', await renderCompoundPrintFiles(fakeDb(t3).client, t3.order_items[0], mkDeps({ resolveSpec: async () => mug })) === 'ready');
  }

  { // landscape spec: turned print size and landscape shape
    reset();
    const lineL = (p: any) => ({ ...lineOf(land, 'cat-1'), product_data: p });
    const t1: any = { order_items: [lineL(prod(20, 30))], customer_custom_images: [] };
    const r1 = await renderCompoundPrintFiles(fakeDb(t1).client, t1.order_items[0], mkDeps());
    const w = mmToPx(300), h = mmToPx(200);
    const m1 = t1.order_items[0].print_file_meta;
    ok('landscape 20x30: ready, 3:2 targets', r1 === 'ready' && calls.renders[0] === `L1-trim:${w}x${h}+0` && /^L1-bleed:/.test(calls.renders[1]) && calls.renders[1].startsWith(`L1-bleed:${w}x${h}+`), calls.renders);
    ok('landscape 20x30: meta', m1.compound.shape === '3:2' && m1.output_px[0] === w && m1.output_px[1] === h, m1);
    reset();
    const t2: any = { order_items: [lineL(prod(15, 20))], customer_custom_images: [] };
    const r2 = await renderCompoundPrintFiles(fakeDb(t2).client, t2.order_items[0], mkDeps());
    const m2 = t2.order_items[0].print_file_meta;
    ok('landscape 15x20: 4:3', r2 === 'ready' && m2.compound.shape === '4:3' && m2.output_px[0] === mmToPx(200) && m2.output_px[1] === mmToPx(150), m2);
  }

  // 6. Review fixes
  const { cloudinaryService } = await import('../lib/cloudinary');
  const cs: any = cloudinaryService;
  const saved = { dims: cs.getSourceDimensions, gelato: cs.getGelatoPrintUrl };
  const img: any = { compound: { spec: mug, renders: { '2:3': 'r/23', '3:4': 'r/34' } } };
  cs.getGelatoPrintUrl = async (id: string) => `https://gelato/${id}`;
  { // fix 1a: fallback meta carries the compound marker
    cs.getSourceDimensions = async () => null;
    const f = await compoundInterimFiles(img, prod(15, 20), 'o1');
    ok('fallback meta is pending', f.meta.uncropped === true && f.meta.compound?.shape === '3:4' && f.meta.compound?.state === 'pending', f.meta);
    const f2 = await compoundInterimFiles(img, prod(30, 30), 'o1');
    ok('fallback meta for a square product is skipped', f2.meta.compound?.state === 'skipped', f2.meta);
  }
  { // fix 1b: buildPrintFiles throws for a compound image -> pending marker; ordinary line stays null
    cs.getSourceDimensions = async () => { throw new Error('cloudinary down'); };
    const product = { id: '11111111-1111-1111-1111-111111111111', product_type: 'physical_print', width_cm: 15, height_cm: 20 };
    const snap = (imageId: string) => [{ productId: product.id, imageId, imageTitle: 'T', quantity: 1, unitPrice: 1000 }];
    const ship = { id: 'ord-2', fulfillment_type: 'ship' };
    const db = fakeDb({ image_catalog: [cat], customer_custom_images: [customCompound], products: [product], order_items: [] });
    const rows = await createOrderItems(db.client, ship, snap('cust-1'));
    ok('throwing build: compound line still gets a pending marker', JSON.stringify(rows[0].print_file_meta) === JSON.stringify({ compound: { shape: '3:4', state: 'pending' } }) && rows[0].print_image_url === null, rows[0].print_file_meta);
    const landCust = { ...customCompound, id: 'cust-land', generation_metadata: { compound: { spec: land, renders: landC.renders, slotPaintings: [] } } };
    const product2 = { ...product, id: '22222222-2222-2222-2222-222222222222', width_cm: 20, height_cm: 30 };
    const dbL = fakeDb({ image_catalog: [cat], customer_custom_images: [landCust], products: [product2], order_items: [] });
    const rowsL = await createOrderItems(dbL.client, ship, [{ productId: product2.id, imageId: 'cust-land', imageTitle: 'T', quantity: 1, unitPrice: 1000 }]);
    ok('throwing build: landscape marker', JSON.stringify(rowsL[0].print_file_meta) === JSON.stringify({ compound: { shape: '3:2', state: 'pending' } }), rowsL[0].print_file_meta);
    const db2 = fakeDb({ image_catalog: [cat], products: [product], order_items: [] });
    const rows2 = await createOrderItems(db2.client, ship, snap('cat-1'));
    ok('throwing build: ordinary line meta stays null', rows2.length === 1 && rows2[0].print_file_meta === null);
  }
  cs.getSourceDimensions = saved.dims; cs.getGelatoPrintUrl = saved.gelato;

  { // fix 2: a line already sent to the printer is left alone
    reset();
    const tables: any = { order_items: [{ ...lineOf(mug, 'cat-1'), orders: { id: 'o', gelato_order_id: 'G1', fulfillment_provider: 'gelato' }, fulfillment_provider: 'gelato' }], customer_custom_images: [] };
    const r = await renderCompoundPrintFiles(fakeDb(tables).client, tables.order_items[0], mkDeps());
    const row = tables.order_items[0];
    ok('sent line: skipped, nothing rendered, urls kept', r === 'skipped' && calls.renders.length === 0 && row.print_image_url === 'https://interim/p' && row.self_print_file_url === 'https://interim/s');
    ok('sent line: state recorded', row.print_file_meta.compound.state === 'sent' && row.print_file_meta.source === 'compound', row.print_file_meta);
    const t2: any = { order_items: [{ ...lineOf(mug, 'cat-1'), orders: { id: 'o', self_print_status: 'printed' } }], customer_custom_images: [] };
    ok('self-printed line: skipped as sent', await renderCompoundPrintFiles(fakeDb(t2).client, t2.order_items[0], mkDeps()) === 'skipped' && t2.order_items[0].print_file_meta.compound.state === 'sent');
    const t3: any = { order_items: [{ ...lineOf(mug, 'cat-1'), orders: { id: 'o', gelato_order_id: null } }], customer_custom_images: [] };
    ok('open line still renders', await renderCompoundPrintFiles(fakeDb(t3).client, t3.order_items[0], mkDeps()) === 'ready');
  }

  { // fix 4 and 5: lock, parallel masters
    reset();
    const pairDef = starter('wanted-pair');
    const pv = validateValues(pairDef, LISTS, { name_1: 'Daisy', name_2: 'Rex', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, new Date('2026-12-04T12:00:00Z'));
    if (!pv.ok) throw new Error(JSON.stringify(pv.errors));
    const two = buildRenderSpec({ template: { id: 't', key: 'wanted-pair' }, versionId: 'v', definition: pairDef, designId: 'd', values: pv.values, slots: pairDef.slots.map(sl => ({ slot: sl.id, publicId: `test/${sl.id}`, width: 700, height: 900 })) });
    // both slots need a master at Large; count concurrency
    const needsBoth = slotPrintNeeds(layoutSpec(two, large, fake), two);
    let live = 0, peak = 0;
    const slow = async (_b: string, id: string) => { live++; peak = Math.max(peak, live); await new Promise(r => setTimeout(r, 20)); live--; calls.masters.push(id); return 'm64'; };
    const cust: any = { id: 'cust-5', generation_metadata: { compound: { spec: two } } };
    const tables: any = { order_items: [lineOf(two, 'cust-5')], customer_custom_images: [cust] };
    const r = await renderCompoundPrintFiles(fakeDb(tables).client, tables.order_items[0], mkDeps({ makeMaster: slow }));
    const need = Object.keys(needsBoth).filter(k => needsBoth[k] < 200).length;
    ok('masters made in parallel', need === 2 && peak === 2 && calls.masters.length === 2, { need, peak });
    ok('both masters stored in one go, lock released', r === 'ready' && Object.keys(cust.generation_metadata.compound.slotMasters).length === 2 && cust.print_master_status === null && cust.print_master_started_at === null, cust);
    ok('release called after rendering', calls.released === 1);
  }
  { // a fresh lock held by another run: wait, then use the masters that run made
    reset();
    const cust: any = { id: 'cust-6', print_master_status: 'rendering', print_master_started_at: new Date().toISOString(), generation_metadata: { compound: { spec: mug } } };
    const tables: any = { order_items: [lineOf(mug, 'cust-6')], customer_custom_images: [cust] };
    const other = { slot: 'pet1', publicId: 'pawtraits/print-masters/other', width: 3392, height: 5056 };
    const r = await renderCompoundPrintFiles(fakeDb(tables).client, tables.order_items[0], mkDeps({
      sleep: async () => { calls.sleeps++; cust.generation_metadata.compound.slotMasters = { pet1: other }; cust.print_master_status = null; },
    }));
    ok('held lock: waited, no Gemini call, other run\'s master used', r === 'ready' && calls.sleeps === 1 && calls.masters.length === 0 && tables.order_items[0].print_file_meta.compound.masters[0] === 'pet1', tables.order_items[0].print_file_meta);
  }
  { // a lock that never clears: no Gemini call, noted, still ready
    reset();
    const cust: any = { id: 'cust-4', print_master_status: 'rendering', print_master_started_at: new Date().toISOString(), generation_metadata: { compound: { spec: mug } } };
    const tables: any = { order_items: [lineOf(mug, 'cust-4')], customer_custom_images: [cust] };
    const r = await renderCompoundPrintFiles(fakeDb(tables).client, tables.order_items[0], mkDeps());
    ok('stuck lock: no duplicate Gemini call', r === 'ready' && calls.masters.length === 0 && calls.sleeps === 24 && /another run/.test(tables.order_items[0].print_file_meta.compound.notes?.[0] ?? ''), tables.order_items[0].print_file_meta);
    reset();
    const old: any = { id: 'cust-3', print_master_status: 'rendering', print_master_started_at: new Date(Date.now() - 11 * 60_000).toISOString(), generation_metadata: { compound: { spec: mug } } };
    const t2: any = { order_items: [lineOf(mug, 'cust-3')], customer_custom_images: [old] };
    await renderCompoundPrintFiles(fakeDb(t2).client, t2.order_items[0], mkDeps());
    ok('expired lock is taken over', calls.masters.length === 1 && calls.sleeps === 0);
  }
  { // fix 6: bare ids only
    const { renderPublicId } = await import('../lib/compound/print');
    ok('renderPublicId accepts a bare id only', renderPublicId('a/b') === 'a/b' && renderPublicId(null) === null && renderPublicId('') === null);
  }
  console.error = origError;
  console.log(`compound-print: ${pass} passed`);
  if (fail) { console.log(`${fail} FAILED`); process.exit(1); }
})();
