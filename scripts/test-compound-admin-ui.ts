// Run: npx tsx scripts/test-compound-admin-ui.ts   (no network)
import { exampleValues, parseJson, withBackground, withContentBox, definitionWithBackground, definitionWithContentBox } from '../components/admin/compound/json-edit';
import type { ChoiceList, TemplateDefinition } from '../lib/compound/types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };

const p1 = parseJson('{"a":1}');
ok('parse valid', p1.ok && (p1.value as any).a === 1);
const p2 = parseJson('{"a":');
ok('parse invalid', !p2.ok && p2.error.startsWith("That isn't valid JSON: "), p2);

const base = JSON.stringify({ layouts: { '2:3': { background: { kind: 'colour', colour: '#fff', fit: 'cover', contentBox: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, adjust: { contrast: 1.1 } }, layers: [] } } });
const b1 = JSON.parse(withBackground(base, { publicId: 'p/x', width: 100, height: 150 })).layouts['2:3'].background;
ok('bg kind', b1.kind === 'image'); ok('bg id', b1.publicId === 'p/x' && b1.width === 100 && b1.height === 150);
ok('bg keeps box/adjust/fit', b1.contentBox.w === 0.8 && b1.adjust.contrast === 1.1 && b1.fit === 'cover');
const b2 = JSON.parse(withBackground('{"layouts":{"2:3":{}}}', { publicId: 'q', width: 1, height: 2 })).layouts['2:3'].background;
ok('bg fit default', b2.fit === 'stretch' && b2.kind === 'image');
ok('bg pretty', withBackground(base, { publicId: 'a', width: 1, height: 1 }).includes('\n  "layouts"'));
let threw = false; try { withBackground('{nope', { publicId: 'a', width: 1, height: 1 }); } catch { threw = true; }
ok('bg throws on bad json', threw);

const c1 = JSON.parse(withContentBox(base, { x: 0.12345, y: 0.0004, w: 0.5555, h: 0.9999 })).layouts['2:3'].background;
ok('box rounded', c1.contentBox.x === 0.123 && c1.contentBox.y === 0 && c1.contentBox.w === 0.556 && c1.contentBox.h === 1);
ok('box keeps rest', c1.kind === 'colour' && c1.adjust.contrast === 1.1);

const lists: ChoiceList[] = [{ key: 'charges', label: 'Charges', options: ['SNACK THIEF', 'SOFA HOG'], maxLength: 20 }];
const one = { schema: 1, shapes: ['2:3'], slots: [{ id: 'pet1', label: 'Pet' }], colours: {}, layouts: {},
  variables: [{ key: 'name_1', kind: 'name', label: 'Name', maxLength: 16, slot: 'pet1' }, { key: 'charge', kind: 'choice', label: 'Charge', list: 'charges' }, { key: 'when', kind: 'date', label: 'Date', format: 'long-upper' }] } as unknown as TemplateDefinition;
const e1 = exampleValues(one, lists);
ok('one slot', e1.name_1 === 'Daisy' && e1.charge === 'SNACK THIEF' && e1.when === undefined, e1);
const two = { ...one, slots: [{ id: 'pet1', label: 'Left' }, { id: 'pet2', label: 'Right' }],
  variables: [{ key: 'name_1', kind: 'name', label: 'A', maxLength: 10, slot: 'pet1' }, { key: 'name_2', kind: 'name', label: 'B', maxLength: 10, slot: 'pet2' }] } as unknown as TemplateDefinition;
const e2 = exampleValues(two, lists);
ok('two slots', e2.name_1 === 'Daisy' && e2.name_2 === 'Biscuit', e2);
ok('missing list skipped', exampleValues({ ...one, variables: [{ key: 'c', kind: 'choice', label: 'C', list: 'nope' }] } as unknown as TemplateDefinition, lists).c === undefined);

// object versions
{
  const def = JSON.parse(base) as TemplateDefinition;
  const before = JSON.stringify(def);
  const d1 = definitionWithBackground(def, { publicId: 'p/y', width: 10, height: 20 }) as any;
  const bb = d1.layouts['2:3'].background;
  ok('defBg sets picture', bb.kind === 'image' && bb.publicId === 'p/y' && bb.width === 10 && bb.height === 20);
  ok('defBg keeps fit/box/adjust', bb.fit === 'cover' && bb.contentBox.w === 0.8 && bb.adjust.contrast === 1.1);
  ok('defBg does not mutate', JSON.stringify(def) === before);
  const d2 = definitionWithContentBox(def, { x: 0.12345, y: 0.2, w: 0.5, h: 0.6 }) as any;
  ok('defBox rounds', d2.layouts['2:3'].background.contentBox.x === 0.123 && d2.layouts['2:3'].background.fit === 'cover');
  ok('defBox does not mutate', JSON.stringify(def) === before);
}

console.log(`compound-admin-ui: ${pass} passed`);
if (fail) process.exit(1);
