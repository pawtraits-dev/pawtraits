// Run: npx tsx scripts/test-compound-data.ts   (no network)
import assert from 'node:assert/strict';
import { readDesignCompound, readCompoundStored, readChoiceList, isCompoundTagged } from '../lib/compound/read';
import { isCompoundMissing } from '../lib/compound/server';
import { validateSetting, SETTING_DEFAULTS } from '../lib/app-settings';

let n = 0;
const t = (name: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error('FAIL', name, e); process.exit(1); } };
const U = (i: number) => `00000000-0000-4000-8000-00000000000${i}`;
const spec = { schema: 1, templateId: U(1), templateKey: 'mugshot', templateVersionId: U(2), designId: U(3), values: {}, colours: {}, slots: [], layouts: {} };

t('design valid', () => {
  const d = readDesignCompound({ schema: 1, templateId: U(1), slotSources: [U(2)], example: { name: 'REX' } });
  assert.ok(d); assert.equal(d!.templateId, U(1)); assert.deepEqual(d!.slotSources, [U(2)]); assert.deepEqual(d!.example, { name: 'REX' });
});
t('design schema 2', () => assert.equal(readDesignCompound({ schema: 2, templateId: U(1), slotSources: [U(2)], example: {} }), null));
t('design bad uuid', () => assert.equal(readDesignCompound({ schema: 1, templateId: U(1), slotSources: ['nope'], example: {} }), null));
t('design empty sources', () => assert.equal(readDesignCompound({ schema: 1, templateId: U(1), slotSources: [], example: {} }), null));
t('design 5 sources', () => assert.equal(readDesignCompound({ schema: 1, templateId: U(1), slotSources: [1, 2, 3, 4, 5].map(U), example: {} }), null));
t('design non-string example dropped', () => {
  const d = readDesignCompound({ schema: 1, templateId: U(1), slotSources: [U(2)], example: { a: 'x', b: 3, c: null } });
  assert.deepEqual(d!.example, { a: 'x' });
});
t('design baked without spec dropped', () => {
  const d = readDesignCompound({ schema: 1, templateId: U(1), slotSources: [U(2)], example: {}, overrides: { all: {} }, baked: { versionId: U(4), renders: {}, at: 'now' } });
  assert.ok(d); assert.equal(d!.baked, undefined); assert.deepEqual(d!.overrides, { all: {} });
});
t('design baked kept', () => {
  const d = readDesignCompound({ schema: 1, templateId: U(1), slotSources: [U(2)], example: {}, baked: { versionId: U(4), spec, renders: { '2:3': 'x' }, at: 'now' } });
  assert.equal(d!.baked!.versionId, U(4));
});
t('design junk', () => { for (const v of [null, 'x', [], 5, undefined]) assert.equal(readDesignCompound(v), null); });

t('stored valid', () => {
  const s = readCompoundStored({ spec, renders: { '2:3': 'a' }, changes: 4 });
  assert.ok(s); assert.equal(s!.changes, 4); assert.deepEqual(s!.slotPaintings, []);
});
t('stored no renders', () => assert.equal(readCompoundStored({ spec }), null));
t('stored changes string', () => assert.equal(readCompoundStored({ spec, renders: {}, changes: '3' })!.changes, 0));

t('choice list', () => {
  const l = readChoiceList({ key: 'charges', label: 'Charges', options: [' A ', '', 'B', 'A', '  ', 5, 'C'] });
  assert.deepEqual(l!.options, ['A', 'B', 'C']); assert.equal(l!.maxLength, 20);
  assert.equal(readChoiceList({ key: 'k', options: [], max_length: 14 })!.maxLength, 14);
  assert.equal(readChoiceList(null), null);
});

t('tagged', () => {
  assert.equal(isCompoundTagged(null), false);
  assert.equal(isCompoundTagged({}), false);
  assert.equal(isCompoundTagged({ tags: ['cat'] }), false);
  assert.equal(isCompoundTagged({ tags: ['cat', 'compound-design'] }), true);
});

t('missing', () => {
  for (const e of [{ code: '42P01' }, { code: '42703' }, { code: 'PGRST205' }, { message: 'column image_catalog.compound does not exist' }, { message: 'relation "public.compound_templates" does not exist' }]) assert.equal(isCompoundMissing(e), true);
  assert.equal(isCompoundMissing({ code: '23505', message: 'duplicate key' }), false);
  assert.equal(isCompoundMissing(null), false);
});

t('setting', () => {
  assert.equal(validateSetting('compound_designs_enabled', true), null);
  assert.equal(typeof validateSetting('compound_designs_enabled', 'yes'), 'string');
  assert.equal(SETTING_DEFAULTS.compound_designs_enabled, false);
});

console.log(`compound-data: ${n} passed`);
