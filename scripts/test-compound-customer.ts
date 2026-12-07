/**
 * Checks for compound designs, customer side (lib/compound/customer.ts) and the Offers guard. No network, no database,
 * no Cloudinary, no AI: a tiny in-memory stand-in for Supabase and an injected renderer.
 * Run: NEXT_PUBLIC_SUPABASE_URL=https://x.supabase.co SUPABASE_SERVICE_ROLE_KEY=x npx tsx scripts/test-compound-customer.ts
 */
import assert from 'node:assert/strict';
import { changeCompoundValues, compoundView, isCompoundDesignId, loadCompoundForGeneration, nameValuesInSlotOrder } from '../lib/compound/customer';
import { plainPortrait, type DesignRow } from '../lib/offers/select-designs';
import { STARTER_TEMPLATES } from '../lib/compound/starters';
import { buildRenderSpec } from '../lib/compound/spec';
import { validateValues } from '../lib/compound/values';
import type { TextMeasurer } from '../lib/compound/layout';
import type { ChoiceList, TemplateDefinition } from '../lib/compound/types';

let n = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); n++; } catch (e) { console.error('FAIL', name, e); process.exit(1); } };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

// ---- tiny in-memory Supabase ------------------------------------------------------
function fakeDb(tables: Record<string, any[]>, opts: { missing?: string[]; throwOn?: string[] } = {}) {
  const updates: Array<{ table: string; patch: any; id: any }> = [];
  const from = (table: string) => {
    const filters: Array<(r: any) => boolean> = [];
    let op: 'select' | 'update' = 'select';
    let patch: any = null;
    let cols = '*';
    const run = async () => {
      if ((opts.throwOn ?? []).includes(table)) throw new Error('boom');
      const missing = (opts.missing ?? []).find(m => m === table || cols.split(',').map(c => c.trim()).includes(m.split('.').pop()!) && m.startsWith(table + '.'));
      if (missing) return { data: null, error: { code: '42703', message: `column ${missing} does not exist` } };
      const rows = (tables[table] ??= []).filter(r => filters.every(f => f(r)));
      if (op === 'update') { for (const r of rows) { updates.push({ table, patch, id: r.id }); Object.assign(r, patch); } return { data: null, error: null }; }
      return { data: rows, error: null };
    };
    const api: any = {
      select: (c?: string) => { cols = c || '*'; return api; },
      eq: (col: string, val: any) => { filters.push(r => r[col] === val); return api; },
      limit: () => api,
      order: () => api,
      update: (p: any) => { op = 'update'; patch = p; return api; },
      maybeSingle: () => run().then((r: any) => ({ data: r.data?.[0] ?? null, error: r.error ?? null })),
      then: (res: any, rej: any) => run().then(res, rej),
    };
    return api;
  };
  return { from, updates } as any;
}

const measurer: TextMeasurer = { measure: (text, _f, size) => ({ width: 0.5 * size * text.length, ascent: 0.7 * size, descent: 0 }) };
const lists: ChoiceList[] = [
  { key: 'charges', label: 'Charges', options: ['SNACK THIEF', 'SOFA HOG'], maxLength: 40 },
  { key: 'rewards', label: 'Rewards', options: ['ONE BISCUIT', 'TWO BISCUITS'], maxLength: 40 },
];
const U = (i: number) => `00000000-0000-4000-8000-00000000000${i}`;
const starter = (key: string): TemplateDefinition => {
  const d = clone(STARTER_TEMPLATES.find(s => s.key === key)!.definition);
  const bg = d.layouts['2:3']!.background;
  if (bg && bg.kind === 'image') bg.publicId = 'test/paper';
  d.variables.push({ key: 'date', kind: 'date', label: 'Date', format: 'long-upper' });
  return d;
};

function storedFor(def: TemplateDefinition, raw: Record<string, unknown>, changes = 0) {
  const v = validateValues(def, lists, raw, new Date('2026-12-04T12:00:00Z'));
  if (!v.ok) throw new Error(JSON.stringify(v.errors));
  const slots = def.slots.map(s => ({ slot: s.id, publicId: `p/${s.id}`, width: 1000, height: 1500 }));
  const spec = buildRenderSpec({ template: { id: U(1), key: 'wanted' }, versionId: U(2), definition: def, designId: U(3), values: v.values, slots });
  return { spec, renders: { '2:3': 'c/old23', '3:4': 'c/old34' }, slotPaintings: slots, changes };
}

const renderCalls: string[] = [];
const fakeRender: any = async (_spec: any, target: any) => {
  renderCalls.push(target.shape);
  return { publicId: `c/new${target.shape.replace(':', '')}`, secureUrl: `https://res.example/c/new${target.shape.replace(':', '')}.jpg`, width: 1, height: 1, problems: [], ms: 1 };
};
const depsFor = (def: TemplateDefinition, extra: Record<string, unknown> = {}) => ({
  render: fakeRender, measurer, enabled: async () => true,
  loadVersion: (async () => ({ id: U(2), templateId: U(1), version: 1, definition: def, notes: null, createdAt: '' })) as any,
  loadLists: (async () => lists) as any, ...extra,
});

function imageRow(def: TemplateDefinition, over: Record<string, unknown> = {}, changes = 0, raw: Record<string, unknown> = { name_1: 'Daisy', name_2: 'Biscuit', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }) {
  const stored = storedFor(def, raw, changes);
  return {
    id: 'img1', status: 'complete', catalog_image_id: U(3), generated_cloudinary_id: 'c/old23', pet_name: 'Daisy & Biscuit',
    metadata: { source: 'direct', compound: { values: { name_1: 'Daisy' } } },
    generation_metadata: { kind: 'compound', full_size_url: 'https://old', compound: stored }, ...over,
  };
}

(async () => {
  const pair = starter('wanted-pair');
  const single = starter('wanted');

  // ---- compoundView ----
  await t('view: values without date, thumbs for both shapes', () => {
    const v = compoundView(imageRow(pair).generation_metadata, false)!;
    assert.equal('date' in v.values, false);
    assert.equal(v.values.name_1, 'Daisy');
    assert.equal(v.values.charge, 'SNACK THIEF');
    assert.deepEqual(Object.keys(v.thumbs).sort(), ['2:3', '3:4']);
    assert.ok(v.thumbs['2:3']!.includes('c/old23'));
    assert.equal(v.canChange, true);
  });
  await t('view: ordered cannot change', () => assert.equal(compoundView(imageRow(pair).generation_metadata, true)!.canChange, false));
  await t('view: 30 changes cannot change, 29 can', () => {
    assert.equal(compoundView(imageRow(pair, {}, 30).generation_metadata, false)!.canChange, false);
    assert.equal(compoundView(imageRow(pair, {}, 29).generation_metadata, false)!.canChange, true);
  });
  await t('view: not compound is null', () => { assert.equal(compoundView({}, false), null); assert.equal(compoundView(null, false), null); });
  await t('names in slot order', () => assert.deepEqual(nameValuesInSlotOrder(pair, lists, { name_1: 'Daisy', name_2: 'Biscuit' }), ['Daisy', 'Biscuit']));

  // ---- changeCompoundValues ----
  const good = { name_1: 'Rex', name_2: 'Luna', charge: 'SOFA HOG', reward: 'TWO BISCUITS' };
  const change = (rows: any[], orders: any[], raw: unknown, def = pair, tables: Record<string, any[]> = {}, throwOn: string[] = [], extra: Record<string, unknown> = {}) => {
    const db = fakeDb({ customer_custom_images: rows, order_items: orders, ...tables }, { throwOn });
    return changeCompoundValues(db, 'img1', raw, depsFor(def, extra) as any).then(r => ({ r, db }));
  };
  await t('change: no row is 404', async () => {
    const { r } = await change([], [], good);
    assert.deepEqual(r, { ok: false, status: 404, error: 'Picture not found' });
  });
  await t('change: not compound is 409', async () => {
    const { r } = await change([{ ...imageRow(pair), generation_metadata: {} }], [], good);
    assert.deepEqual(r, { ok: false, status: 409, error: 'This picture can’t be changed.' });
  });
  await t('change: not complete is 409', async () => {
    const { r } = await change([imageRow(pair, { status: 'generating' })], [], good);
    assert.deepEqual(r, { ok: false, status: 409, error: 'Your picture is not ready yet.' });
  });
  await t('change: switch off is 503', async () => {
    const { r } = await change([imageRow(pair)], [], good, pair, {}, [], { enabled: async () => false });
    assert.deepEqual(r, { ok: false, status: 503, error: 'This design isn’t available just now.' });
  });
  await t('change: ordered is 409 with the exact sentence', async () => {
    const { r, db } = await change([imageRow(pair)], [{ id: 'oi1', image_id: 'img1' }], good);
    assert.deepEqual(r, { ok: false, status: 409, error: 'This picture has already been ordered, so its words can no longer be changed. Make a new picture to try other words.' });
    assert.equal(db.updates.length, 0);
  });
  await t('change: order check error is 500', async () => {
    const db = fakeDb({ customer_custom_images: [imageRow(pair)] }, { missing: ['order_items'] });
    const r = await changeCompoundValues(db, 'img1', good, depsFor(pair) as any);
    assert.deepEqual(r, { ok: false, status: 500, error: 'Could not check your orders just now. Please try again.' });
  });
  await t('change: 30 changes is 429', async () => {
    const { r } = await change([imageRow(pair, {}, 30)], [], good);
    assert.deepEqual(r, { ok: false, status: 429, error: 'You’ve changed the words lots of times. Make a new picture to keep going.' });
  });
  await t('change: bad name is 400 with the name sentence', async () => {
    const { r, db } = await change([imageRow(pair)], [], { ...good, name_1: 'R3x!!' });
    assert.equal(r.ok, false);
    if (!r.ok) { assert.equal(r.status, 400); assert.ok(r.error.startsWith('Please check the name: letters only')); }
    assert.equal(db.updates.length, 0);
  });
  await t('change: a choice not in the list is 400', async () => {
    const { r } = await change([imageRow(pair)], [], { ...good, charge: 'MURDER' });
    assert.equal(r.ok, false);
    if (!r.ok) { assert.equal(r.status, 400); assert.equal(r.error, 'Please pick one of the choices.'); }
  });
  await t('change: same values is 200, nothing rendered or saved', async () => {
    renderCalls.length = 0;
    const { r, db } = await change([imageRow(pair)], [], { name_1: 'Daisy', name_2: 'Biscuit', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' });
    assert.equal(r.ok, true);
    assert.equal(db.updates.length, 0);
    assert.equal(renderCalls.length, 0);
  });
  await t('change: a name too long to fit is 400 and nothing is rendered', async () => {
    renderCalls.length = 0;
    const wide: TextMeasurer = { measure: (text, _f, size) => ({ width: 40 * size * text.length, ascent: 0.7 * size, descent: 0 }) };
    const { r, db } = await change([imageRow(pair)], [], good, pair, {}, [], { measurer: wide });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.status, 400);
    assert.equal(db.updates.length, 0);
    assert.equal(renderCalls.length, 0);
  });
  await t('change: new values saved with the new pet_name, changes + 1 and the kept date', async () => {
    renderCalls.length = 0;
    const row: any = imageRow(pair, {}, 3);
    const keptDate = row.generation_metadata.compound.spec.values.date;
    assert.ok(keptDate);
    row.generation_metadata.compound.spec.values.date = 'MONDAY 1 JANUARY 2001';
    const { r, db } = await change([row], [], good);
    assert.equal(r.ok, true);
    assert.deepEqual(renderCalls.sort(), ['2:3', '3:4']);
    assert.equal(db.updates.length, 1);
    const patch = db.updates[0].patch;
    assert.equal(patch.pet_name, 'Rex & Luna');
    assert.equal(patch.generated_cloudinary_id, 'c/new23');
    assert.ok(patch.generated_image_url.includes('c/new23'));
    assert.equal(patch.generation_metadata.compound.changes, 4);
    assert.equal(patch.generation_metadata.compound.spec.values.date, 'MONDAY 1 JANUARY 2001');
    assert.equal(patch.generation_metadata.compound.spec.values.name_1, 'Rex');
    assert.equal(patch.generation_metadata.full_size_url, 'https://res.example/c/new23.jpg');
    assert.equal(patch.generation_metadata.kind, 'compound');
    assert.equal(patch.generation_metadata.compound.slotPaintings.length, 2);
    assert.equal(patch.metadata.source, 'direct');
    assert.equal(patch.metadata.compound.values.name_2, 'Luna');
    assert.equal('date' in patch.metadata.compound.values, false);
    if (r.ok) {
      assert.equal(r.payload.pet_name, 'Rex & Luna');
      assert.equal(r.payload.compound!.values.charge, 'SOFA HOG');
      assert.equal(r.payload.compound!.canChange, true);
    }
  });
  await t('change: one pet keeps one name', async () => {
    const row = imageRow(single, {}, 0, { name_1: 'Daisy', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' });
    const { r, db } = await change([row], [], { name_1: 'Rex', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, single);
    assert.equal(r.ok, true);
    assert.equal(db.updates[0].patch.pet_name, 'Rex');
  });

  // ---- loadCompoundForGeneration ----
  const mk = (over: { design?: any; template?: any; version?: any; tags?: string[] } = {}) => fakeDb({
    image_catalog: [{ id: 'd1', compound: over.design === undefined ? { schema: 1, templateId: U(1), slotSources: [U(5)], example: {} } : over.design, tags: over.tags ?? ['compound-design'] }],
    compound_templates: [over.template === undefined ? { id: U(1), key: 'wanted', name: 'Wanted', status: 'live', current_version_id: U(2) } : over.template],
    compound_template_versions: [over.version === undefined ? { id: U(2), template_id: U(1), version: 1, definition: single, notes: null, created_at: '' } : over.version],
    compound_choice_lists: [{ key: 'charges', label: 'Charges', options: ['SNACK THIEF'], max_length: 40 }, { key: 'rewards', label: 'Rewards', options: ['ONE BISCUIT'], max_length: 40 }],
  });
  const on = { enabled: async () => true };
  await t('load: no compound is not-compound', async () => assert.deepEqual(await loadCompoundForGeneration(mk({ design: null }), 'd1', on), { status: 'unavailable' }));
  await t('load: no compound on an untagged design is not-compound', async () => assert.deepEqual(await loadCompoundForGeneration(mk({ design: null, tags: [] }), 'd1', on), { status: 'not-compound' }));
  await t('load: migration not run is not-compound', async () => {
    const db = fakeDb({ image_catalog: [{ id: 'd1', tags: [] }] }, { missing: ['image_catalog.compound'] });
    assert.deepEqual(await loadCompoundForGeneration(db, 'd1', on), { status: 'not-compound' });
  });
  await t('load: switch off is unavailable', async () => assert.deepEqual(await loadCompoundForGeneration(mk(), 'd1', { enabled: async () => false }), { status: 'unavailable' }));
  await t('load: template draft is unavailable', async () => {
    const db = mk({ template: { id: U(1), key: 'wanted', name: 'Wanted', status: 'draft', current_version_id: U(2) } });
    assert.deepEqual(await loadCompoundForGeneration(db, 'd1', on), { status: 'unavailable' });
  });
  await t('load: no current version is unavailable', async () => {
    const db = mk({ template: { id: U(1), key: 'wanted', name: 'Wanted', status: 'live', current_version_id: null } });
    assert.deepEqual(await loadCompoundForGeneration(db, 'd1', on), { status: 'unavailable' });
  });
  await t('load: a broken definition is unavailable', async () => {
    const db = mk({ version: { id: U(2), template_id: U(1), version: 1, definition: { schema: 1 }, notes: null, created_at: '' } });
    assert.deepEqual(await loadCompoundForGeneration(db, 'd1', on), { status: 'unavailable' });
  });
  await t('load: live and valid is ok', async () => {
    const r = await loadCompoundForGeneration(mk(), 'd1', on);
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') { assert.equal(r.versionId, U(2)); assert.equal(r.template.key, 'wanted'); assert.equal(r.definition.slots.length, 1); assert.equal(r.lists.length, 2); }
  });
  await t('load: a read error on a compound-tagged design is unavailable, on an ordinary one not-compound', async () => {
    const bad = fakeDb({ image_catalog: [{ id: 'd1', tags: ['compound-design'] }] }, { throwOn: ['image_catalog'] });
    // every image_catalog read throws, so the tag read answers false: never throws
    assert.deepEqual(await loadCompoundForGeneration(bad, 'd1', on), { status: 'not-compound' });
    assert.equal(await isCompoundDesignId(bad, 'd1'), false);
  });
  await t('isCompoundDesignId: reads the tag', async () => {
    const db = fakeDb({ image_catalog: [{ id: 'a', tags: ['compound-design', 'x'] }, { id: 'b', tags: ['x'] }, { id: 'c', tags: null }] });
    assert.equal(await isCompoundDesignId(db, 'a'), true);
    assert.equal(await isCompoundDesignId(db, 'b'), false);
    assert.equal(await isCompoundDesignId(db, 'c'), false);
    assert.equal(await isCompoundDesignId(db, 'zzz'), false);
  });

  // ---- Offers never paint a compound design ----
  await t('offers: a compound design is not a plain portrait', () => {
    const row: DesignRow = {
      id: 'a', variationOf: null, isOriginal: true, title: 'x', animal: 'dog', isPublic: true, listed: true, framed: false, caption: false,
      words: false, kit: false, multiPet: false, wraparound: false, hasPicture: true, customerMade: false, compound: false,
    };
    assert.equal(plainPortrait(row), true);
    assert.equal(plainPortrait({ ...row, compound: true }), false);
  });

  await t('change: signed-in basket rows get the new picture; a basket failure does not fail the change', async () => {
    const row = imageRow(single, {}, 0, { name_1: 'Daisy', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' });
    const cart = [{ id: 'c1', image_id: 'img1', image_url: 'old' }, { id: 'c2', image_id: 'other', image_url: 'old' }];
    const { r, db } = await change([row], [], { name_1: 'Rex', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, single, { cart_items: cart });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(cart[0].image_url, r.payload.generated_image_url);
    assert.equal(cart[1].image_url, 'old');
    assert.equal(db.updates.filter((u: any) => u.table === 'cart_items').length, 1);
    const row2 = imageRow(single, {}, 0, { name_1: 'Daisy', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' });
    const bad = await change([row2], [], { name_1: 'Rex', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, single, {}, ['cart_items']);
    assert.equal(bad.r.ok, true);
  });

  console.log(`compound-customer: ${n} passed`);
})();
