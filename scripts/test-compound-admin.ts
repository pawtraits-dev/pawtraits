// Run: npx tsx scripts/test-compound-admin.ts   (no network, no database)
import { canShowInShop, designTitle, templateChangeProblems, subjectsForSlots, validateChoiceListInput, withCompoundTag } from '../lib/compound/admin-rules';
import { validateDefinition } from '../lib/compound/definition';
import { STARTER_TEMPLATES } from '../lib/compound/starters';
import { COMPOUND_TAG } from '../lib/compound/types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };
const input = (o: Partial<Record<'key' | 'label' | 'options' | 'maxLength', unknown>> = {}) => ({ key: 'charges', label: 'Charges', options: ['SNACK THIEF', 'SOFA HOG'], maxLength: 14, ...o });

// validateChoiceListInput
const good = validateChoiceListInput(input());
ok('valid list', good.ok && good.list.key === 'charges' && good.list.options.length === 2 && good.list.maxLength === 14, good);
const trimmed = validateChoiceListInput(input({ options: ['  SOFA   HOG ', 'SNACK THIEF'] }));
ok('trims and collapses spaces', trimmed.ok && trimmed.list.options[0] === 'SOFA HOG', trimmed);
const tooLong = validateChoiceListInput(input({ options: ['THIS IS FAR TOO LONG'] }));
ok('option longer than maxLength', !tooLong.ok && tooLong.error.includes('THIS IS FAR TOO LONG'), tooLong);
const dup = validateChoiceListInput(input({ options: ['SOFA HOG', '  SOFA  HOG'] }));
ok('duplicate after trimming', !dup.ok && dup.error === '“SOFA HOG” is there twice.', dup);
ok('{name} allowed', validateChoiceListInput(input({ options: ['{name} RULES'], maxLength: 20 })).ok);
ok('{name_1} to {name_4} allowed', validateChoiceListInput(input({ options: ['{name_1} {name_4}'], maxLength: 20 })).ok);
const nme = validateChoiceListInput(input({ options: ['{nme} RULES'], maxLength: 20 }));
ok('{nme} refused, naming the option', !nme.ok && nme.error.includes('{nme} RULES'), nme);
ok('{name_5} refused', !validateChoiceListInput(input({ options: ['{name_5}'] })).ok);
ok('{date} allowed', validateChoiceListInput(input({ options: ['SEEN {date}'], maxLength: 20 })).ok);
ok('stray brace refused', !validateChoiceListInput(input({ options: ['OH } NO'] })).ok);
ok('allowed punctuation', validateChoiceListInput(input({ options: ['CAT & DOG, O’NEIL-SMITH. WOW! WHY? $ £'], maxLength: 60 })).ok);
ok('disallowed character refused', !validateChoiceListInput(input({ options: ['NO <B>'] })).ok);
ok('empty option refused', !validateChoiceListInput(input({ options: ['SOFA HOG', '   '] })).ok);
ok('non-string option refused', !validateChoiceListInput(input({ options: [3] })).ok);
ok('empty list refused', !validateChoiceListInput(input({ options: [] })).ok);
ok('not a list refused', !validateChoiceListInput(input({ options: 'SOFA HOG' })).ok);
const sixty = Array.from({ length: 60 }, (_, i) => `ITEM ${i}`);
ok('60 items allowed', validateChoiceListInput(input({ options: sixty })).ok);
ok('61 items refused', !validateChoiceListInput(input({ options: [...sixty, 'ITEM 60'] })).ok);
for (const key of ['Charges', '1abc', 'a', 'has-dash', 'a'.repeat(41), '', null]) ok(`bad key ${String(key)}`, !validateChoiceListInput(input({ key })).ok);
ok('key of 40 characters allowed', validateChoiceListInput(input({ key: 'a'.repeat(40) })).ok);
ok('label of 41 refused', !validateChoiceListInput(input({ label: 'x'.repeat(41) })).ok);
ok('label of 40 allowed', validateChoiceListInput(input({ label: 'x'.repeat(40) })).ok);
ok('empty label refused', !validateChoiceListInput(input({ label: '  ' })).ok);
for (const maxLength of [0, 61, 1.5, '14', null]) ok(`bad maxLength ${String(maxLength)}`, !validateChoiceListInput(input({ maxLength })).ok);

// subjectsForSlots
ok('one slot gives no subjects', subjectsForSlots(['b1']).length === 0);
ok('no slots gives no subjects', subjectsForSlots([]).length === 0);
const two = subjectsForSlots(['b1', null]);
ok('two slots', two.length === 2 && two[0].position === 'left' && two[1].position === 'right' && two[0].isPrimary && !two[1].isPrimary && two[1].breedId === null && two[1].subjectOrder === 2, two);
const three = subjectsForSlots(['b1', 'b2', 'b3']);
ok('three slots', three.map(s => s.position).join() === 'left,middle,right' && three.map(s => s.subjectOrder).join() === '1,2,3', three);
const four = subjectsForSlots(['b1', 'b2', 'b3', 'b4']);
ok('four slots have no positions', four.length === 4 && four.every(s => s.position === null) && four[3].subjectOrder === 4 && !four[3].isPrimary, four);

// withCompoundTag
ok('tag added to null', withCompoundTag(null).join() === COMPOUND_TAG);
ok('tag added to undefined', withCompoundTag(undefined).join() === COMPOUND_TAG);
ok('tag keeps the rest', withCompoundTag(['a', 'b']).join() === `a,b,${COMPOUND_TAG}`);
ok('tag not added twice', withCompoundTag(['a', COMPOUND_TAG]).join() === `a,${COMPOUND_TAG}`);

// designTitle
ok('title is the first line, trimmed', designTitle('  Mugshot Max  \nMore words\nand more') === 'Mugshot Max');
ok('title of null', designTitle(null) === '' && designTitle(undefined) === '');
ok('title with CRLF', designTitle('Title\r\nBody') === 'Title');

// The starter templates are what addStarterTemplates inserts
for (const s of STARTER_TEMPLATES) {
  const r = validateDefinition(s.definition, ['charges', 'rewards']);
  ok(`starter ${s.key} is valid`, r.ok, r.ok ? '' : r.errors);
  ok(`starter ${s.key} key fits the table check`, /^[a-z0-9][a-z0-9-]{1,39}$/.test(s.key));
}

// canShowInShop
const base = { shown: true, enabled: true, templateStatus: 'live', baked: true };
ok('show: all good', canShowInShop(base).ok);
const noSwitch = canShowInShop({ ...base, enabled: false });
ok('show: setting off', !noSwitch.ok && noSwitch.message === 'Turn on “Customers can make compound designs” first.', noSwitch);
for (const st of ['draft', 'retired', null, undefined]) {
  const r = canShowInShop({ ...base, templateStatus: st });
  ok(`show: template ${String(st)}`, !r.ok && r.message === 'Set the template to Live first.', r);
}
const noPics = canShowInShop({ ...base, baked: false });
ok('show: not baked', !noPics.ok && noPics.message === 'Save the design first so its pictures are drawn.', noPics);
ok('show: setting checked before template', !canShowInShop({ shown: true, enabled: false, templateStatus: 'draft', baked: false }).ok && (canShowInShop({ shown: true, enabled: false, templateStatus: 'draft', baked: false }) as any).message.startsWith('Turn on'));
ok('hide: always ok', canShowInShop({ shown: false, enabled: false, templateStatus: 'draft', baked: false }).ok);

// templateChangeProblems: a template with designs keeps its orientation and pet count
{
  const def = (k: string) => STARTER_TEMPLATES.find(t => t.key === k)!.definition;
  const mug = def('mugshot'), pair = def('mugshot-pair'), wpair = def('wanted-pair');
  ok('change: same template is fine', templateChangeProblems(mug, mug, 3).length === 0);
  ok('change: no designs yet is fine', templateChangeProblems(mug, pair, 0).length === 0);
  ok('change: no previous version is fine', templateChangeProblems(null, pair, 5).length === 0);
  const turned = templateChangeProblems(mug, pair, 2);
  ok('change: portrait to landscape refused', turned.some(m => m.includes('must stay portrait')), turned);
  ok('change: pet count change refused', templateChangeProblems(mug, wpair, 1).some(m => m.includes('number of pets')));
  ok('change: landscape back to portrait refused', templateChangeProblems(pair, mug, 1).some(m => m.includes('must stay landscape')));
}

console.log(`compound-admin: ${pass} passed`);
if (fail > 0) { console.log(`compound-admin: ${fail} FAILED`); process.exit(1); }
