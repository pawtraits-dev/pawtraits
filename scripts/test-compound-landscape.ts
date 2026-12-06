// Run: npx tsx scripts/test-compound-landscape.ts   (no network, no database)
// Landscape shapes (3:2 master, 4:3 patch) in the compound engine, validation, editing model and JSON helpers.
import { validateDefinition, validateOverrides } from '../lib/compound/definition';
import { applyChanges, blocksOf, findItem, hasOwnChanges, moveChanges, resetItem, resolved, type EditDoc } from '../lib/compound/edit';
import { layoutSpec, minPxFor, shapeCanvas, type TextMeasurer } from '../lib/compound/layout';
import { derivedPatch, masterLayout, resolveLayouts } from '../lib/compound/patch';
import { buildRenderSpec } from '../lib/compound/spec';
import { STARTER_TEMPLATES } from '../lib/compound/starters';
import {
  derivedShapeOf, isDerivedShape, isLandscapeShape, masterShapeFor, masterShapeOf, shapeIdSuffix, specMasterShape, specOrientation,
  type Shape, type SlotPicture, type TemplateDefinition,
} from '../lib/compound/types';
import { withBackground, withContentBox } from '../components/admin/compound/json-edit';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const near = (a: number, b: number, tol = 1e-4) => Math.abs(a - b) <= tol;
const fake: TextMeasurer = {
  measure: (text, _font, size) => ({ width: 0.6 * size * text.length, ascent: 0.7 * size, descent: /[gjpqy,]/.test(text) ? 0.2 * size : 0 }),
};
const KEYS = ['charges'];
const starter = (key: string): TemplateDefinition => clone(STARTER_TEMPLATES.find(t => t.key === key)!.definition);
const errs = (d: unknown, keys: string[] = KEYS) => { const r = validateDefinition(d, keys); return r.ok ? [] : r.errors; };
const landscape = (): TemplateDefinition => {
  const d = starter('mugshot');
  return { ...d, shapes: ['3:2', '4:3'], layouts: { '3:2': clone(d.layouts['2:3']!), '4:3': { safe: { bottom: 0.05 } } } };
};

// 1. shapeCanvas
{
  const c = (s: Shape, n: number) => JSON.stringify(shapeCanvas(s, n));
  ok('canvas 2:3', c('2:3', 2688) === JSON.stringify({ width: 1792, height: 2688 }));
  ok('canvas 3:4', c('3:4', 2688) === JSON.stringify({ width: 2016, height: 2688 }));
  ok('canvas 3:2', c('3:2', 2688) === JSON.stringify({ width: 2688, height: 1792 }));
  ok('canvas 4:3', c('4:3', 2688) === JSON.stringify({ width: 2688, height: 2016 }));
  ok('canvas 2:3 3600', c('2:3', 3600) === JSON.stringify({ width: 2400, height: 3600 }));
  ok('canvas 3:2 3600', c('3:2', 3600) === JSON.stringify({ width: 3600, height: 2400 }));
  ok('canvas 4:3 1000', c('4:3', 1000) === JSON.stringify({ width: 1000, height: 750 }));
}

// 2. minPxFor
{
  ok('minPx 3:2', near(minPxFor(12, { shape: '3:2', width: 2688, height: 1792 }), 1792 / (20 / 2.54) * 12 / 72, 1e-9));
  ok('minPx 4:3', near(minPxFor(12, { shape: '4:3', width: 2688, height: 2016 }), 2016 / (15 / 2.54) * 12 / 72, 1e-9));
  ok('minPx 2:3 unchanged', near(minPxFor(12, { shape: '2:3', width: 1792, height: 2688 }), 2688 / (30 / 2.54) * 12 / 72, 1e-9));
}

// 3. helpers
{
  ok('masterShapeOf portrait', masterShapeOf(['2:3', '3:4']) === '2:3');
  ok('masterShapeOf 3:2', masterShapeOf(['3:2']) === '3:2');
  ok('masterShapeOf mixed order', masterShapeOf(['4:3', '3:2']) === '3:2');
  ok('derivedShapeOf', derivedShapeOf(['2:3', '3:4']) === '3:4' && derivedShapeOf(['3:2', '4:3']) === '4:3' && derivedShapeOf(['2:3']) === '3:4');
  ok('isDerivedShape', isDerivedShape('3:4') && isDerivedShape('4:3') && !isDerivedShape('2:3') && !isDerivedShape('3:2'));
  ok('isLandscapeShape', isLandscapeShape('3:2') && isLandscapeShape('4:3') && !isLandscapeShape('2:3') && !isLandscapeShape('3:4'));
  ok('masterShapeFor', masterShapeFor('2:3') === '2:3' && masterShapeFor('3:4') === '2:3' && masterShapeFor('3:2') === '3:2' && masterShapeFor('4:3') === '3:2');
  ok('specMasterShape', specMasterShape({ layouts: { '2:3': {}, '3:4': {} } }) === '2:3' && specMasterShape({ layouts: { '3:2': {}, '4:3': {} } }) === '3:2' && specMasterShape({ layouts: { '4:3': {} } }) === '3:2');
  ok('specOrientation', specOrientation({ layouts: { '2:3': {} } }) === 'portrait' && specOrientation({ layouts: { '3:2': {} } }) === 'landscape');
  ok('masterLayout and derivedPatch', masterLayout(landscape()) === landscape().layouts['3:2'] || eq(masterLayout(landscape()), landscape().layouts['3:2']));
  ok('derivedPatch landscape', eq(derivedPatch(landscape()), { safe: { bottom: 0.05 } }));
  ok('derivedPatch portrait', eq(derivedPatch(starter('mugshot')), starter('mugshot').layouts['3:4']));
}

// 4. validateDefinition
{
  ok('landscape fixture ok', errs(landscape()).length === 0, errs(landscape()));
  const mixed = landscape(); mixed.shapes = ['3:2', '3:4' as Shape];
  ok('mixed shapes', errs(mixed).some(e => e.includes('may only hold')), errs(mixed));
  const noMaster = landscape(); noMaster.shapes = ['4:3'];
  ok('landscape without 3:2', errs(noMaster).some(e => e.includes('must include')), errs(noMaster));
  const odd = landscape(); odd.shapes = ['5:4' as Shape];
  ok('unknown shape', errs(odd).some(e => e.includes('may only hold')), errs(odd));
  const wrongKey = landscape(); const l = wrongKey.layouts['3:2']!; wrongKey.layouts = { '2:3': l, '4:3': { safe: { bottom: 0.05 } } };
  const wk = errs(wrongKey);
  ok('landscape master under 2:3', wk.includes('layouts.3:2 is needed') && wk.includes('layouts.2:3 does not belong in a landscape template'), wk);
  const strayPatch = landscape(); strayPatch.layouts['3:4'] = { safe: { bottom: 0.05 } };
  ok('landscape with a 3:4 patch', errs(strayPatch).some(e => e.includes('does not belong')), errs(strayPatch));
  const strayMaster = starter('mugshot'); strayMaster.layouts['3:2'] = clone(strayMaster.layouts['2:3']!);
  ok('portrait with a 3:2 key', errs(strayMaster).includes('layouts.3:2 does not belong in a portrait template'), errs(strayMaster));
  for (const t of STARTER_TEMPLATES) ok(`starter ${t.key} ok`, errs(clone(t.definition), ['charges', 'rewards', 'headlines']).length === 0, errs(clone(t.definition), ['charges', 'rewards', 'headlines']));
  const only34 = starter('mugshot'); only34.shapes = ['3:4'];
  ok('portrait without 2:3 still names 2:3', errs(only34).some(e => e.includes('2:3')), errs(only34));
  const badPatch = landscape(); badPatch.layouts['4:3'] = { items: { nope: { x: 1 } } };
  ok('4:3 patch id check', errs(badPatch).some(e => e === 'layouts.4:3.items.nope names an id the 3:2 layout does not have'), errs(badPatch));
}

// 5. resolveLayouts
{
  const d = landscape();
  const r = resolveLayouts(d);
  ok('resolve keys', eq(Object.keys(r), ['3:2', '4:3']), Object.keys(r));
  ok('4:3 safe bottom', r['4:3']!.safe.bottom === 0.05);
  ok('3:2 safe bottom', r['3:2']!.safe.bottom === 0.07);
  const boardY = (l: any) => (findItem(l, 'board') as any).box.y;
  const ov = resolveLayouts(d, { '4:3': { items: { board: { box: { y: 0.6 } } } } });
  ok('override moves only 4:3', boardY(ov['4:3']) === 0.6 && boardY(ov['3:2']) === boardY(r['3:2']) && boardY(r['4:3']) === boardY(r['3:2']), [boardY(ov['4:3']), boardY(ov['3:2'])]);
}

// 6. validateOverrides
{
  const o = validateOverrides(landscape(), { '3:4': {} });
  ok('landscape bad override key', o.length === 1 && o[0] === 'overrides.3:4 is not allowed (use all, 3:2 or 4:3)', o);
  const p = validateOverrides(starter('mugshot'), { '3:2': {} });
  ok('portrait bad override key', p.length === 1 && p[0] === 'overrides.3:2 is not allowed (use all, 2:3 or 3:4)', p);
  ok('landscape good overrides', validateOverrides(landscape(), { all: {}, '3:2': {}, '4:3': { items: { board: { box: { y: 0.5 } } } } }).length === 0);
  ok('landscape unknown id', validateOverrides(landscape(), { '4:3': { items: { zzz: { box: { y: 0.5 } } } } }).length === 1);
}

// 7. layoutSpec on a landscape spec
const slotsFor = (def: TemplateDefinition, w: number, h: number): SlotPicture[] => def.slots.map(s => ({ slot: s.id, publicId: `test/${s.id}`, width: w, height: h }));
const specFor = (def: TemplateDefinition, overrides?: any) => buildRenderSpec({
  template: { id: 't', key: 'k' }, versionId: 'v', definition: def, designId: 'd', overrides,
  values: { name_1: 'Daisy', charge: 'SNACK THIEF' }, slots: slotsFor(def, 2688, 1792),
});
{
  const spec = specFor(landscape());
  ok('spec is landscape', specOrientation(spec) === 'landscape' && specMasterShape(spec) === '3:2');
  const a = layoutSpec(spec, { shape: '3:2', width: 2688, height: 1792 }, fake);
  const b = layoutSpec(spec, { shape: '4:3', width: 2688, height: 2016 }, fake);
  ok('3:2 canvas', eq(a.canvas, { width: 2688, height: 1792 }), a.canvas);
  ok('4:3 canvas', eq(b.canvas, { width: 2688, height: 2016 }), b.canvas);
  ok('3:2 no bad_definition', !a.problems.some(p => p.code === 'bad_definition'), a.problems);
  ok('4:3 no bad_definition', !b.problems.some(p => p.code === 'bad_definition'), b.problems);
  ok('both draw ops', a.ops.length > 0 && b.ops.length > 0);
}

// 8. editing model on the landscape template
{
  const tdoc = (def: TemplateDefinition): EditDoc => ({ mode: 'template', definition: def, overrides: {} });
  const ddoc = (def: TemplateDefinition): EditDoc => ({ mode: 'design', definition: def, overrides: {} });
  const def = landscape();
  const blk = blocksOf(resolved(tdoc(def))['3:2']!, def).find(b => b.id === 'name')!;
  const nudge = (d: EditDoc, shape: Shape) => (findItem(resolved(d)[shape]!, 'name') as any).nudge;
  const patchItems = (d: EditDoc): any => (d.definition.layouts['4:3'] as any)?.items ?? {};
  const masterNudge = (d: EditDoc) => (findItem(d.definition.layouts['3:2']!, 'name') as any).nudge;

  const both = applyChanges(tdoc(def), '3:2', 'both', moveChanges(blk, 0.01, -0.02));
  ok('both writes the 3:2 master', eq(masterNudge(both), { x: 0.01, y: -0.02 }), masterNudge(both));
  ok('both: no 4:3 entry', patchItems(both).name === undefined);
  ok('both: 4:3 resolved moved', eq(nudge(both, '4:3'), { x: 0.01, y: -0.02 }));
  ok('both: no portrait keys', both.definition.layouts['2:3'] === undefined && both.definition.layouts['3:4'] === undefined);

  const only43 = applyChanges(tdoc(def), '4:3', 'shape', moveChanges(blk, 0.01, -0.02));
  ok('4:3 only: master untouched', masterNudge(only43) === undefined);
  ok('4:3 only: patch written', eq(patchItems(only43).name?.nudge, { x: 0.01, y: -0.02 }), patchItems(only43));
  ok('4:3 only: hasOwnChanges true', hasOwnChanges(only43, 'name', '4:3') && !hasOwnChanges(only43, 'name', '3:2'));
  const reset = resetItem(only43, 'name', '4:3', 'shape');
  ok('reset removes the patch entry', patchItems(reset).name === undefined);
  ok('hasOwnChanges false after reset', !hasOwnChanges(reset, 'name', '4:3'));
  ok('reset on 3:2 does nothing', eq(resetItem(only43, 'name', '3:2', 'shape').definition, only43.definition));

  const only32 = applyChanges(tdoc(def), '3:2', 'shape', moveChanges(blk, 0.01, -0.02));
  ok('3:2 only: master changes', eq(masterNudge(only32), { x: 0.01, y: -0.02 }));
  ok('3:2 only: 4:3 keeps its old value', eq(patchItems(only32).name?.nudge, { x: 0, y: 0 }), patchItems(only32));
  ok('3:2 only: 4:3 resolved unchanged', eq(nudge(only32, '4:3'), { x: 0, y: 0 }));

  const dd = applyChanges(ddoc(def), '4:3', 'shape', moveChanges(blk, 0.01, -0.02));
  ok('design: 4:3 change in overrides[4:3]', eq((dd.overrides['4:3'] as any)?.items?.name?.nudge, { x: 0.01, y: -0.02 }) && dd.overrides['3:2'] === undefined, dd.overrides);
  ok('design: template untouched', eq(dd.definition, def));
  ok('design: hasOwnChanges', hasOwnChanges(dd, 'name', '4:3'));
}

// 9. json-edit
{
  const land = JSON.stringify({ shapes: ['3:2', '4:3'], layouts: { '3:2': {} } });
  const w = JSON.parse(withBackground(land, { publicId: 'p/x', width: 150, height: 100 }));
  ok('withBackground landscape', w.layouts['3:2'].background.publicId === 'p/x' && w.layouts['2:3'] === undefined, w);
  const c = JSON.parse(withContentBox(land, { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }));
  ok('withContentBox landscape', c.layouts['3:2'].background.contentBox.w === 0.5 && c.layouts['2:3'] === undefined);
  const land2 = JSON.stringify({ shapes: ['4:3'] });
  ok('4:3 only still writes 3:2', JSON.parse(withBackground(land2, { publicId: 'q', width: 1, height: 1 })).layouts['3:2'].background.publicId === 'q');
  const port = JSON.stringify({ shapes: ['2:3', '3:4'], layouts: { '2:3': {} } });
  const pw = JSON.parse(withBackground(port, { publicId: 'p/y', width: 100, height: 150 }));
  ok('withBackground portrait', pw.layouts['2:3'].background.publicId === 'p/y' && pw.layouts['3:2'] === undefined);
  ok('no shapes key is portrait', JSON.parse(withBackground('{}', { publicId: 'z', width: 1, height: 1 })).layouts['2:3'].background.publicId === 'z');
}

// 10. public id suffix
{
  ok('suffix 2:3', shapeIdSuffix('2:3') === '2x3');
  ok('suffix 3:4', shapeIdSuffix('3:4') === '3x4');
  ok('suffix 3:2', shapeIdSuffix('3:2') === '3x2');
  ok('suffix 4:3', shapeIdSuffix('4:3') === '4x3');
}

console.log(`compound-landscape: ${pass} passed`);
if (fail > 0) { console.log(`compound-landscape: ${fail} FAILED`); process.exit(1); }
