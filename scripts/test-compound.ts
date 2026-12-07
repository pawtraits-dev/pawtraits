// Run: npx tsx scripts/test-compound.ts   (no network)
import fs from 'fs';
import path from 'path';
import { validateDefinition, validateOverrides } from '../lib/compound/definition';
import { applyPatch, resolveLayouts } from '../lib/compound/patch';
import { applyCase, fillContent, formatLongUpperDate, validateValues, cleanCompoundName } from '../lib/compound/values';
import { editorGeometry, layoutSpec, minPxFor, shapeCanvas, type DrawOp, type LayoutResult, type TextMeasurer } from '../lib/compound/layout';
import { buildRenderSpec, customerFitMessage, fitProblems, specHash, stableStringify } from '../lib/compound/spec';
import { nodeMeasurer } from '../lib/compound/render-server';
import { customerVariables } from '../lib/compound/values';
import { photoLabels, totalPets } from '../lib/compound/pets';
import { NEWSPAPER_FIXTURE, STARTER_TEMPLATES } from '../lib/compound/starters';
import type { ChoiceList, DesignCompound, RenderSpec, Shape, SlotPicture, TemplateDefinition } from '../lib/compound/types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };
const near = (a: number, b: number, tol = 1) => Math.abs(a - b) <= tol;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

const fake: TextMeasurer = {
  measure: (text, _font, size) => ({ width: 0.6 * size * text.length, ascent: 0.7 * size, descent: /[gjpqy,]/.test(text) ? 0.2 * size : 0 }),
};
const list = (key: string, options: string[]): ChoiceList => ({ key, label: key, options, maxLength: 40 });
const LISTS: ChoiceList[] = [
  list('charges', ['SNACK THIEF', 'SOFA HOG', 'SOCK BANDIT']),
  list('rewards', ['ONE BISCUIT', 'TWO BISCUITS', 'NO QUESTIONS ASKED']),
  list('headlines', ['{name} TERRORISES LOCAL SQUIRRELS', '{name} DENIES ALL KNOWLEDGE OF MISSING SAUSAGES']),
];
const starter = (key: string): TemplateDefinition => clone(STARTER_TEMPLATES.find(t => t.key === key)!.definition);
const withPaper = (def: TemplateDefinition): TemplateDefinition => {
  const d = clone(def);
  const bg = d.layouts['2:3']!.background;
  if (bg && bg.kind === 'image') bg.publicId = 'test/paper';
  return d;
};
const NOW = new Date('2026-12-04T12:00:00Z');
const pics = (def: TemplateDefinition, w: number, h: number): SlotPicture[] => def.slots.map(s => ({ slot: s.id, publicId: `test/${s.id}`, width: w, height: h }));
function specFor(def: TemplateDefinition, raw: Record<string, unknown>, w: number, h: number, overrides?: DesignCompound['overrides']): RenderSpec {
  const v = validateValues(def, LISTS, raw, NOW);
  if (!v.ok) throw new Error('values: ' + JSON.stringify(v.errors));
  return buildRenderSpec({ template: { id: 't', key: 'k' }, versionId: 'v', definition: def, designId: 'd', overrides, values: v.values, slots: pics(def, w, h) });
}
const run = (spec: RenderSpec, shape: Shape, bleed?: number): LayoutResult => {
  const c = shapeCanvas(shape, shape === '2:3' ? 2688 : 2688);
  return layoutSpec(spec, { shape, width: c.width, height: c.height, bleed }, fake);
};
const texts = (r: LayoutResult, id: string) => r.ops.filter((o): o is Extract<DrawOp, { op: 'text' }> => o.op === 'text' && o.id === id);
const pictures = (r: LayoutResult) => r.ops.filter((o): o is Extract<DrawOp, { op: 'picture' }> => o.op === 'picture');
const errs = (r: ReturnType<typeof validateDefinition>) => (r.ok ? [] : r.errors);

// 1. validateDefinition
for (const t of STARTER_TEMPLATES) {
  const r = validateDefinition(t.definition, ['charges', 'rewards']);
  ok(`starter ${t.key} is valid`, r.ok, errs(r));
}
ok('starter with empty background gives the warning', (() => { const r = validateDefinition(starter('wanted'), ['charges', 'rewards']); return r.ok && r.warnings.includes('No background picture yet'); })());
ok('starter with a background picture has no warning', (() => { const r = validateDefinition(withPaper(starter('wanted')), ['charges', 'rewards']); return r.ok && r.warnings.length === 0; })());
ok('newspaper fixture is valid', validateDefinition(NEWSPAPER_FIXTURE, ['headlines']).ok, errs(validateDefinition(NEWSPAPER_FIXTURE, ['headlines'])));
ok('missing choice list is named', errs(validateDefinition(starter('wanted'), [])).some(e => e.includes('charges')));
const bad = (name: string, edit: (d: any) => void, needle?: string) => {
  const d = starter('wanted'); edit(d);
  const e = errs(validateDefinition(d, ['charges', 'rewards']));
  ok(name, e.length > 0 && (!needle || e.some(x => x.includes(needle))), e);
};
bad('duplicated id', d => { d.layouts['2:3'].layers[0].items[1].cells[0].id = 'wanted'; }, 'used twice');
bad('unknown placeholder', d => { d.layouts['2:3'].layers[0].items[2].content = '{nmae_1}'; }, 'nmae_1');
bad('frame slot:pet9', d => { d.layouts['2:3'].layers[0].frame = 'slot:pet9'; }, 'pet9');
bad('second picture row', d => { d.layouts['2:3'].layers[0].items.push({ id: 'photos2', type: 'row', gap: 0, cells: [{ id: 'p2', type: 'picture', slot: 'pet1', width: 0.3, aspect: 0.8 }] }); }, 'only one row');
bad('size.max 0.9', d => { d.layouts['2:3'].layers[0].items[0].size.max = 0.9; }, 'size.max');
bad('slot with no name variable', d => { d.variables = d.variables.filter((v: any) => v.kind !== 'name'); }, 'name variable');
bad('shapes without 2:3', d => { d.shapes = ['3:4']; }, '2:3');
bad('3:4 patch naming an unknown id', d => { d.layouts['3:4'] = { items: { nope: { width: 0.5 } } }; }, 'nope');
bad('five slots', d => { d.slots = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, label: id })); }, 'slots');
bad('spot_colour before duotone', d => { d.layouts['2:3'].layers[0].items[1].cells[0].effects = [d.layouts['2:3'].layers[0].items[1].cells[0].effects[1]]; }, 'duotone');
bad('unknown colour', d => { d.layouts['2:3'].layers[0].items[0].colour = 'nope'; }, 'colour');
bad('slot never drawn', d => { d.slots.push({ id: 'pet2', label: 'x' }); d.variables.push({ key: 'name_2', kind: 'name', label: 'x', maxLength: 10, slot: 'pet2' }); }, 'never draws');
bad('background fit', d => { d.layouts['2:3'].background.fit = 'tile'; }, 'fit');
ok('3:4 patch that breaks the layout is reported', (() => { const d = starter('wanted'); d.layouts['3:4'] = { items: { wanted: { size: { max: 0.9 } } } }; return errs(validateDefinition(d, ['charges', 'rewards'])).some(e => e.startsWith('layouts.3:4')); })());
ok('overrides: valid and invalid', (() => {
  const d = starter('wanted');
  return validateOverrides(d, { all: { items: { poster: { box: { h: 0.8 } } } } }).length === 0
    && validateOverrides(d, { all: { items: { nope: {} } } }).length > 0
    && validateOverrides(d, { '4:5': {} }).length > 0
    && validateOverrides(d, { '2:3': { items: { name: { size: { max: 0.9 } } } } }).length > 0
    && validateOverrides(d, undefined).length === 0;
})());

// 2. patches
{
  const d = withPaper(starter('wanted'));
  const base = d.layouts['2:3']!;
  const p = applyPatch(base, { items: { poster: { box: { y: 0.1 }, id: 'zzz', type: 'picture' } } });
  const st: any = p.layers[0];
  ok('patch merges box key by key', st.box.y === 0.1 && st.box.x === 0 && st.box.w === 1 && st.box.h === 0.88);
  ok('patch never changes id or type', st.id === 'poster' && st.type === 'stack');
  ok('patch does not alter the original', (base.layers[0] as any).box.y === 0.06);
  ok('background null', applyPatch(base, { background: null }).background === null);
  ok('background merges', (applyPatch(base, { background: { fit: 'cover' } }).background as any).fit === 'cover' && (applyPatch(base, { background: { fit: 'cover' } }).background as any).publicId === 'test/paper');
  ok('background object used when layout has none', (applyPatch(starter('mugshot').layouts['2:3']!, { background: { kind: 'colour', colour: '#000000' } }).background as any)?.kind === 'colour');
  const cell: any = (applyPatch(base, { items: { photo1: { width: 0.4, focus: { y: 0.1 } } } }).layers[0] as any).items[1].cells[0];
  ok('row cell patched by id', cell.width === 0.4 && cell.focus.y === 0.1 && cell.focus.x === 0.5);
  ok('safe merged', applyPatch(base, { safe: { top: 0.1 } }).safe.top === 0.1 && applyPatch(base, { safe: { top: 0.1 } }).safe.left === 0.03);
  ok('unknown patch id ignored', JSON.stringify(applyPatch(base, { items: { nothing: { width: 1 } } })) === JSON.stringify(base));
  const d2 = clone(d);
  d2.layouts['3:4'] = { items: { poster: { box: { y: 0.01 } }, wanted: { size: { max: 0.1 } } } };
  const r = resolveLayouts(d2, { all: { items: { poster: { box: { y: 0.02 } } } }, '3:4': { items: { poster: { box: { y: 0.03 } } } } });
  ok('resolve order: template, design all, design shape', (r['2:3']!.layers[0] as any).box.y === 0.02 && (r['3:4']!.layers[0] as any).box.y === 0.03 && (r['3:4']!.layers[0] as any).items[0].size.max === 0.1 && (r['3:4']!.layers[0] as any).items[0].size.minPt === 24);
  ok('resolve: template 3:4 patch alone', (resolveLayouts(d2)['3:4']!.layers[0] as any).box.y === 0.01 && (resolveLayouts(d2)['2:3']!.layers[0] as any).box.y === 0.06);
}

// 3. validateValues
{
  const d = starter('wanted');
  const v = (raw: Record<string, unknown>, now = NOW, def = d, lists = LISTS) => validateValues(def, lists, raw, now);
  const good = v({ name_1: 'daisy', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }) as any;
  ok('daisy becomes Daisy', good.ok && good.values.name_1 === 'Daisy');
  ok('Sir Wigglesworth accepted', (v({ name_1: 'Sir Wigglesworth' }) as any).ok);
  ok('17 letters is a name error', (v({ name_1: 'abcdefghijklmnopq' }) as any).errors?.name_1?.startsWith('Please check the name'));
  ok('rude word is an error', (v({ name_1: 'Shit' }) as any).errors?.name_1?.startsWith('Please check the name'));
  ok('R2D2 is an error', !!(v({ name_1: 'R2D2' }) as any).errors?.name_1);
  ok('missing name', (v({}) as any).errors.name_1 === 'Please add your pet’s name.' && (v({ name_1: '   ' }) as any).errors.name_1 === 'Please add your pet’s name.');
  ok('braces in a name are never accepted', !!(v({ name_1: 'Da{date}sy' }) as any).errors?.name_1 && !!(v({ name_1: '{name}' }) as any).errors?.name_1);
  ok('charge missing gives the default', (v({ name_1: 'Daisy' }) as any).values.charge === 'SNACK THIEF');
  ok('SOFA HOG accepted', (v({ name_1: 'Daisy', charge: 'SOFA HOG' }) as any).values.charge === 'SOFA HOG');
  ok('two spaces is a choice error', (v({ name_1: 'Daisy', charge: 'SOFA  HOG' }) as any).errors.charge === 'Please pick one of the choices.');
  ok('missing list is a _design error', (v({ name_1: 'Daisy' }, NOW, d, LISTS.filter(l => l.key !== 'charges')) as any).errors._design === 'This design isn’t available just now.');
  ok('unknown keys ignored', (v({ name_1: 'Daisy', bogus: 'x' }) as any).ok && !('bogus' in (v({ name_1: 'Daisy', bogus: 'x' }) as any).values));
  const np = NEWSPAPER_FIXTURE;
  ok('date is computed, not taken from raw', (validateValues(np, LISTS, { name_1: 'Daisy', date: 'x' }, NOW) as any).values.date === 'FRIDAY 4 DECEMBER 2026');
  ok('date in London time across midnight', formatLongUpperDate(new Date('2026-06-30T23:30:00Z')) === 'WEDNESDAY 1 JULY 2026');
}

// 4. fillContent
{
  const vals = { name_1: 'Daisy', charge: 'SNACK THIEF', date: 'FRIDAY 4 DECEMBER 2026', headline: '{name} TERRORISES LOCAL SQUIRRELS' };
  ok('fill charge', fillContent('NOTORIOUS {charge}', vals).text === 'NOTORIOUS SNACK THIEF');
  ok('{name} alias', fillContent('Hi {name}', vals).text === 'Hi Daisy');
  ok('option holding {name}', fillContent('{headline}', vals).text === 'Daisy TERRORISES LOCAL SQUIRRELS');
  const u = fillContent('A {nope} B', vals);
  ok('unknown removed and listed, spaces collapsed', u.text === 'A B' && u.unknown.length === 1 && u.unknown[0] === 'nope');
  ok('applyCase', applyCase('Daisy', 'upper') === 'DAISY' && applyCase('Daisy', 'none') === 'Daisy' && applyCase('Daisy') === 'Daisy');
}

// 5. wanted single 2:3
{
  const d = withPaper(starter('wanted'));
  const spec = specFor(d, { name_1: 'daisy', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, 960, 1200);
  const r = run(spec, '2:3');
  ok('wanted: no problems', r.problems.length === 0, r.problems);
  const kinds = r.ops.map(o => o.op);
  const firstInk = kinds.findIndex(k => k === 'text' || k === 'line' || k === 'stroke-rect');
  ok('op order: background, picture, then ink', kinds[0] === 'background' && kinds[1] === 'picture' && firstInk === 2 && kinds.slice(2).every(k => k !== 'background' && k !== 'picture' && k !== 'fill'), kinds);
  const pic = pictures(r)[0];
  ok('picture aspect 0.8', near(pic.dest.w / pic.dest.h, 0.8, 0.01));
  ok('picture no wider than 0.58 of content', pic.dest.w <= 0.58 * r.content.w + 0.01);
  ok('WANTED is above the picture', r.inkBoxes.wanted.y + r.inkBoxes.wanted.h <= pic.dest.y);
  const lastInk = r.inkBoxes.footer;
  const top = r.inkBoxes.wanted.y, bottom = lastInk.y + lastInk.h;
  const B = { y: r.content.y + 0.06 * r.content.h, h: 0.88 * r.content.h };
  ok('stack is centred in its box', near((top + bottom) / 2, B.y + B.h / 2, 1.5), [(top + bottom) / 2, B.y + B.h / 2]);
  ok('two plates', r.plates.length === 2 && r.plates.map(p => p.colour).sort().join() === '#1c1008,#7a160e', r.plates);
  ok('colours resolved to hex', r.ops.every(o => o.op === 'fill' ? /^#[0-9a-f]{6}$/.test(o.colour) : true) && pictures(r)[0].effects.every(e => e.type === 'vignette' || (/^#/.test(e.black) && /^#/.test(e.white))));
  ok('spot mid resolved from the accent colour', (pictures(r)[0].effects[1] as any).mid === '#7a160e');
  ok('name is upper case', texts(r, 'name')[0].text === 'DAISY');
  ok('border stroke exists', r.ops.some(o => o.op === 'stroke-rect'));
}

// 6. wanted pair 2:3
{
  const d = withPaper(starter('wanted-pair'));
  const spec = specFor(d, { name_1: 'Daisy', name_2: 'Sir Wigglesworth', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, 960, 1200);
  const r = run(spec, '2:3');
  ok('pair: no problems', r.problems.length === 0, r.problems);
  const [a, b] = pictures(r);
  ok('pair: equal heights', near(a.dest.h, b.dest.h, 0.01));
  const mid = r.content.x + r.content.w / 2, off = 0.225 * r.content.w;
  ok('pair: centres', near(a.dest.x + a.dest.w / 2, mid - off) && near(b.dest.x + b.dest.w / 2, mid + off), [a.dest, b.dest, mid, off]);
  const n1 = texts(r, 'name1')[0], n2 = texts(r, 'name2')[0];
  ok('pair: names on one baseline', near(n1.baseline, n2.baseline, 0.01));
  ok('pair: long name smaller', n2.sizePx < n1.sizePx);
  ok('pair: long name not too small', !r.problems.some(p => p.code === 'too_small'));
  ok('pair: charge text', texts(r, 'charge')[0].text === 'THE SNACK THIEF GANG');
}

// 7. flex (the brief said box.h 0.5; with minHeight 0.25 that leaves too little room, so 0.8 is used for the shrinking case)
{
  const d = withPaper(starter('wanted'));
  const base = run(specFor(d, { name_1: 'Daisy' }, 960, 1200), '2:3');
  const r5 = run(specFor(d, { name_1: 'Daisy' }, 960, 1200, { all: { items: { poster: { box: { h: 0.8 } } } } }), '2:3');
  ok('flex: picture shrinks, no problem', r5.problems.length === 0 && pictures(r5)[0].dest.h < pictures(base)[0].dest.h, r5.problems);
  const r3 = run(specFor(d, { name_1: 'Daisy' }, 960, 1200, { all: { items: { poster: { box: { h: 0.3 } } } } }), '2:3');
  ok('flex: no_room on photos', r3.problems.some(p => p.code === 'no_room' && p.itemId === 'photos'), r3.problems);
}

// 8. wanted 3:4
{
  const d = withPaper(starter('wanted'));
  const r = run(specFor(d, { name_1: 'Daisy' }, 960, 1200), '3:4');
  ok('3:4: canvas 2016x2688', r.canvas.width === 2016 && r.canvas.height === 2688);
  const bgOp: any = r.ops[0];
  ok('3:4: background covers canvas', bgOp.op === 'background' && bgOp.rect.x === 0 && bgOp.rect.w === 2016 && bgOp.rect.h === 2688 && bgOp.crop === null);
  ok('3:4: content width 0.88 of canvas', near(r.content.w, 0.88 * 2016, 0.01));
  ok('3:4: no problems', r.problems.length === 0, r.problems);
}

// 9. mugshot
{
  const d = starter('mugshot');
  const spec = specFor(d, { name_1: 'Daisy', charge: 'SNACK THIEF' }, 687, 1024);
  const r = layoutSpec(spec, { shape: '2:3', width: 683, height: 1024 }, fake);
  const photo = pictures(r)[0];
  const s = photo.dest.w / photo.crop.w;
  const frame = { x: photo.dest.x - photo.crop.x * s, y: photo.dest.y - photo.crop.y * s, w: 687 * s, h: 1024 * s };
  ok('mugshot: no problems', r.problems.length === 0, r.problems);
  ok('mugshot: name ink top at 0.708 of the slot frame', near(r.inkBoxes.name.y, frame.y + 0.708 * frame.h, 1), [r.inkBoxes.name.y, frame.y + 0.708 * frame.h]);
  const board = ['name', 'rule', 'charge_label', 'charge'].map(k => r.inkBoxes[k]);
  ok('mugshot: board ink between 0.27 and 0.72', board.every(b => b.x >= frame.x + 0.27 * frame.w - 1 && b.x + b.w <= frame.x + 0.72 * frame.w + 1));
  ok('mugshot: photo is a bleed picture covering the canvas', photo.dest.w === 683 && photo.dest.h === 1024 && photo.dest.x === 0);
  for (const nm of ['Daisy', 'Sir Wigglesworth']) {
    const sp = specFor(d, { name_1: nm, charge: 'SNACK THIEF' }, 687, 1024);
    const r34 = layoutSpec(sp, { shape: '3:4', width: 768, height: 1024 }, fake);
    ok(`mugshot 3:4 ${nm}: no safe-area problem`, !r34.problems.some(p => p.code === 'outside_safe_area'), r34.problems);
    ok(`mugshot 3:4 ${nm}: one plate`, r34.plates.length === 1 && r34.plates[0].colour === '#f2f0ea');
    ok(`mugshot 3:4 ${nm}: no problems`, r34.problems.length === 0, r34.problems);
  }
}

// 10. too small
{
  const d = withPaper(starter('wanted'));
  const r = run(specFor(d, { name_1: 'Daisy' }, 960, 1200, { all: { items: { name: { width: 0.05 } } } }), '2:3');
  const p = r.problems.find(x => x.code === 'too_small' && x.itemId === 'name');
  ok('narrow name is too_small', !!p, r.problems);
  const spec = specFor(d, { name_1: 'Daisy' }, 960, 1200, { all: { items: { name: { width: 0.05 } } } });
  ok('name message', customerFitMessage(r.problems, spec) === 'That name is too long to fit on the picture. Try a shorter one.');
  const specC = specFor(d, { name_1: 'Daisy' }, 960, 1200, { all: { items: { charge: { width: 0.05 } } } });
  const rc = run(specC, '2:3');
  ok('charge too_small', rc.problems.some(x => x.code === 'too_small' && x.itemId === 'charge'), rc.problems);
  ok('charge message', customerFitMessage(rc.problems, specC) === 'Those words don’t fit this design. Please choose another.');
  ok('no problems gives null; other problems give the generic message', customerFitMessage([], spec) === null && customerFitMessage([{ code: 'bad_definition', message: 'x' }], spec) === 'This design isn’t available just now.');
  ok('minPxFor', near(minPxFor(12, { shape: '2:3', width: 1792, height: 2688 }), 2688 / (30 / 2.54) * 12 / 72, 1e-9));
}

// 11. bleed
{
  const d = withPaper(starter('wanted'));
  const rw = run(specFor(d, { name_1: 'Daisy' }, 960, 1200), '2:3', 20);
  ok('bleed: canvas grows by 40', rw.canvas.width === 1792 + 40 && rw.canvas.height === 2688 + 40 && rw.trim.x === 20 && rw.trim.w === 1792);
  ok('bleed: background covers the canvas', (rw.ops[0] as any).rect.w === 1832 && (rw.ops[0] as any).rect.h === 2728);
  const rm = layoutSpec(specFor(starter('mugshot'), { name_1: 'Daisy' }, 687, 1024), { shape: '2:3', width: 683, height: 1024, bleed: 20 }, fake);
  const ph = pictures(rm)[0];
  ok('bleed: mugshot photo covers the canvas', ph.dest.x === 0 && ph.dest.y === 0 && ph.dest.w === 723 && ph.dest.h === 1064);
}

// 12. newspaper
{
  const spec = specFor(NEWSPAPER_FIXTURE, { name_1: 'Sir Wigglesworth', headline: '{name} DENIES ALL KNOWLEDGE OF MISSING SAUSAGES' }, 960, 1200);
  const r = run(spec, '2:3');
  ok('newspaper: no problems', r.problems.length === 0, r.problems);
  ok('newspaper: headline is 2 lines', texts(r, 'headline').length === 2 && texts(r, 'headline')[0].text.startsWith('SIR'));
  ok('newspaper: date', texts(r, 'date')[0].text === 'FRIDAY 4 DECEMBER 2026');
  const col = texts(r, 'column');
  const photo = pictures(r)[0];
  ok('newspaper: column has 3+ lines inside the row', col.length >= 3 && col.every(c => c.baseline + 0.2 * c.sizePx <= photo.dest.y + photo.dest.h + 1e-6), col.length);
  ok('newspaper: picture has a duotone', photo.effects.length === 1 && photo.effects[0].type === 'duotone');
}

// 13. specHash
{
  const d = withPaper(starter('wanted'));
  const spec = specFor(d, { name_1: 'Daisy' }, 960, 1200);
  const h = specHash(spec);
  const reordered = JSON.parse(JSON.stringify({ layouts: spec.layouts, slots: spec.slots, colours: spec.colours, values: spec.values, designId: spec.designId, templateVersionId: spec.templateVersionId, templateKey: spec.templateKey, templateId: spec.templateId, schema: spec.schema }));
  ok('hash: key order does not matter', specHash(reordered) === h);
  ok('hash: one value changed', specHash({ ...spec, values: { ...spec.values, name_1: 'Dasiy' } }) !== h);
  ok('hash: 16 lower-case hex', /^[0-9a-f]{16}$/.test(h), h);
  ok('stableStringify sorts keys', stableStringify({ b: 1, a: { d: 1, c: [2, { z: 1, y: 2 }] } }) === '{"a":{"c":[2,{"y":2,"z":1}],"d":1},"b":1}');
}

// 14. buildRenderSpec
{
  const d = starter('wanted-pair');
  const v = (validateValues(d, LISTS, { name_1: 'Daisy', name_2: 'Biscuit' }, NOW) as any).values;
  const rev: SlotPicture[] = [{ slot: 'pet2', publicId: 'b', width: 1, height: 1 }, { slot: 'pet1', publicId: 'a', width: 1, height: 1 }];
  const spec = buildRenderSpec({ template: { id: 't', key: 'wanted-pair' }, versionId: 'v', definition: d, designId: 'x', values: v, slots: rev });
  ok('spec: slots in template order', spec.slots[0].slot === 'pet1' && spec.slots[1].slot === 'pet2');
  ok('spec: both shapes', !!spec.layouts['2:3'] && !!spec.layouts['3:4'] && spec.colours.ink === '#1c1008' && spec.templateKey === 'wanted-pair');
  let threw = false;
  try { buildRenderSpec({ template: { id: 't', key: 'k' }, versionId: 'v', definition: d, designId: 'x', values: v, slots: [rev[1]] }); } catch (e: any) { threw = e.message === 'Missing picture for slot pet2'; }
  ok('spec: missing slot throws', threw);
}

// 15. every charge x reward fits, pair, long name
{
  const d = withPaper(starter('wanted-pair'));
  let all: unknown[] = [];
  for (const c of LISTS[0].options) for (const w of LISTS[1].options) {
    const spec = specFor(d, { name_1: 'Sir Wigglesworth', name_2: 'Sir Wigglesworth', charge: c, reward: w }, 960, 1200);
    all = all.concat(fitProblems(spec, fake));
  }
  ok('pair: every charge and reward fits', all.length === 0, all.slice(0, 3));
  const single = withPaper(starter('wanted'));
  let s: unknown[] = [];
  for (const c of LISTS[0].options) for (const w of LISTS[1].options) s = s.concat(fitProblems(specFor(single, { name_1: 'Sir Wigglesworth', charge: c, reward: w }, 960, 1200), fake));
  ok('single: every charge and reward fits', s.length === 0, s.slice(0, 3));
  const mug: unknown[] = [];
  for (const c of LISTS[0].options) mug.push(...fitProblems(specFor(starter('mugshot'), { name_1: 'Sir Wigglesworth', charge: c }, 687, 1024), fake));
  ok('mugshot: every charge fits', mug.length === 0, mug.slice(0, 3));
}

// 16. empty content
{
  const d = withPaper(starter('wanted'));
  const spec = specFor(d, { name_1: 'Daisy' }, 960, 1200);
  const full = run(spec, '2:3');
  const spec2 = clone(spec);
  (spec2.layouts['2:3']!.layers[0] as any).items[6].content = '{nobody}';
  const r = run(spec2, '2:3');
  ok('empty text makes no op', texts(r, 'footer').length === 0 && texts(full, 'footer').length === 1);
  ok('empty text is reported as unknown variable', r.problems.some(p => p.code === 'unknown_variable' && p.itemId === 'footer'));
  (spec2.layouts['2:3']!.layers[0] as any).items[6].content = '   ';
  const r2 = run(spec2, '2:3');
  ok('blank text makes no height', texts(r2, 'footer').length === 0 && r2.problems.length === 0 && r2.inkBoxes.footer === undefined);
  ok('layout of missing layout and missing slot never throws', (() => {
    const s3 = clone(spec); delete s3.layouts['3:4']; s3.slots = [];
    const a = run(s3, '3:4'); const b = run(s3, '2:3');
    return a.problems.length === 1 && b.problems.some(p => p.code === 'missing_slot');
  })());
}

// 17. pinned layout output (made from the engine before `nudge` existed; never regenerate after changing lib/)
const PIN_FILE = path.join(__dirname, 'fixtures', 'compound-layout-pin.json');
const pinString = (r: LayoutResult) => JSON.stringify({ canvas: r.canvas, trim: r.trim, content: r.content, ops: r.ops, plates: r.plates, inkBoxes: r.inkBoxes, problems: r.problems });
function pinCases(): Record<string, string> {
  const out: Record<string, string> = {};
  const defs: Array<{ key: string; def: TemplateDefinition }> = [
    // the pin was made before landscape templates; new starters are tested elsewhere
    ...STARTER_TEMPLATES.filter(t => ['mugshot', 'wanted', 'wanted-pair'].includes(t.key)).map(t => ({ key: t.key, def: withPaper(t.definition) })),
    { key: 'newspaper', def: withPaper(NEWSPAPER_FIXTURE) },
  ];
  for (const { key, def } of defs) {
    const raw: Record<string, unknown> = {};
    for (const v of def.variables) {
      if (v.kind === 'name') raw[v.key] = v.key === 'name_2' ? 'Biscuit' : 'Daisy';
      else if (v.kind === 'choice') raw[v.key] = LISTS.find(l => l.key === v.list)!.options[0];
    }
    for (const shape of ['2:3', '3:4'] as Shape[]) {
      if (!def.shapes.includes(shape)) continue;
      out[`${key}|${shape}|0`] = pinString(run(specFor(def, raw, 1792, 2688), shape));
      if (key === 'mugshot' && shape === '2:3') out[`${key}|${shape}|30`] = pinString(run(specFor(def, raw, 1792, 2688), shape, 30));
    }
  }
  return out;
}
{
  const cases = pinCases();
  if (process.env.WRITE_PIN === '1') {
    fs.mkdirSync(path.dirname(PIN_FILE), { recursive: true });
    fs.writeFileSync(PIN_FILE, JSON.stringify(cases, null, 1) + '\n');
    console.log('pin written');
  } else {
    const stored = JSON.parse(fs.readFileSync(PIN_FILE, 'utf8')) as Record<string, string>;
    ok('pinned: same set of cases', Object.keys(stored).sort().join() === Object.keys(cases).sort().join());
    for (const k of Object.keys(cases)) ok(`pinned ${k}`, stored[k] === cases[k]);
  }
}

// 18. nudge
{
  const setNudge = (spec: RenderSpec, id: string, n: { x: number; y: number }, shape: Shape = '2:3') => {
    const visit = (o: any) => { if (o.id === id) o.nudge = n; (o.items ?? []).forEach(visit); (o.cells ?? []).forEach(visit); };
    spec.layouts[shape]!.layers.forEach(visit);
    return spec;
  };
  const d = withPaper(starter('wanted'));
  const mk = () => specFor(d, { name_1: 'Daisy', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, 960, 1200);
  const base = run(mk(), '2:3');
  const deep = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  const zero = mk();
  for (const id of ['wanted', 'name', 'charge', 'reward', 'footer']) setNudge(zero, id, { x: 0, y: 0 });
  const rz = run(zero, '2:3');
  ok('nudge 0,0 changes nothing', deep(rz.ops, base.ops) && deep(rz.inkBoxes, base.inkBoxes) && deep(rz.problems, base.problems));

  const rn = run(setNudge(mk(), 'reward', { x: 0.1, y: -0.05 }), '2:3');
  const rb = texts(base, 'reward'), rt = texts(rn, 'reward');
  ok('reward nudge moves each op', rt.length > 0 && rt.length === rb.length && rt.every((o, i) => near(o.x - rb[i].x, 0.1 * base.content.w, 0.01) && near(o.baseline - rb[i].baseline, -0.05 * base.content.h, 0.01)));
  ok('reward nudge leaves every other op alone', deep(rn.ops.filter(o => !(o.op === 'text' && o.id === 'reward')), base.ops.filter(o => !(o.op === 'text' && o.id === 'reward'))));
  ok('places.reward.rect equals inkBoxes.reward', deep(rn.places.reward.rect, rn.inkBoxes.reward) && rn.places.reward.kind === 'text');

  const rr = run(setNudge(mk(), 'rule', { x: 0.05, y: 0.02 }), '2:3');
  const l0: any = base.ops.find(o => o.op === 'line' && o.id === 'rule'), l1: any = rr.ops.find(o => o.op === 'line' && o.id === 'rule');
  const dxr = 0.05 * base.content.w, dyr = 0.02 * base.content.h;
  ok('rule nudge moves x1 x2 y1 y2', near(l1.x1 - l0.x1, dxr, 0.01) && near(l1.x2 - l0.x2, dxr, 0.01) && near(l1.y1 - l0.y1, dyr, 0.01) && near(l1.y2 - l0.y2, dyr, 0.01));
  ok('rule nudge moves only the rule', deep(rr.ops.filter(o => !(o.op === 'line' && o.id === 'rule')), base.ops.filter(o => !(o.op === 'line' && o.id === 'rule'))) && rr.places.rule.kind === 'rule' && deep(rr.places.rule.rect, rr.inkBoxes.rule));

  const rp = run(setNudge(mk(), 'photo1', { x: 0.03, y: 0.04 }), '2:3');
  const p0 = pictures(base)[0], p1 = pictures(rp)[0];
  const b0: any = base.ops.find(o => o.op === 'stroke-rect' && o.id === 'photo1_border'), b1: any = rp.ops.find(o => o.op === 'stroke-rect' && o.id === 'photo1_border');
  const dxp = 0.03 * base.content.w, dyp = 0.04 * base.content.h;
  ok('picture cell nudge moves dest and border by the same amount', near(p1.dest.x - p0.dest.x, dxp, 0.01) && near(p1.dest.y - p0.dest.y, dyp, 0.01) && near(b1.rect.x - b0.rect.x, dxp, 0.01) && near(b1.rect.y - b0.rect.y, dyp, 0.01));
  ok('picture cell nudge keeps size and crop', deep(p1.crop, p0.crop) && p1.dest.w === p0.dest.w && p1.dest.h === p0.dest.h && rp.places.photo1.kind === 'cell-picture' && deep(rp.places.photo1.rect, p1.dest));

  const rf = run(setNudge(mk(), 'footer', { x: 0, y: 0.2 }), '2:3');
  ok('footer pushed below the safe area is reported', !base.problems.some(x => x.code === 'outside_safe_area') && rf.problems.some(x => x.code === 'outside_safe_area' && x.itemId === 'footer'), rf.problems);

  const ns = () => specFor(NEWSPAPER_FIXTURE, { name_1: 'Sir Wigglesworth', headline: '{name} DENIES ALL KNOWLEDGE OF MISSING SAUSAGES' }, 960, 1200);
  const n0 = run(ns(), '2:3'), n1 = run(setNudge(ns(), 'column', { x: 0, y: 0.02 }), '2:3');
  ok('clipped text cell keeps the same lines when nudged', texts(n0, 'column').length >= 3 && texts(n1, 'column').length === texts(n0, 'column').length && texts(n1, 'column').every((o, i) => o.text === texts(n0, 'column')[i].text));

  const mspec = specFor(starter('mugshot'), { name_1: 'Daisy', charge: 'SNACK THIEF' }, 687, 1024);
  const rm = layoutSpec(mspec, { shape: '2:3', width: 683, height: 1024 }, fake);
  const ph = pictures(rm)[0], sc = ph.dest.w / ph.crop.w;
  const sf = { x: ph.dest.x - ph.crop.x * sc, y: ph.dest.y - ph.crop.y * sc, w: 687 * sc, h: 1024 * sc };
  ok('places: photo is a picture covering the canvas', rm.places.photo.kind === 'picture' && deep(rm.places.photo.rect, { x: 0, y: 0, w: 683, h: 1024 }));
  ok('places: board is a stack in the slot frame', rm.places.board.kind === 'stack' && ['x', 'y', 'w', 'h'].every(k => near((rm.places.board.frame as any)[k], (sf as any)[k], 1e-6)), rm.places.board);
  ok('places: name is text with the board frame', rm.places.name.kind === 'text' && deep(rm.places.name.frame, rm.places.board.frame));
  const sfl = mspec.layouts['2:3']!.safe;
  ok('safe matches layout.safe on trim', near(rm.safe.x, rm.trim.x + sfl.left * rm.trim.w, 1e-6) && near(rm.safe.y, rm.trim.y + sfl.top * rm.trim.h, 1e-6) && near(rm.safe.w, rm.trim.w * (1 - sfl.left - sfl.right), 1e-6) && near(rm.safe.h, rm.trim.h * (1 - sfl.top - sfl.bottom), 1e-6));

  const g = editorGeometry(rm);
  const before = JSON.stringify(rm.places);
  const dec = (n: number) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-9;
  const allNums = (o: any): number[] => typeof o === 'number' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(allNums) : [];
  ok('editorGeometry keys', Object.keys(g).sort().join() === 'canvas,content,places,safe,trim');
  ok('editorGeometry rounds to one decimal and does not mutate', allNums(g).every(dec) && JSON.stringify(rm.places) === before && Object.keys(g.places).sort().join() === Object.keys(rm.places).sort().join());
}

// 19. nudge in definitions and patches
{
  const withN = (n: unknown) => { const d = starter('wanted'); (d.layouts['2:3']!.layers[0] as any).items[0].nudge = n; return errs(validateDefinition(d, ['charges', 'rewards'])); };
  ok('nudge valid', withN({ x: 0.2, y: -0.1 }).length === 0, withN({ x: 0.2, y: -0.1 }));
  for (const [nm, v] of [['x out of range', { x: 2, y: 0 }], ['y missing', { x: 0.1 }], ['a string', 'up']] as Array<[string, unknown]>) {
    ok(`nudge invalid: ${nm}`, withN(v).some(e => e.includes('.nudge')), withN(v));
  }
  const rule = starter('wanted'); (rule.layouts['2:3']!.layers[0] as any).items.find((i: any) => i.type === 'rule').nudge = { x: 5, y: 0 };
  ok('rule nudge validated', errs(validateDefinition(rule, ['charges', 'rewards'])).some(e => e.includes('.nudge')));
  const cell = starter('wanted'); (cell.layouts['2:3']!.layers[0] as any).items[1].cells[0].nudge = { x: 0, y: -3 };
  ok('picture cell nudge validated', errs(validateDefinition(cell, ['charges', 'rewards'])).some(e => e.includes('.nudge')));
  const d = starter('wanted'); (d.layouts['2:3']!.layers[0] as any).items[0].nudge = { x: 0.1, y: 0.2 };
  const pl: any = applyPatch(d.layouts['2:3']!, { items: { wanted: { nudge: { y: 0.3 } } } });
  ok('applyPatch merges nudge', JSON.stringify(pl.layers[0].items[0].nudge) === JSON.stringify({ x: 0.1, y: 0.3 }), pl.layers[0].items[0].nudge);
  ok('validateOverrides accepts a nudge', validateOverrides(starter('mugshot'), { '3:4': { items: { name: { nudge: { x: 0, y: 0.01 } } } } }).length === 0);
}

// 20. a moved picture with no border is still checked against the safe area (review fix)
{
  const d: any = JSON.parse(JSON.stringify(NEWSPAPER_FIXTURE));
  const findCell = (o: any): any => { if (!o || typeof o !== 'object') return null; if (o.type === 'picture' && o.id === 'photo1') return o; for (const v of Object.values(o)) { const f = findCell(v); if (f) return f; } return null; };
  const cell = findCell(d.layouts['2:3']);
  ok('newspaper photo1 found and has no border', !!cell && !cell.border);
  cell.nudge = { x: 0.9, y: 0 };
  const r = run(specFor(d, { name_1: 'Daisy', headline: '{name} DENIES ALL KNOWLEDGE OF MISSING SAUSAGES' }, 960, 1200), '2:3');
  ok('nudged picture off the page is reported', r.problems.some((p: any) => p.itemId === 'photo1'), r.problems);
}

// 21. commas in compound names ("RUSSELL, JACK")
{
  ok('comma name kept', cleanCompoundName('RUSSELL, JACK') === 'RUSSELL, JACK', cleanCompoundName('RUSSELL, JACK'));
  ok('comma spacing tidied', cleanCompoundName('russell,jack') === 'Russell, Jack', cleanCompoundName('russell,jack'));
  ok('no comma: same as pet names', cleanCompoundName('sir wigglesworth') === 'Sir Wigglesworth');
  for (const bad of [',JACK', 'JACK,', 'JACK,,RUSSELL', 'JACK, R2D2', 'A VERY LONG NAME, WITH MORE']) ok(`comma name refused: ${bad}`, cleanCompoundName(bad) === null);
  ok('rude word across a comma refused', cleanCompoundName('SH, IT') === null);
  const vr = validateValues(starter('mugshot'), [{ key: 'charges', label: 'Charges', options: ['SNACK THIEF'], maxLength: 14 } as any], { name_1: 'RUSSELL, JACK' });
  ok('validateValues accepts a comma name', vr.ok && (vr as any).values.name_1 === 'RUSSELL, JACK', vr);
}

// 22. mugshot pair (landscape, one slot, two pets)
{
  const MUGSHOT_PAIR = starter('mugshot-pair');
  const r = validateDefinition(MUGSHOT_PAIR, ['charges']);
  ok('pair: valid with no errors', r.ok, errs(r));
  ok('pair: resolved layouts are exactly 3:2 and 4:3', JSON.stringify(Object.keys(resolveLayouts(MUGSHOT_PAIR)).sort()) === JSON.stringify(['3:2', '4:3']), Object.keys(resolveLayouts(MUGSHOT_PAIR)));
  const cv = customerVariables(MUGSHOT_PAIR, LISTS);
  const by = (k: string) => cv.find(v => v.key === k);
  ok('pair: name_1 is pet 1 (slotIndex 0), name_2 pet 2 (slotIndex 1)', by('name_1')?.slotIndex === 0 && by('name_2')?.slotIndex === 1, cv);
  ok('pair: name labels', by('name_1')?.label === 'Left pet’s name' && by('name_2')?.label === 'Right pet’s name');
  ok('pair: two charge choices from the charges list', ['charge_1', 'charge_2'].every(k => by(k)?.kind === 'choice' && JSON.stringify(by(k)?.options) === JSON.stringify(LISTS[0].options)) && by('charge_1')?.label === 'Left pet’s charge' && by('charge_2')?.label === 'Right pet’s charge', cv);
  ok('pair: totalPets 2, photoLabels', totalPets(MUGSHOT_PAIR) === 2 && JSON.stringify(photoLabels(MUGSHOT_PAIR)) === JSON.stringify(['Left pet', 'Right pet']));
  const raw = { name_1: 'SIR WIGGLESWORTH', name_2: 'SIR WIGGLESWORTH', charge_1: 'SNACK THIEF', charge_2: 'SOFA HOG' };
  const spec = specFor(MUGSHOT_PAIR, raw, 2688, 1792);
  for (const [shape, h] of [['3:2', 1792], ['4:3', 2016]] as Array<[Shape, number]>) {
    const lr = layoutSpec(spec, { shape, width: 2688, height: h }, fake);
    ok(`pair: no problems at ${shape} (fake measurer)`, lr.problems.length === 0, lr.problems);
  }
  // real fonts: every charge and the longest name on both boards, both shapes
  for (const charge of ['SNACK THIEF', 'SOFA HOG', 'SOCK BANDIT', 'TREAT SMUGGLER']) {
    // built directly: the test lists do not hold TREAT SMUGGLER (14 characters, the real list's maximum)
    const sp = buildRenderSpec({ template: { id: 't', key: 'k' }, versionId: 'v', definition: clone(MUGSHOT_PAIR), designId: 'd',
      values: { name_1: 'SIR WIGGLESWORTH', name_2: 'SIR WIGGLESWORTH', charge_1: charge, charge_2: charge }, slots: pics(MUGSHOT_PAIR, 2688, 1792) });
    ok(`pair: fitProblems empty with real fonts (${charge})`, fitProblems(sp, nodeMeasurer).length === 0, fitProblems(sp, nodeMeasurer));
  }
}

console.log(`compound engine: ${pass} passed${fail ? `, ${fail} FAILED` : ''}`);
if (fail) process.exit(1);
