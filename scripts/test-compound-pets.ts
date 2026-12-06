/**
 * Checks for compound slots that hold several pets (lib/compound/pets.ts, lib/customise/multi-pet.ts, validation,
 * customer variables, the several-pets prompt input). No network, no database, no AI.
 * Run: env <dummy env> npx tsx scripts/test-compound-pets.ts
 */
import assert from 'node:assert/strict';
import { buildSizeInstruction } from '../lib/breed-size-mapping';
import { buildSlots, slotNow } from '../lib/catalog/slots';
import { nameValuesInSlotOrder } from '../lib/compound/customer';
import { subjectsForSlots } from '../lib/compound/admin-rules';
import { validateDefinition } from '../lib/compound/definition';
import { petBreedIds, photoGroups, photoIndexOf, photoLabels, photoRange, slotPetCount, totalPets } from '../lib/compound/pets';
import { STARTER_TEMPLATES } from '../lib/compound/starters';
import type { ChoiceList, TemplateDefinition } from '../lib/compound/types';
import { customerVariables } from '../lib/compound/values';
import { prefillName } from '../components/customise/compound-form';
import { severalPetsPromptInput, sizeInstructionFor, slotPlanFor } from '../lib/customise/multi-pet';
import { buildPaintingPrompt } from '../lib/customise/painting';

let n = 0;
const t = (name: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error('FAIL', name, e); process.exit(1); } };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const starter = (key: string): TemplateDefinition => clone(STARTER_TEMPLATES.find(s => s.key === key)!.definition);
const listKeys = ['charges', 'rewards', 'headlines'];
const lists: ChoiceList[] = listKeys.map(k => ({ key: k, label: k, options: ['A', 'B'], maxLength: 40 }));

function fixtureDef(): TemplateDefinition {
  const d = starter('mugshot');
  d.slots = [{ id: 'pets', label: 'Your pets', pets: ['Left pet', 'Right pet'] }];
  d.variables = [
    { key: 'name_1', kind: 'name', label: 'Left pet’s name', maxLength: 16, slot: 'pets', pet: 1 },
    { key: 'name_2', kind: 'name', label: 'Right pet’s name', maxLength: 16, slot: 'pets', pet: 2 },
    { key: 'charge', kind: 'choice', label: 'The charge', list: 'charges' },
  ];
  d.layouts = JSON.parse(JSON.stringify(d.layouts).replace(/pet1/g, 'pets'));
  return d;
}
const errorsOf = (d: unknown) => { const r = validateDefinition(d, listKeys); return r.ok ? [] : r.errors; };
const has = (d: unknown, text: string) => errorsOf(d).some(e => e.includes(text));

const mugshot = starter('mugshot'), pair = starter('wanted-pair'), fixture = fixtureDef();
const mixed: TemplateDefinition = { ...clone(pair), slots: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', pets: ['Left', 'Right'] }] };

t('counts and labels', () => {
  assert.equal(slotPetCount(mugshot.slots[0]), 1); assert.equal(totalPets(mugshot), 1); assert.deepEqual(photoLabels(mugshot), ['Your pet']);
  assert.equal(totalPets(pair), 2); assert.deepEqual(photoLabels(pair), ['Left', 'Right']);
  assert.equal(slotPetCount(fixture.slots[0]), 2); assert.equal(totalPets(fixture), 2); assert.deepEqual(photoLabels(fixture), ['Left pet', 'Right pet']);
  assert.equal(totalPets(mixed), 3); assert.deepEqual(photoLabels(mixed), ['A', 'Left', 'Right']);
  assert.equal(slotPetCount({ id: 'x', label: 'x', pets: ['only'] }), 1);
});
t('ranges and indexes', () => {
  assert.deepEqual(photoRange(mixed, 0), { start: 0, count: 1 });
  assert.deepEqual(photoRange(mixed, 1), { start: 1, count: 2 });
  assert.equal(photoIndexOf(mixed, 'a'), 0); assert.equal(photoIndexOf(mixed, 'b', 1), 1); assert.equal(photoIndexOf(mixed, 'b', 2), 2);
  assert.equal(photoIndexOf(pair, 'pet2'), 1); assert.equal(photoIndexOf(mugshot, 'pet1'), 0);
  assert.equal(photoIndexOf(mugshot, 'nope'), -1);
});
t('photo groups', () => {
  assert.deepEqual(photoGroups(fixture, ['u1', 'u2']), [['u1', 'u2']]);
  assert.deepEqual(photoGroups(pair, ['u1']), [['u1'], [null]]);
  assert.deepEqual(photoGroups(mixed, ['x', 'y', 'z']), [['x'], ['y', 'z']]);
});
t('validation', () => {
  assert.deepEqual(errorsOf(fixture), []);
  const noName2 = clone(fixture); noName2.variables = noName2.variables.filter(v => v.key !== 'name_2');
  assert.ok(has(noName2, 'slot "pets" pet 2 must have exactly one name variable'));
  const pet3 = clone(fixture); (pet3.variables[1] as any).pet = 3;
  assert.ok(has(pet3, 'must be a whole number from 1 to 2'));
  const one = clone(fixture); one.slots[0].pets = ['Only one'];
  assert.ok(has(one, 'must list 2 to 4 pet labels'));
  const blank = clone(fixture); blank.slots[0].pets = ['A', ''];
  assert.ok(has(blank, 'must list 2 to 4 pet labels'));
  const long = clone(fixture); long.slots[0].pets = ['A', 'B'.repeat(41)];
  assert.ok(has(long, 'must list 2 to 4 pet labels'));
  const three = clone(fixture);
  three.slots = [{ id: 'pets', label: 'x', pets: ['L', 'R'] }, { id: 'b', label: 'b', pets: ['L', 'R'] }, { id: 'c', label: 'c', pets: ['L', 'R'] }];
  assert.ok(has(three, 'the slots hold more than 4 pets'));
  for (const s of STARTER_TEMPLATES) { const r = validateDefinition(s.definition, listKeys); assert.ok(r.ok, `${s.key}: ${r.ok ? '' : r.errors.join('; ')}`); }
  const twoNames = starter('mugshot'); twoNames.variables.push({ key: 'name_2', kind: 'name', label: 'x', maxLength: 16, slot: 'pet1' });
  assert.ok(has(twoNames, 'slot "pet1" must have exactly one name variable'));
});
t('customer variables', () => {
  const idx = (d: TemplateDefinition) => Object.fromEntries(customerVariables(d, lists).filter(v => v.kind === 'name').map(v => [v.key, v.slotIndex]));
  assert.deepEqual(idx(fixture), { name_1: 0, name_2: 1 });
  assert.deepEqual(idx(pair), { name_1: 0, name_2: 1 });
  assert.deepEqual(idx(mugshot), { name_1: 0 });
});
t('names in photo order, prefill', () => {
  assert.deepEqual(nameValuesInSlotOrder(fixture, lists, { name_2: 'Biscuit', name_1: 'Daisy', charge: 'X' }), ['Daisy', 'Biscuit']);
  const vars = customerVariables(fixture, lists);
  assert.deepEqual(prefillName({}, vars, 1, 'Biscuit'), { name_2: 'Biscuit' });
  assert.deepEqual(prefillName({ name_2: 'Typed' }, vars, 1, 'Biscuit'), { name_2: 'Typed' });
});

const saved = (name: string, slug: string, extra: any = {}) => ({ name, breeds: { name: 'Beagle', slug }, animal_type: 'dog', ...extra });
t('sizeInstructionFor', () => {
  assert.equal(sizeInstructionFor([]), undefined); assert.equal(sizeInstructionFor([saved('Daisy', 'beagle')]), undefined);
  const two = [saved('Daisy', 'beagle'), saved('Rex', 'great-dane', { weight: '40' })];
  const old = buildSizeInstruction(two.map(pet => ({ name: pet?.name || 'Pet', breedSlug: pet?.breeds?.slug, weight: (pet as any)?.weight ? Number((pet as any).weight) : undefined, animalType: (pet?.animal_type || 'dog') as 'dog' | 'cat' })));
  assert.equal(sizeInstructionFor(two), old);
  assert.equal(sizeInstructionFor([null, null]), buildSizeInstruction([{ name: 'Pet', animalType: 'dog' }, { name: 'Pet', animalType: 'dog' }]));
});
const twoSlots = buildSlots([{ position: 'left', breedId: null }, { position: 'right', breedId: null }]);
t('slotPlanFor', () => {
  const pets = [{ name: 'Daisy', breeds: { name: 'Beagle' }, animal_type: 'dog' }, null];
  const plan = slotPlanFor(twoSlots, pets)!;
  assert.deepEqual(plan.map(p => p.label), ['Left', 'Right']);
  assert.deepEqual(plan[0].newPet, { name: 'Daisy', breed: 'Beagle', animalType: 'dog' }); assert.equal(plan[1].newPet, undefined);
  // the old inline code in the generate route, as the reference
  const old = twoSlots.map((slot, i) => ({ label: slot.label, now: slotNow(slot), newPet: pets[i] ? { name: (pets[i] as any).name, breed: (pets[i] as any).breeds?.name, animalType: (pets[i] as any).animal_type } : undefined }));
  assert.deepEqual(plan, old);
  assert.equal(slotPlanFor(twoSlots, [pets[0], null, null]), undefined);
  assert.equal(slotPlanFor(buildSlots([{ breedId: null }]), [pets[0]]), undefined);
});
t('severalPetsPromptInput', () => {
  const plan = slotPlanFor(twoSlots, [null, null]);
  const base = { themeName: 'Heroes', styleName: 'Oil', designBreedName: 'Labrador', promptVersion: 'likeness' as const };
  const input = severalPetsPromptInput({ ...base, pets: [null, null], slotPlan: plan, sizeInstruction: 'SIZE' });
  assert.equal(input.petCount, 2); assert.equal(input.likeness, null); assert.equal(input.slotPlan, plan); assert.equal(input.sizeInstruction, 'SIZE');
  assert.equal(input.breedName, 'Labrador'); assert.equal(input.customerBreedName, undefined); assert.equal(input.petCharacteristics, undefined);
  const withPet = severalPetsPromptInput({ ...base, pets: [{ breeds: { name: 'Beagle' }, ai_analysis_data: { physical_characteristics: { pose: 'sit' } } }, null] });
  assert.equal(withPet.breedName, 'Beagle'); assert.equal(withPet.petCharacteristics?.pose, 'sit');
  const prompt = buildPaintingPrompt(input);
  assert.ok(prompt.includes('Left') && prompt.includes('Right'));
  assert.ok(buildPaintingPrompt(severalPetsPromptInput({ ...base, pets: [null, null] })).includes('Left'));
});
t('petBreedIds', () => {
  assert.deepEqual(petBreedIds(pair.slots, [{ breed_id: 'b1' }, { breed_id: 'b2' }]), ['b1', 'b2']);
  assert.deepEqual(petBreedIds(fixture.slots, [{ breed_id: 'x', subjects: [{ position: 'right', breedId: 'r' }, { position: 'left', breedId: 'l' }] }]), ['l', 'r']);
  assert.deepEqual(petBreedIds(fixture.slots, [{ breed_id: 'x' }]), [null, null]);
  assert.deepEqual(petBreedIds(fixture.slots, [{ generation_parameters: { subjects: [{ position: 'left', breedId: 'l' }] } }]), ['l', null]);
  assert.deepEqual(petBreedIds(mixed.slots, [{ breed_id: 'a1' }, null]), ['a1', null, null]);
  assert.deepEqual(subjectsForSlots(['l', 'r']).map(s => s.position), ['left', 'right']);
});
console.log(`compound-pets: ${n} passed`);
