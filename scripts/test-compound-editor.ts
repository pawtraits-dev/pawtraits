// Run: npx tsx scripts/test-compound-editor.ts   (no network)
import {
  applyChanges, blocksOf, checkDoc, descendantIds, findItem, focusChanges, hasOwnChanges, moveChanges, parentOf, parentRowOf, resetItem,
  resizeChanges, resolved, setChange, variableTokens, type Block, type EditDoc,
} from '../lib/compound/edit';
import { BIG_STEP, SMALL_STEP, applyGeoOp, clampDelta, hitTest, planMove, replay, stepPx } from '../lib/compound/edit-geometry';
import { COALESCE_MS, HISTORY_LIMIT, canRedo, canUndo, pushHistory, redo, startHistory, undo } from '../lib/compound/history';
import { validateDefinition, validateOverrides } from '../lib/compound/definition';
import { SPACE_BELOW_SPEC, photoIsHeightLimited, currentPhotoShape, PHOTO_SHAPES, storedValue } from '../components/admin/compound/editor/ui-logic';
import { editorGeometry, layoutSpec, shapeCanvas, type TextMeasurer } from '../lib/compound/layout';
import { buildRenderSpec } from '../lib/compound/spec';
import { STARTER_TEMPLATES } from '../lib/compound/starters';
import type { EditorGeometry, Place } from '../lib/compound/layout';
import type { TemplateDefinition } from '../lib/compound/types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const near = (a: number, b: number, tol = 1e-4) => Math.abs(a - b) <= tol;
const starter = (key: string): TemplateDefinition => clone(STARTER_TEMPLATES.find(t => t.key === key)!.definition);
const KEYS = ['charges', 'rewards'];
const tdoc = (def: TemplateDefinition): EditDoc => ({ mode: 'template', definition: def, overrides: {} });
const ddoc = (def: TemplateDefinition, overrides: EditDoc['overrides'] = {}): EditDoc => ({ mode: 'design', definition: def, overrides });
const blockOf = (def: TemplateDefinition, id: string): Block => blocksOf(resolved(tdoc(def))['2:3']!, def).find(b => b.id === id)!;
const patchItems = (d: EditDoc): any => (d.definition.layouts['3:4'] as any)?.items ?? {};
const mv = (doc: EditDoc, id: string, shape: '2:3' | '3:4', scope: 'shape' | 'both', dx: number, dy: number) =>
  applyChanges(doc, shape, scope, moveChanges(blockOf(doc.definition, id), dx, dy));
const item = (doc: EditDoc, shape: '2:3' | '3:4', id: string): any => findItem(resolved(doc)[shape]!, id);

// ---- blocks ----
{
  const def = starter('mugshot');
  const layout = resolved(tdoc(def))['2:3']!;
  const bl = blocksOf(layout, def);
  ok('mugshot block ids', eq(bl.map(b => b.id), ['photo', 'board', 'name', 'rule', 'charge_label', 'charge']), bl.map(b => b.id));
  ok('mugshot kinds', eq(bl.map(b => b.kind), ['picture', 'stack', 'text', 'rule', 'text', 'text']));
  ok('photo not movable or resizable', !bl[0].movable && !bl[0].resizable && bl[1].movable && bl[1].resizable);
  ok('name label', bl[2].label === 'Words: [Your pet’s name]', bl[2].label);
  ok('rule label', bl[3].label === 'Line');
  ok('photo label', bl[0].label === 'Picture: Your pet', bl[0].label);
  ok('stack label', bl[1].label === 'Group: board');
  ok('parent of name is board', parentOf(layout, 'name') === 'board' && parentOf(layout, 'board') === null);
  ok('descendants of board', eq(descendantIds(layout, 'board'), ['name', 'rule', 'charge_label', 'charge']));
  ok('variableTokens', eq(variableTokens(def), [{ token: '{name_1}', label: 'Your pet’s name' }, { token: '{charge}', label: 'The charge' }]));
  ok('findItem unknown is null', findItem(layout, 'nope') === null);
  const long = clone(layout); (findItem(long, 'name') as any).content = 'A very long line of words {unknown} {charge} end';
  const lb = blocksOf(long, def).find(b => b.id === 'name')!;
  ok('long label is cut with an ellipsis, unknown key kept', lb.label === 'Words: ' + 'A very long line of words {unkno'.slice(0, 32) + '…', lb.label);

  const pdef = starter('wanted-pair');
  const pl = resolved(tdoc(pdef))['2:3']!;
  const pb = blocksOf(pl, pdef);
  const p1 = pb.find(b => b.id === 'photo1')!, p2 = pb.find(b => b.id === 'photo2')!;
  ok('pair cells', p1.kind === 'cell-picture' && p2.kind === 'cell-picture' && p1.parentId === 'poster' && p2.parentId === 'poster');
  ok('rows are not blocks', !pb.some(b => b.id === 'photos' || b.id === 'names'));
  ok('name cells are text blocks', pb.find(b => b.id === 'name1')!.kind === 'text');
  ok('pair descendants include rows and cells', descendantIds(pl, 'poster').includes('photos') && descendantIds(pl, 'poster').includes('photo2'));
}

// ---- template mode moves ----
{
  const def = starter('wanted');
  let d = mv(tdoc(def), 'reward', '2:3', 'both', 0.01, -0.02);
  ok('both: master nudge', eq((findItem(d.definition.layouts['2:3']!, 'reward') as any).nudge, { x: 0.01, y: -0.02 }));
  ok('both: no 3:4 reward entry', !patchItems(d).reward, patchItems(d));
  ok('both: 3:4 resolved moved', eq(item(d, '3:4', 'reward').nudge, { x: 0.01, y: -0.02 }));
  ok('both: checkDoc', checkDoc(d, KEYS).length === 0, checkDoc(d, KEYS));
  ok('input untouched', eq(def, starter('wanted')));

  d = mv(tdoc(def), 'reward', '2:3', 'shape', 0.01, -0.02);
  ok('2:3 only: master changes', eq((findItem(d.definition.layouts['2:3']!, 'reward') as any).nudge, { x: 0.01, y: -0.02 }));
  ok('2:3 only: 3:4 pinned', eq(patchItems(d).reward?.nudge, { x: 0, y: 0 }), patchItems(d));
  ok('2:3 only: 3:4 resolved unchanged', eq(item(d, '3:4', 'reward').nudge, { x: 0, y: 0 }));
  ok('2:3 only: checkDoc', checkDoc(d, KEYS).length === 0);

  d = mv(tdoc(def), 'reward', '3:4', 'shape', 0.01, -0.02);
  ok('3:4 only: master unchanged', (findItem(d.definition.layouts['2:3']!, 'reward') as any).nudge === undefined);
  ok('3:4 only: patch set', eq(patchItems(d).reward?.nudge, { x: 0.01, y: -0.02 }));
  ok('3:4 only: checkDoc', checkDoc(d, KEYS).length === 0);
  const back = mv(d, 'reward', '3:4', 'shape', -0.01, 0.02);
  ok('3:4 move back removes the patch entry', patchItems(back).reward === undefined && eq(patchItems(back), {}), patchItems(back));
  ok('3:4 patch object kept', (back.definition.layouts['3:4'] as any).items !== undefined);

  // box on the 3:4 patch plus Both
  const m = starter('mugshot');
  (m.layouts['3:4'] as any).items = { board: { box: { y: 0.6 } } };
  const mb = blockOf(m, 'board');
  const b = applyChanges(tdoc(m), '2:3', 'both', moveChanges(mb, 0, 0.03));
  ok('both with patched 3:4: master + delta', near((findItem(b.definition.layouts['2:3']!, 'board') as any).box.y, 0.738));
  ok('both with patched 3:4: patch + delta', near(patchItems(b).board.box.y, 0.63), patchItems(b));
  ok('both with patched 3:4: untouched leaf x not written to patch', patchItems(b).board.box.x === undefined);
  ok('patched checkDoc', checkDoc(b, KEYS).length === 0);

  // font Both
  const f = applyChanges(tdoc(m), '2:3', 'both', setChange('name', ['font'], 'rye'));
  ok('font both: master', (findItem(f.definition.layouts['2:3']!, 'name') as any).font === 'rye');
  ok('font both: no 3:4 leaf', patchItems(f).name === undefined, patchItems(f));
  ok('font both: 3:4 resolved', item(f, '3:4', 'name').font === 'rye');
  const f2 = applyChanges(tdoc(m), '2:3', 'shape', setChange('name', ['font'], 'rye'));
  ok('font 2:3 only: pin keeps 3:4', patchItems(f2).name?.font === 'cabin-sketch-bold');

  // no 3:4 in shapes
  const one = starter('mugshot'); one.shapes = ['2:3']; delete (one.layouts as any)['3:4'];
  const o1 = mv(tdoc(one), 'name', '2:3', 'shape', 0.01, 0.01);
  ok('no 3:4 shape: no patch written', (o1.definition.layouts as any)['3:4'] === undefined);
  const o2 = mv(tdoc(one), 'name', '2:3', 'both', 0.01, 0.01);
  ok('no 3:4 shape, both: no patch', (o2.definition.layouts as any)['3:4'] === undefined);
  const o3 = mv(tdoc(one), 'name', '3:4', 'shape', 0.01, 0.01);
  ok('no 3:4 shape, 3:4 edit: nothing', eq(o3, tdoc(one)));
}

// ---- design mode ----
{
  const def = starter('mugshot');
  const before = clone(def);
  let d = mv(ddoc(def), 'board', '2:3', 'both', 0.02, -0.01);
  ok('design both: 2:3 box', eq(Object.keys(d.overrides['2:3']!.items!.board.box as object).sort(), ['x', 'y']), d.overrides);
  ok('design both: 3:4 box', eq(Object.keys(d.overrides['3:4']!.items!.board.box as object).sort(), ['x', 'y']));
  ok('design both: definition untouched', eq(d.definition, before));
  ok('design both: all untouched', d.overrides.all === undefined);
  ok('design both: values', near((d.overrides['2:3']!.items!.board.box as any).x, 0.29) && near((d.overrides['3:4']!.items!.board.box as any).y, 0.698));
  ok('design checkDoc', checkDoc(d, KEYS).length === 0);
  d = mv(d, 'board', '2:3', 'both', -0.02, 0.01);
  ok('design move back: overrides empty', eq(d.overrides, {}), d.overrides);

  const withAll = ddoc(def, { all: { items: { board: { box: { y: 0.7 } } } } });
  const w = mv(withAll, 'board', '3:4', 'shape', 0, 0.01);
  ok('all + 3:4 move writes 3:4 with 0.71', near((w.overrides['3:4']!.items!.board.box as any).y, 0.71), w.overrides);
  ok('all + 3:4 move: all untouched', eq(w.overrides.all, withAll.overrides.all));
  ok('all + 3:4 move: 2:3 resolved unchanged', near(item(w, '2:3', 'board').box.y, 0.7));
  ok('all + 3:4 checkDoc', checkDoc(w, KEYS).length === 0);

  const n = mv(ddoc(starter('wanted')), 'reward', '2:3', 'shape', 0.005, 0);
  ok('design nudge only 2:3', eq(n.overrides['2:3']!.items!.reward.nudge, { x: 0.005, y: 0 }) && n.overrides['3:4'] === undefined);
}

// ---- clamps and resizes ----
{
  const def = starter('wanted');
  const d0 = tdoc(def);
  let d = mv(d0, 'reward', '2:3', 'both', 5, -5);
  ok('nudge clamps at 1/-1', eq((findItem(d.definition.layouts['2:3']!, 'reward') as any).nudge, { x: 1, y: -1 }));
  ok('nudge at the limit is skipped', eq(mv(d, 'reward', '2:3', 'both', 1, -1), d));

  const m = starter('mugshot');
  const edge = starter('mugshot');
  (edge.layouts['2:3']!.layers[1] as any).box = { x: 0.99, y: 0.01, w: 0.45, h: 0.26 };
  const bx = applyChanges(tdoc(edge), '2:3', 'shape', moveChanges(blockOf(edge, 'board'), 0.5, -0.5));
  const box = (findItem(bx.definition.layouts['2:3']!, 'board') as any).box;
  ok('box x/y clamp at 0 and 1', box.x === 1 && box.y === 0, box);

  const nm = blockOf(def, 'footer');
  let r = applyChanges(d0, '2:3', 'shape', resizeChanges(nm, resolved(d0)['2:3']!, 100));
  let it = findItem(r.definition.layouts['2:3']!, 'footer') as any;
  ok('text resize caps', it.size.max === 0.5 && it.width === 1, it);
  ok('text resize keeps minPt', it.size.minPt === 8);
  r = applyChanges(d0, '2:3', 'shape', resizeChanges(nm, resolved(d0)['2:3']!, 0.0001));
  it = findItem(r.definition.layouts['2:3']!, 'footer') as any;
  ok('text resize floors', it.size.max === 0.002 && it.width === 0.05, it);
  r = applyChanges(d0, '2:3', 'shape', resizeChanges(blockOf(def, 'rule'), resolved(d0)['2:3']!, 1000));
  it = findItem(r.definition.layouts['2:3']!, 'rule') as any;
  ok('rule resize caps', it.width === 1 && it.thickness === 0.05, it);
  r = applyChanges(d0, '2:3', 'shape', resizeChanges(blockOf(def, 'rule'), resolved(d0)['2:3']!, 0.0001));
  it = findItem(r.definition.layouts['2:3']!, 'rule') as any;
  ok('rule resize floors', it.width === 0.02 && it.thickness === 0.0005, it);
  const pc = blocksOf(resolved(d0)['2:3']!, def).find(b => b.id === 'photo1')!;
  r = applyChanges(d0, '2:3', 'shape', resizeChanges(pc, resolved(d0)['2:3']!, 1.1));
  ok('cell picture width', near((findItem(r.definition.layouts['2:3']!, 'photo1') as any).width, 0.638));

  // picture box resize keeps centre
  const m2 = starter('mugshot');
  const pictureLayer = { id: 'extra', type: 'picture', slot: 'pet1', frame: 'canvas', box: { x: 0.2, y: 0.3, w: 0.4, h: 0.2 }, fit: 'cover' };
  (m2.layouts['2:3']!.layers as any[]).push(pictureLayer);
  const pb = blocksOf(resolved(tdoc(m2))['2:3']!, m2).find(b => b.id === 'extra')!;
  const pr = applyChanges(tdoc(m2), '2:3', 'shape', resizeChanges(pb, resolved(tdoc(m2))['2:3']!, 1.2));
  const nb = (findItem(pr.definition.layouts['2:3']!, 'extra') as any).box;
  ok('picture resize keeps centre', near(nb.x + nb.w / 2, 0.4) && near(nb.y + nb.h / 2, 0.4) && near(nb.w, 0.48) && near(nb.h, 0.24), nb);

  // stack resize
  const dm = tdoc(m);
  const sr = applyChanges(dm, '2:3', 'shape', resizeChanges(blockOf(m, 'board'), resolved(dm)['2:3']!, 1.08));
  const L = sr.definition.layouts['2:3']!;
  const ob = (findItem(starter('mugshot').layouts['2:3']!, 'board') as any).box;
  const nbx = (findItem(L, 'board') as any).box;
  ok('stack box scaled about centre', near(nbx.w, ob.w * 1.08) && near(nbx.h, ob.h * 1.08) && near(nbx.x + nbx.w / 2, ob.x + ob.w / 2) && near(nbx.y + nbx.h / 2, ob.y + ob.h / 2), nbx);
  ok('stack name size', near((findItem(L, 'name') as any).size.max, 0.075 * 1.08));
  ok('stack charge size', near((findItem(L, 'charge') as any).size.max, 0.065 * 1.08));
  ok('stack rule thickness', near((findItem(L, 'rule') as any).thickness, 0.004 * 1.08));
  ok('stack name gapAfter', near((findItem(L, 'name') as any).gapAfter, 0.02 * 1.08));
  ok('stack widths unchanged', (findItem(L, 'name') as any).width === 0.92 && (findItem(L, 'rule') as any).width === 0.76);
  ok('stack resize 3:4 pinned', patchItems(sr).board !== undefined && near(patchItems(sr).board.box.w, ob.w));
  ok('stack resize checkDoc', checkDoc(sr, KEYS).length === 0, checkDoc(sr, KEYS));
  const sb = applyChanges(dm, '2:3', 'both', resizeChanges(blockOf(m, 'board'), resolved(dm)['2:3']!, 1.08));
  ok('stack resize both: 3:4 patch only box differences', near(item(sb, '3:4', 'name').size.max, 0.081));

  // wanted stack: row spacing, picture minHeight and nudge scaled
  const wd = tdoc(def);
  const wn = applyChanges(wd, '2:3', 'shape', moveChanges(blockOf(def, 'name'), 0.1, 0.2));
  const ws = applyChanges(wn, '2:3', 'shape', resizeChanges(blockOf(def, 'poster'), resolved(wn)['2:3']!, 0.5));
  const WL = ws.definition.layouts['2:3']!;
  ok('row gapAfter scaled', near((findItem(WL, 'photos') as any).gapAfter, 0.0125));
  ok('cell minHeight scaled', near((findItem(WL, 'photo1') as any).minHeight, 0.125));
  ok('nudge scaled', eq((findItem(WL, 'name') as any).nudge, { x: 0.05, y: 0.1 }));
  ok('wanted stack resize checkDoc', checkDoc(ws, KEYS).length === 0, checkDoc(ws, KEYS));

  // focus
  const mf = tdoc(m);
  const fb = blocksOf(resolved(mf)['2:3']!, m).find(b => b.id === 'photo')!;
  const noFocus = clone(m); delete (noFocus.layouts['2:3']!.layers[0] as any).focus;
  const nf = tdoc(noFocus);
  const ft = applyChanges(nf, '2:3', 'shape', focusChanges(fb, 'top'));
  ok('focus top from nothing', eq((findItem(ft.definition.layouts['2:3']!, 'photo') as any).focus, { x: 0.5, y: 0.45 }));
  const f0 = clone(m); (f0.layouts['2:3']!.layers[0] as any).focus = { x: 0.5, y: 0 };
  const same = applyChanges(tdoc(f0), '2:3', 'shape', focusChanges(fb, 'top'));
  ok('focus at 0 stays 0', eq(same, tdoc(f0)));
  const fr = applyChanges(nf, '2:3', 'shape', focusChanges(fb, 'right'));
  ok('focus right', eq((findItem(fr.definition.layouts['2:3']!, 'photo') as any).focus, { x: 0.55, y: 0.5 }));
  ok('focus not for stack', focusChanges(blockOf(m, 'board'), 'top').length === 0);
  ok('bleed picture has no move or resize', moveChanges(fb, 0.1, 0.1).length === 0 && resizeChanges(fb, resolved(mf)['2:3']!, 1.1).length === 0);
}

// ---- reset, own changes, purity, errors ----
{
  const m = starter('mugshot');
  const d = ddoc(m);
  const a = mv(d, 'board', '2:3', 'both', 0.02, 0);
  const allDoc = ddoc(m, { ...clone(a.overrides), all: { items: { board: { box: { y: 0.7 } }, name: { content: 'X' } } } });
  ok('hasOwnChanges design true', hasOwnChanges(a, 'board', '2:3') && hasOwnChanges(allDoc, 'name', '3:4'));
  ok('hasOwnChanges design false', !hasOwnChanges(a, 'name', '2:3') && !hasOwnChanges(d, 'board', '2:3'));
  const r1 = resetItem(allDoc, 'board', '2:3', 'shape');
  ok('reset shape removes only that shape', r1.overrides['2:3'] === undefined && r1.overrides['3:4'] !== undefined && r1.overrides.all!.items!.board !== undefined, r1.overrides);
  const r2 = resetItem(allDoc, 'board', '2:3', 'both');
  ok('reset both removes everywhere', eq(r2.overrides, { all: { items: { name: { content: 'X' } } } }), r2.overrides);
  const r3 = resetItem(resetItem(r2, 'name', '2:3', 'both'), 'name', '2:3', 'both');
  ok('reset empties tidy', eq(r3.overrides, {}), r3.overrides);

  const t = mv(tdoc(m), 'name', '3:4', 'shape', 0.01, 0);
  ok('template hasOwnChanges', hasOwnChanges(t, 'name', '3:4') && !hasOwnChanges(t, 'name', '2:3') && !hasOwnChanges(t, 'board', '3:4'));
  ok('template reset on 2:3 is a no-op', eq(resetItem(t, 'name', '2:3', 'shape'), t));
  const t2 = resetItem(t, 'name', '3:4', 'shape');
  ok('template reset on 3:4 drops the entry', !hasOwnChanges(t2, 'name', '3:4') && patchItems(t2).name === undefined);

  const doc = tdoc(starter('wanted'));
  const snap = clone(doc);
  applyChanges(doc, '2:3', 'both', moveChanges(blockOf(doc.definition, 'reward'), 0.1, 0.1));
  applyChanges(doc, '2:3', 'shape', resizeChanges(blockOf(doc.definition, 'poster'), resolved(doc)['2:3']!, 1.1));
  const dd = ddoc(starter('wanted'), { all: { items: { reward: { nudge: { x: 0.1, y: 0 } } } } });
  const dsnap = clone(dd);
  applyChanges(dd, '3:4', 'both', moveChanges(blockOf(dd.definition, 'reward'), 0.1, 0.1));
  ok('applyChanges never mutates', eq(doc, snap) && eq(dd, dsnap));
  let threw = false;
  try { applyChanges(doc, '2:3', 'shape', [{ id: 'reward', path: ['nudge', 'x'] as any, compute: () => 0.1 }]); } catch { threw = true; }
  ok('path nudge.x throws', threw);
  threw = false;
  try { applyChanges(doc, '2:3', 'shape', [{ id: 'reward', path: ['box'] as any, compute: () => 0.1 }]); } catch { threw = true; }
  ok('path box alone throws', threw);
  ok('rounding to 4 places', (() => { const r = applyChanges(doc, '2:3', 'shape', setChange('reward', ['nudge'], { x: 0.123456, y: 1 / 3 })); return eq((findItem(r.definition.layouts['2:3']!, 'reward') as any).nudge, { x: 0.1235, y: 0.3333 }); })());
  ok('unknown id is skipped', eq(applyChanges(doc, '2:3', 'both', setChange('nope', ['font'], 'rye')), doc));
}

// ---- geometry ----
{
  const place = (kind: Place['kind'], x: number, y: number, w: number, h: number, frame = { x: 0, y: 0, w: 1000, h: 1500 }): Place => ({ kind, rect: { x, y, w, h }, frame });
  const geom: EditorGeometry = {
    canvas: { width: 1000, height: 1500 }, trim: { x: 0, y: 0, w: 1000, h: 1000 }, content: { x: 0, y: 0, w: 1000, h: 1000 }, safe: { x: 30, y: 30, w: 940, h: 940 },
    places: {
      photo: place('picture', 0, 0, 1000, 1000),
      boardA: place('stack', 100, 100, 400, 400),
      boardB: place('stack', 120, 120, 100, 100),
      name: place('text', 150, 150, 80, 40, { x: 100, y: 100, w: 400, h: 400 }),
      thin: place('rule', 600, 600, 200, 2),
      cell: place('cell-picture', 600, 300, 100, 100),
      flat: place('stack', 700, 700, 100, 100, { x: 0, y: 0, w: 0, h: 0 }),
    },
  };
  ok('stepPx small and big', stepPx(geom, false) === 5 && stepPx(geom, true) === 25 && SMALL_STEP === 0.005 && BIG_STEP === 0.025);
  const b = { x: 0, y: 0, w: 100, h: 100 };
  ok('clamp right edge', eq(clampDelta({ x: 90, y: 10, w: 8, h: 8 }, b, 5, 0), { dx: 2, dy: 0 }));
  ok('clamp left edge', eq(clampDelta({ x: 3, y: 10, w: 8, h: 8 }, b, -5, 0), { dx: -3, dy: 0 }));
  ok('clamp bottom edge', eq(clampDelta({ x: 10, y: 95, w: 4, h: 4 }, b, 0, 5), { dx: 0, dy: 1 }));
  ok('clamp top edge', eq(clampDelta({ x: 10, y: 1, w: 4, h: 4 }, b, 0, -5), { dx: 0, dy: -1 }));
  ok('clamp at edge gives no move', eq(clampDelta({ x: 92, y: 0, w: 8, h: 8 }, b, 5, -5), { dx: 0, dy: 0 }));
  ok('outside can move back in', eq(clampDelta({ x: -10, y: 10, w: 8, h: 8 }, b, 5, 0), { dx: 5, dy: 0 }));
  ok('outside cannot go further out', eq(clampDelta({ x: -10, y: 10, w: 8, h: 8 }, b, -5, 0), { dx: 0, dy: 0 }));
  ok('wider than bounds does not move', eq(clampDelta({ x: -5, y: 10, w: 120, h: 8 }, b, 5, 0), { dx: 0, dy: 0 }) && eq(clampDelta({ x: -5, y: 10, w: 120, h: 8 }, b, -5, 0), { dx: 0, dy: 0 }));

  const pm = planMove(geom, 'name', 'right', true)!;
  ok('planMove fractions of the frame', pm.dxPx === 25 && pm.dyPx === 0 && near(pm.dx, 25 / 400) && pm.dy === 0, pm);
  const pu = planMove(geom, 'name', 'up', false)!;
  ok('planMove up', pu.dyPx === -5 && near(pu.dy, -5 / 400) && pu.dx === 0);
  ok('planMove clamped at the edge', (() => { const g = clone(geom); g.places.name.rect.x = 998; g.places.name.rect.w = 2; const r = planMove(g, 'name', 'right', true)!; return r.dxPx === 0 && r.dx === 0; })());
  ok('planMove zero frame', planMove(geom, 'flat', 'right', false)!.dx === 0);
  ok('planMove missing id', planMove(geom, 'zzz', 'up', false) === null);

  ok('hit text over stack and picture', hitTest(geom, 160, 160) === 'name');
  ok('hit stack when no text', hitTest(geom, 400, 400) === 'boardA');
  ok('hit bleed picture', hitTest(geom, 900, 200) === 'photo');
  ok('thin rule hit 3px away', hitTest(geom, 700, 605) === 'thin' && hitTest(geom, 700, 600 + 2 + 3) === 'thin');
  ok('thin rule missed far away', hitTest(geom, 700, 640) !== 'thin');
  ok('smallest stack wins', hitTest(geom, 125, 215) === 'boardB' || hitTest(geom, 125, 215) === 'boardA');
  ok('smallest stack wins inside both', hitTest(geom, 125, 125) === 'boardB');
  ok('cell picture beats the picture', hitTest(geom, 650, 350) === 'cell');
  ok('outside everything null', (() => { const g = clone(geom); delete (g.places as any).photo; return hitTest(g, 900, 1400) === null; })());

  const sh = applyGeoOp(geom, { type: 'shift', ids: ['name', 'missing'], dx: 10, dy: -5 });
  ok('shift', eq(sh.places.name.rect, { x: 160, y: 145, w: 80, h: 40 }) && eq(sh.places.name.frame, geom.places.name.frame) && eq(geom.places.name.rect, { x: 150, y: 150, w: 80, h: 40 }));
  const sc = applyGeoOp(geom, { type: 'scale', ids: ['name'], cx: 100, cy: 100, f: 2 });
  ok('scale', eq(sc.places.name.rect, { x: 200, y: 200, w: 160, h: 80 }), sc.places.name.rect);
  const ops = [
    { version: 1, op: { type: 'shift', ids: ['name'], dx: 1, dy: 0 } as const },
    { version: 2, op: { type: 'shift', ids: ['name'], dx: 10, dy: 0 } as const },
    { version: 3, op: { type: 'scale', ids: ['name'], cx: 0, cy: 0, f: 2 } as const },
  ];
  ok('replay only newer versions in order', eq(replay(geom, ops as any, 1).places.name.rect, { x: 320, y: 300, w: 160, h: 80 }), replay(geom, ops as any, 1).places.name.rect);
  ok('replay since 0 applies all', replay(geom, ops as any, 0).places.name.rect.x === 322);
  ok('replay nothing', eq(replay(geom, ops as any, 3), geom));
}

// ---- history ----
{
  let h = startHistory(0);
  ok('start', h.present === 0 && !canUndo(h) && !canRedo(h));
  ok('undo at start is a no-op', undo(h) === h && redo(h) === h);
  h = pushHistory(h, 1, { at: 0 }); h = pushHistory(h, 2, { at: 10 });
  ok('push', h.present === 2 && eq(h.past, [0, 1]));
  h = undo(h); ok('undo', h.present === 1 && eq(h.future, [2]) && canRedo(h));
  h = redo(h); ok('redo', h.present === 2 && h.future.length === 0);
  h = undo(h); h = pushHistory(h, 9, { at: 20 });
  ok('push after undo clears future', h.present === 9 && h.future.length === 0 && !canRedo(h));

  let c = startHistory('a');
  c = pushHistory(c, 'b', { key: 'move:x', at: 100 });
  c = pushHistory(c, 'c', { key: 'move:x', at: 600 });
  c = pushHistory(c, 'd', { key: 'move:x', at: 1000 });
  ok('same key within 1000 ms coalesces', c.present === 'd' && eq(c.past, ['a']), c);
  c = pushHistory(c, 'e', { key: 'size:x', at: 1100 });
  ok('different key does not coalesce', eq(c.past, ['a', 'd']) && c.present === 'e');
  c = pushHistory(c, 'f', { key: 'size:x', at: 1100 + COALESCE_MS });
  ok('after 1000 ms does not coalesce', eq(c.past, ['a', 'd', 'e']) && c.present === 'f');
  c = pushHistory(c, 'g', { at: 1100 + COALESCE_MS + 1 });
  c = pushHistory(c, 'h', { at: 1100 + COALESCE_MS + 2 });
  ok('no key never coalesces', c.present === 'h' && c.past.length === 5);
  c = undo(c); c = pushHistory(c, 'z', { key: 'k', at: 9000 });
  c = undo(c);
  c = pushHistory(c, 'y', { key: 'k', at: 9100 });
  ok('undo resets coalescing', c.past.length >= 1 && c.present === 'y');
  ok('coalesced push clears future', (() => { let q = startHistory(0); q = pushHistory(q, 1, { key: 'k', at: 0 }); q = pushHistory(q, 2, { key: 'k', at: 1 }); q = undo(q); q = pushHistory(q, 3, { key: 'k', at: 2 }); return q.future.length === 0; })());

  let big = startHistory(0);
  for (let i = 1; i <= 150; i++) big = pushHistory(big, i, { at: i * 5000 });
  ok('limit 100', big.past.length === HISTORY_LIMIT && big.past[0] === 50 && big.present === 150, big.past.length);
}

// ---- photo controls: shape, space below, size limit, poster Bigger ----
{
  const def = starter('wanted');
  const layout = resolved(tdoc(def))['2:3']!;
  ok('parentRowOf a photo', parentRowOf(layout, 'photo1') === 'photos');
  ok('parentRowOf a stack-level item is null', parentRowOf(layout, 'name') === null && parentRowOf(layout, 'poster') === null && parentRowOf(layout, 'nope') === null);
  const pair = starter('wanted-pair');
  ok('parentRowOf pair names', parentRowOf(resolved(tdoc(pair))['2:3']!, 'name2') === 'names');

  // aspect: both scopes, this shape only, design overrides
  const ph = (aspect: number) => setChange('photo1', ['aspect'], aspect);
  let d = applyChanges(tdoc(def), '2:3', 'both', ph(1));
  ok('aspect both: master', item(d, '2:3', 'photo1').aspect === 1 && item(d, '3:4', 'photo1').aspect === 1 && !patchItems(d).photo1);
  d = applyChanges(tdoc(def), '3:4', 'shape', ph(1.25));
  ok('aspect 3:4 only: patch', item(d, '3:4', 'photo1').aspect === 1.25 && item(d, '2:3', 'photo1').aspect === 0.8 && patchItems(d).photo1.aspect === 1.25);
  d = applyChanges(tdoc(def), '2:3', 'shape', ph(0.75));
  ok('aspect 2:3 only keeps 3:4 at 0.8', item(d, '2:3', 'photo1').aspect === 0.75 && item(d, '3:4', 'photo1').aspect === 0.8 && patchItems(d).photo1.aspect === 0.8);
  d = applyChanges(ddoc(def), '2:3', 'both', ph(1));
  ok('aspect design both: overrides', !!d.overrides['2:3']?.items?.photo1 && (d.overrides['2:3'].items as any).photo1.aspect === 1 && (d.overrides['3:4']!.items as any).photo1.aspect === 1 && eq(d.definition, def));
  ok('aspect design resolves', item(d, '2:3', 'photo1').aspect === 1 && item(d, '3:4', 'photo1').aspect === 1);
  ok('aspect design validates', validateOverrides(d.definition, d.overrides).length === 0);
  ok('aspect template validates', validateDefinition(applyChanges(tdoc(def), '2:3', 'both', ph(1.25)).definition, KEYS).ok);
  d = applyChanges(ddoc(def), '3:4', 'shape', ph(1));
  ok('aspect design this shape only', !d.overrides['2:3'] && (d.overrides['3:4']!.items as any).photo1.aspect === 1);
  const back = applyChanges(d, '3:4', 'shape', ph(0.8));
  ok('aspect back to the template value tidies the override', eq(back.overrides, {}), back.overrides);

  // photo shape buttons
  ok('shape buttons', eq(PHOTO_SHAPES.map(s => s.aspect), [0.75, 0.8, 1, 1.25]));
  ok('current shape matches to 2 decimals', currentPhotoShape(0.8) === 0.8 && currentPhotoShape(0.8004) === 0.8 && currentPhotoShape(1) === 1 && currentPhotoShape(1.25) === 1.25 && currentPhotoShape(0.75) === 0.75);
  ok('custom shape presses none', currentPhotoShape(0.9) === null && currentPhotoShape(undefined) === null && currentPhotoShape('x') === null);

  // Space below
  ok('space below spec', storedValue('2.5', SPACE_BELOW_SPEC) === 0.025 && storedValue('0', SPACE_BELOW_SPEC) === 0 && storedValue('50', SPACE_BELOW_SPEC) === 0.2 && storedValue('-3', SPACE_BELOW_SPEC) === 0);
  d = applyChanges(tdoc(def), '2:3', 'both', setChange('name', ['gapAfter'], 0.01));
  ok('space below on text', item(d, '2:3', 'name').gapAfter === 0.01 && item(d, '3:4', 'name').gapAfter === 0.01);
  d = applyChanges(tdoc(def), '2:3', 'both', setChange('rule', ['gapAfter'], 0));
  ok('space below on rule', item(d, '2:3', 'rule').gapAfter === 0);
  const rowId = parentRowOf(layout, 'photo1')!;
  d = applyChanges(ddoc(def), '2:3', 'both', setChange(rowId, ['gapAfter'], 0.005));
  ok('space below the photos writes the row', (d.overrides['2:3']!.items as any).photos.gapAfter === 0.005 && !(d.overrides['2:3']!.items as any).photo1 && item(d, '3:4', 'photos').gapAfter === 0.005);
  ok('space below validates', validateOverrides(d.definition, d.overrides).length === 0);

  // photoIsHeightLimited, pure
  ok('limited: drawn narrower', photoIsHeightLimited(500, 1000, 0.6));
  ok('not limited: exact', !photoIsHeightLimited(600, 1000, 0.6));
  ok('not limited: within 2 %', !photoIsHeightLimited(589, 1000, 0.6));
  ok('limited: just over 2 %', photoIsHeightLimited(587, 1000, 0.6));
  ok('not limited: junk', !photoIsHeightLimited(NaN, 1000, 0.6) && !photoIsHeightLimited(10, 0, 0.6));

  // with a real layout run of the Wanted starter
  const fake: TextMeasurer = { measure: (text, _f, size) => ({ width: 0.6 * size * text.length, ascent: 0.7 * size, descent: /[gjpqy,]/.test(text) ? 0.2 * size : 0 }) };
  const geom = (doc: EditDoc, shape: '2:3' | '3:4' = '2:3') => {
    const lay = resolved(doc)[shape]!;
    const spec = buildRenderSpec({
      template: { id: 't', key: 'k' }, versionId: 'v', definition: { ...doc.definition, layouts: { '2:3': lay, '3:4': {} } }, designId: 'd', overrides: undefined,
      values: { name_1: 'Daisy', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' }, slots: [{ slot: 'pet1', publicId: 'test/pet1', width: 800, height: 1000 }],
    });
    const c = shapeCanvas('2:3', 1000);
    return editorGeometry(layoutSpec(spec, { shape: '2:3', width: c.width, height: c.height }, fake));
  };
  const limited = (doc: EditDoc) => {
    const g = geom(doc), lay = resolved(doc)['2:3']!;
    const cell = findItem(lay, 'photo1')!;
    return { g, yes: photoIsHeightLimited(g.places.photo1.rect.w, g.places.poster.rect.w, cell.width as number) };
  };
  const base = limited(tdoc(def));
  ok('wanted starter: photo drawn', !!base.g.places.photo1 && !!base.g.places.poster);
  ok('wanted starter: 0.58 wide photo is not limited', !base.yes, [base.g.places.photo1.rect, base.g.places.poster.rect]);
  let wide = tdoc(def);
  wide = applyChanges(wide, '2:3', 'both', setChange('photo1', ['width'], 0.95));
  wide = applyChanges(wide, '2:3', 'both', ph(0.75));
  const lw = limited(wide);
  ok('wanted: a very wide photo is height limited', lw.yes, [lw.g.places.photo1.rect, lw.g.places.poster.rect]);
  const sq = limited(applyChanges(wide, '2:3', 'both', ph(1.25)));
  ok('wanted: a squarer photo makes the same photo less limited', sq.g.places.photo1.rect.w > lw.g.places.photo1.rect.w, [sq.g.places.photo1.rect.w, lw.g.places.photo1.rect.w]);
  const lessGap = limited(applyChanges(applyChanges(wide, '2:3', 'both', setChange('photos', ['gapAfter'], 0)), '2:3', 'both', setChange('name', ['gapAfter'], 0)));
  ok('wanted: less space below gives a bigger photo', lessGap.g.places.photo1.rect.h >= lw.g.places.photo1.rect.h);

  // Bigger on the poster group reaches the full content box and stays inside
  let pd = tdoc(def);
  const poster = blockOf(def, 'poster');
  for (let i = 0; i < 6; i++) pd = applyChanges(pd, '2:3', 'both', resizeChanges(poster, resolved(pd)['2:3']!, 1.08));
  const box = item(pd, '2:3', 'poster').box;
  ok('poster Bigger reaches the full box', near(box.x, 0) && near(box.y, 0) && near(box.w, 1) && near(box.h, 1), box);
  ok('poster Bigger stays inside 0..1', box.x >= 0 && box.y >= 0 && box.x + box.w <= 1 + 1e-9 && box.y + box.h <= 1 + 1e-9, box);
  // an off-centre box cannot grow past the edge
  const off = tdoc(starter('wanted'));
  (off.definition.layouts['2:3']!.layers[0] as any).box = { x: 0.5, y: 0.5, w: 0.5, h: 0.5 };
  let od = off;
  for (let i = 0; i < 4; i++) od = applyChanges(od, '2:3', 'both', resizeChanges(poster, resolved(od)['2:3']!, 1.08));
  const ob = item(od, '2:3', 'poster').box;
  ok('off-centre box stays inside', ob.x >= 0 && ob.y >= 0 && ob.x + ob.w <= 1 + 1e-9 && ob.y + ob.h <= 1 + 1e-9, ob);
  // Smaller then Bigger from the standard box keeps it inside
  let sd = tdoc(def);
  sd = applyChanges(sd, '2:3', 'both', resizeChanges(poster, resolved(sd)['2:3']!, 1 / 1.08));
  const sb = item(sd, '2:3', 'poster').box;
  ok('poster Smaller shrinks the box', sb.w < 1 && sb.h < 0.88);
}

console.log(`compound editor: ${pass} passed${fail ? `, ${fail} FAILED` : ''}`);
if (fail) process.exit(1);
