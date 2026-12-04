// Run: npx tsx scripts/test-compound-print.ts   (no network, no database)
import { compoundShapeFor, planCompoundInterim, renderCompoundPrintFiles, slotPrintNeeds, type PrintDeps } from '../lib/compound/print';
import { layoutSpec, type TextMeasurer } from '../lib/compound/layout';
import { buildRenderSpec } from '../lib/compound/spec';
import { STARTER_TEMPLATES } from '../lib/compound/starters';
import { validateValues } from '../lib/compound/values';
import { createOrderItems } from '../lib/orders/order-items';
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
  const calls = { masters: [] as string[], renders: [] as string[], uploads: [] as string[] };
  const mkDeps = (over: Partial<PrintDeps> = {}): PrintDeps => ({
    resolveSpec: async () => null,
    measurer: async () => fake,
    render: async (_s, t, publicId) => { calls.renders.push(`${publicId}:${t.width}x${t.height}+${t.bleed}`); return { secureUrl: `https://cdn/${publicId}.jpg` }; },
    fetchPainting: async () => 'b64',
    makeMaster: async (_b, id) => { calls.masters.push(id); return 'm64'; },
    uploadMaster: async (_d, id) => { calls.uploads.push(id); return { publicId: `pawtraits/print-masters/${id}`, width: 3392, height: 5056 }; },
    ...over,
  });
  const interimMeta = { ...small.meta, compound: { shape: '3:4', state: 'pending' } };
  const lineOf = (spec: RenderSpec | null, imageId: string) => ({ id: 'L1', image_id: imageId, render_spec: spec, product_data: prod(30, 40), print_image_url: 'https://interim/p', self_print_file_url: 'https://interim/s', print_file_meta: interimMeta });
  const reset = () => { calls.masters.length = 0; calls.renders.length = 0; calls.uploads.length = 0; };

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
  console.error = origError;
  console.log(`compound-print: ${pass} passed`);
  if (fail) { console.log(`${fail} FAILED`); process.exit(1); }
})();
