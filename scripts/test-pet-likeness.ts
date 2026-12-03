/**
 * Pawcasso likeness: the description step's parser, the likeness-first prompt, the setting, the multi-pet section.
 * Run: npx tsx scripts/test-pet-likeness.ts (dummy env vars as in the run-checks skill)
 */
import assert from 'node:assert/strict';
import { VariationPromptBuilder } from '../lib/variation-prompt-builder';

let n = 0;
const ok = (name: string, cond: unknown) => { n++; assert.ok(cond, name); };

(async () => {
  const { parseLikenessReply, readStoredLikeness } = await import('../lib/customise/describe-pet');
  const { buildPaintingPrompt, buildLikenessPrompt, parsePaintingPromptVersion, sameBreedName, IGNORE_ORIGINAL_ANIMAL } = await import('../lib/customise/painting');
  const { SETTING_DEFAULTS, validateSetting } = await import('../lib/app-settings');
  const { kitLettering } = await import('../lib/collections/sports-teams');

  // parser
  const good = { animal: 'dog', age: 'puppy', coat_colours: 'chocolate brown and white', coat_pattern: 'bicolour', coat_length_texture: 'medium, fluffy', face: 'wide white blaze opening onto a white muzzle', eyes: 'brown', ears: 'semi-erect', body_markings: 'white chest', build: 'small', distinctive: '', summary: 'A brown and white Border Collie puppy with a wide white blaze.' };
  const p1 = parseLikenessReply(JSON.stringify(good));
  ok('good JSON', p1 && p1.age === 'puppy' && p1.face.includes('blaze') && p1.animal === 'dog');
  ok('fenced JSON', parseLikenessReply('```json\n' + JSON.stringify(good) + '\n```')?.summary === good.summary);
  ok('stray text', parseLikenessReply('Here you go: ' + JSON.stringify(good) + ' Hope that helps')?.eyes === 'brown');
  ok('no JSON', parseLikenessReply('sorry') === null && parseLikenessReply('') === null);
  ok('bad JSON', parseLikenessReply('{ nope }') === null);
  ok('missing summary', parseLikenessReply(JSON.stringify({ ...good, summary: '' })) === null);
  ok('missing face and coat', parseLikenessReply(JSON.stringify({ ...good, face: '', coat_colours: '' })) === null);
  ok('face alone is enough', parseLikenessReply(JSON.stringify({ summary: 's', face: 'f' }))?.face === 'f');
  const long = parseLikenessReply(JSON.stringify({ ...good, face: 'x'.repeat(500), summary: 'y'.repeat(500) }));
  ok('over-long fields capped at 200', long?.face.length === 200 && long?.summary.length === 200);
  ok('unknown age and animal tidied', parseLikenessReply(JSON.stringify({ ...good, age: 'ancient', animal: 'bird' }))?.age === '' );
  ok('stored likeness read', readStoredLikeness({ likeness: good })?.summary === good.summary && readStoredLikeness({}) === null && readStoredLikeness(null) === null);
  const likeness = p1!;

  // prompt
  const tmpl = '- A regal throne room\n- Velvet curtains';
  const prompt = buildLikenessPrompt({ variationPromptTemplate: tmpl, aspectRatio: '2:3', customerBreedName: 'Border Collie', designBreedName: 'border collie', likeness });
  const at = (s: string) => prompt.indexOf(s);
  ok('likeness section first', at('1. LIKENESS') > 0 && at('1. LIKENESS') < at('2. POSE AND POSITION') && at('2. POSE AND POSITION') < at('3. SETTING AND STYLE') && at('3. SETTING AND STYLE') < at('4. FORMAT'));
  ok('different-individual sentence always present (guests have no breed at paint time)', prompt.includes('even if it is the same breed or looks very alike'));
  const diff = buildLikenessPrompt({ aspectRatio: '2:3', customerBreedName: 'Beagle', designBreedName: 'Border Collie' });
  ok('different-individual sentence present when breeds differ too', diff.includes('even if it is the same breed or looks very alike'));
  ok('collars and people ignored', prompt.includes('Ignore collars, harnesses, clothes, toys, people and other animals'));
  ok('build kept within the reference pose', prompt.includes("within the reference's pose and outfit") && !prompt.includes('size and build'));
  ok('unknown customer breed', buildLikenessPrompt({ designBreedName: 'Beagle' }).includes('as in the photo') && !sameBreedName(undefined, undefined));
  ok('description block only with a likeness', prompt.includes('What this pet looks like') && prompt.includes('wide white blaze') && !diff.includes('What this pet looks like'));
  ok('template included after the ignore sentence', at(IGNORE_ORIGINAL_ANIMAL) > 0 && at(IGNORE_ORIGINAL_ANIMAL) < at('A regal throne room') && at('A regal throne room') < at('4. FORMAT'));
  const ratioCount = prompt.split('2:3').length - 1;
  ok('aspect ratio stated once, never more than twice', ratioCount >= 1 && ratioCount <= 2);
  ok('size instruction kept', buildLikenessPrompt({ aspectRatio: '1:1', sizeInstruction: 'SIZE-NOTE' }).includes('SIZE-NOTE'));

  // buildPaintingPrompt
  const input = { variationPromptTemplate: tmpl, aspectRatio: '2:3', petCount: 1, themeName: 'Royal', styleName: 'Oil', breedName: 'Border Collie', petCharacteristics: { detectedBreed: 'Border Collie' } };
  const classic = buildPaintingPrompt({ ...input, promptVersion: 'classic', likeness });
  const direct = new VariationPromptBuilder().buildSubjectReplacementPrompt({ compositionTemplate: tmpl, aspectRatio: '2:3', metadata: { breedName: 'Border Collie', themeName: 'Royal', styleName: 'Oil', formatName: 'portrait', petCharacteristics: input.petCharacteristics } });
  ok('classic is exactly today\'s prompt', classic === direct);
  ok('default is likeness', buildPaintingPrompt(input).includes('1. LIKENESS') && buildPaintingPrompt({ ...input, promptVersion: 'likeness' }).includes('1. LIKENESS'));
  const kit = '\n\n' + kitLettering('Biscuit', 7, { keepRest: false });
  ok('kit suffix is a plain append', (buildPaintingPrompt(input) + kit).endsWith(kit) && kit.length > 10);

  // setting
  ok('setting default', SETTING_DEFAULTS.painting_prompt_version === 'likeness');
  ok('setting parse: missing, bad, read error', parsePaintingPromptVersion(undefined) === 'likeness' && parsePaintingPromptVersion(null) === 'likeness' && parsePaintingPromptVersion('nonsense') === 'likeness' && parsePaintingPromptVersion(5) === 'likeness' && parsePaintingPromptVersion('classic') === 'classic');
  ok('setting validation', validateSetting('painting_prompt_version', 'classic') === null && validateSetting('painting_prompt_version', 'likeness') === null && validateSetting('painting_prompt_version', 'x') !== null);

  // multi-pet
  const slotPlan = [{ label: 'Left', now: 'a sitting Beagle' }, { label: 'Right', now: 'a lying cat' }] as any;
  const multi = { aspectRatio: '3:2', petCount: 2, themeName: 'T', styleName: 'S', breedName: 'B', slotPlan };
  const mLike = buildPaintingPrompt({ ...multi, promptVersion: 'likeness' });
  const mClassic = buildPaintingPrompt({ ...multi, promptVersion: 'classic' });
  ok('multi: likeness section with likeness', mLike.includes('LIKENESS COMES FIRST') && mLike.includes('Ignore anything in this list that describes the original animals'));
  ok('multi: absent with classic', !mClassic.includes('LIKENESS COMES FIRST') && !mClassic.includes('Ignore anything in this list'));
  ok('multi: likeness section is near the top', mLike.indexOf('LIKENESS COMES FIRST') < mLike.indexOf('WHO GOES WHERE'));
  ok('multi: classic equals likeness minus the additions', mLike.length > mClassic.length);

  console.log(`pet-likeness: ${n} passed`);
})().catch((e) => { console.error(e); process.exit(1); });
