/**
 * Checks for the compound design page helpers (components/customise/compound-form.ts). No network, no database.
 * Run: npx tsx scripts/test-compound-page.ts
 */
import assert from 'node:assert/strict';
import { initialValues, nameError, prefillName, sameValues, valuesReady, NAME_ERROR } from '../components/customise/compound-form';
import type { CustomerVariable } from '../lib/compound/values';

let n = 0;
const t = (name: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error('FAIL', name, e); process.exit(1); } };

const one: CustomerVariable[] = [
  { key: 'name_1', kind: 'name', label: 'Pet’s name', maxLength: 16, slotIndex: 0 },
  { key: 'charge', kind: 'choice', label: 'Charge', options: ['SNACK THIEF', 'BARKING'], default: 'SNACK THIEF' },
  { key: 'reward', kind: 'choice', label: 'Reward', options: ['ONE BISCUIT', 'A BELLY RUB'], default: 'ONE BISCUIT' },
];
const two: CustomerVariable[] = [
  { key: 'name_1', kind: 'name', label: 'Left pet’s name', maxLength: 10, slotIndex: 0 },
  { key: 'name_2', kind: 'name', label: 'Right pet’s name', maxLength: 10, slotIndex: 1 },
  one[1],
];

t('initialValues', () => {
  assert.deepEqual(initialValues(one), { name_1: '', charge: 'SNACK THIEF', reward: 'ONE BISCUIT' });
});
t('prefill empty', () => { assert.equal(prefillName(initialValues(one), one, 0, 'Daisy').name_1, 'Daisy'); });
t('prefill leaves typed', () => {
  const v = { ...initialValues(one), name_1: 'Rex' };
  assert.equal(prefillName(v, one, 0, 'Daisy').name_1, 'Rex');
});
t('prefill cuts to maxLength', () => { assert.equal(prefillName(initialValues(two), two, 0, 'Sir Wigglesworth').name_1, 'Sir Wiggles'.slice(0, 10)); });
t('prefill slot 2', () => {
  const r = prefillName(initialValues(two), two, 1, 'Biscuit');
  assert.equal(r.name_2, 'Biscuit'); assert.equal(r.name_1, '');
});
t('prefill returns new object', () => {
  const v = initialValues(one); const r = prefillName(v, one, 0, 'Daisy');
  assert.notEqual(r, v); assert.equal(v.name_1, '');
});
t('nameError', () => {
  assert.equal(nameError(one[0], ''), '');
  assert.equal(nameError(one[0], 'R2D2'), NAME_ERROR);
  assert.equal(nameError(one[0], 'abcdefghijklmnopq'), NAME_ERROR);
  assert.equal(nameError(one[0], 'Sir Wigglesworth'), '');
});
t('valuesReady one', () => {
  const ok = { name_1: 'Daisy', charge: 'BARKING', reward: 'ONE BISCUIT' };
  assert.equal(valuesReady(one, ok), true);
  assert.equal(valuesReady(one, { ...ok, name_1: '' }), false);
  assert.equal(valuesReady(one, { ...ok, name_1: 'R2D2' }), false);
  assert.equal(valuesReady(one, { ...ok, charge: 'NOT ON THE LIST' }), false);
  assert.equal(valuesReady(one, { name_1: 'Daisy' }), false);
});
t('valuesReady two', () => {
  const ok = { name_1: 'Daisy', name_2: 'Biscuit', charge: 'BARKING' };
  assert.equal(valuesReady(two, ok), true);
  assert.equal(valuesReady(two, { ...ok, name_2: '' }), false);
  assert.equal(valuesReady(two, { ...ok, name_2: 'Sir Wigglesworth' }), false);
});
t('sameValues', () => {
  const a = { name_1: 'Daisy', charge: 'BARKING', reward: 'ONE BISCUIT' };
  assert.equal(sameValues(a, { ...a }, one), true);
  assert.equal(sameValues(a, { ...a, name_1: 'Rex' }, one), false);
  assert.equal(sameValues(a, { ...a, extra: 'x' }, one), true);
  assert.equal(sameValues(a, { ...a, extra: 'x' }), false);
});

console.log(`compound-page: ${n} passed`);
