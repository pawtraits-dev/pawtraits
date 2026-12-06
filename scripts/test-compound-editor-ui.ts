// Run: npx tsx scripts/test-compound-editor-ui.ts   (no network)
import {
  LETTER_SIZE_SPEC, PHOTO_SHAPES, RULE_LENGTH_SPEC, SPACE_BELOW_SPEC, TEXT_WIDTH_SPEC, THICKNESS_SPEC, colourHex, currentPhotoShape, displayValue, insertAt, photoIsHeightLimited, pointerToCanvas, storedValue,
} from '../components/admin/compound/editor/ui-logic';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };

// pointer conversion
const box = { left: 100, top: 50, width: 400, height: 600 };
const canvas = { width: 1000, height: 1500 };
ok('pointer centre', JSON.stringify(pointerToCanvas(300, 350, box, canvas)) === JSON.stringify({ x: 500, y: 750 }));
ok('pointer top-left', JSON.stringify(pointerToCanvas(100, 50, box, canvas)) === JSON.stringify({ x: 0, y: 0 }));
ok('pointer bottom-right', JSON.stringify(pointerToCanvas(500, 650, box, canvas)) === JSON.stringify({ x: 1000, y: 1500 }));
ok('pointer zero size', pointerToCanvas(1, 1, { left: 0, top: 0, width: 0, height: 10 }, canvas) === null);

// letter size
ok('letter display', displayValue(0.083, LETTER_SIZE_SPEC) === 8.3);
ok('letter display no noise', displayValue(0.07, LETTER_SIZE_SPEC) === 7);
ok('letter stored', storedValue('7.5', LETTER_SIZE_SPEC) === 0.075);
ok('letter clamp low', storedValue('0', LETTER_SIZE_SPEC) === 0.002);
ok('letter clamp high', storedValue('90', LETTER_SIZE_SPEC) === 0.5);
ok('letter blank', storedValue('', LETTER_SIZE_SPEC) === null);
ok('letter junk', storedValue('abc', LETTER_SIZE_SPEC) === null);
ok('letter infinity', storedValue('Infinity', LETTER_SIZE_SPEC) === null);
// width
ok('width display', displayValue(0.82, TEXT_WIDTH_SPEC) === 82);
ok('width display noise', displayValue(0.58, TEXT_WIDTH_SPEC) === 58);
ok('width stored', storedValue('60', TEXT_WIDTH_SPEC) === 0.6);
ok('width clamp low', storedValue('1', TEXT_WIDTH_SPEC) === 0.05);
ok('width clamp high', storedValue('250', TEXT_WIDTH_SPEC) === 1);
ok('rule length clamp low', storedValue('0', RULE_LENGTH_SPEC) === 0.02);
ok('rule length stored', storedValue('40', RULE_LENGTH_SPEC) === 0.4);
// thickness
ok('thickness display', displayValue(0.004, THICKNESS_SPEC) === 4);
ok('thickness display one decimal', displayValue(0.0025, THICKNESS_SPEC) === 2.5);
ok('thickness stored', storedValue('2.5', THICKNESS_SPEC) === 0.0025);
ok('thickness clamp low', storedValue('0.1', THICKNESS_SPEC) === 0.0005);
ok('thickness clamp high', storedValue('80', THICKNESS_SPEC) === 0.05);

// space below, photo shape, size limit
ok('space display', displayValue(0.025, SPACE_BELOW_SPEC) === 2.5);
ok('space stored half step', storedValue('0.5', SPACE_BELOW_SPEC) === 0.005);
ok('space clamp', storedValue('30', SPACE_BELOW_SPEC) === 0.2 && storedValue('-1', SPACE_BELOW_SPEC) === 0);
ok('photo shape labels', PHOTO_SHAPES.map(s => s.label).join('|') === 'Tall (3:4)|Portrait (4:5)|Square|Wide (5:4)');
ok('photo shape current', currentPhotoShape(0.8) === 0.8 && currentPhotoShape(0.62) === null);
ok('photo limited', photoIsHeightLimited(400, 1000, 0.58) && !photoIsHeightLimited(580, 1000, 0.58));

// insert token
ok('insert middle', JSON.stringify(insertAt('Hello !', '{name}', 6, 6)) === JSON.stringify({ text: 'Hello {name}!', cursor: 12 }));
ok('insert append when unknown', insertAt('Hi', '{x}', null, null).text === 'Hi{x}');
ok('insert replaces selection', insertAt('abcdef', 'Z', 1, 4).text === 'aZef');
ok('insert past end', insertAt('ab', 'Z', 99, 99).text === 'abZ');

// colours
ok('colour by name', colourHex('red', { red: '#FF0000' }) === '#ff0000');
ok('colour hex', colourHex('#AABBCC', {}) === '#aabbcc');
ok('colour unknown', colourHex('nope', {}) === null);
ok('colour not string', colourHex(undefined, {}) === null);

console.log(`compound editor ui: ${pass} passed`);
if (fail) { console.log(`${fail} FAILED`); process.exit(1); }
