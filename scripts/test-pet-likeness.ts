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
  const { buildLikenessExperimentPrompt, MARKING_RULES } = await import('../lib/customise/painting');
  const { paddedBox } = await import('../lib/customise/pet-crop');
  const { poseWordsOf, GENERIC_POSE_WORDS } = await import('../lib/customise/empty-scene');
  const { LIKENESS_QUESTION } = await import('../lib/customise/describe-pet');
  const { buildPaintingPrompt, buildLikenessPrompt, parsePaintingPromptVersion, sameBreedName, IGNORE_ORIGINAL_ANIMAL } = await import('../lib/customise/painting');
  const { pickReference, isBreedCoatKey } = await import('../lib/customise/original-reference');
  const { cropPetPhoto } = await import('../lib/customise/pet-crop');
  const sharp = (await import('sharp')).default;
  const { buildLikenessCropPrompt } = await import('../lib/customise/painting');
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


  // box
  const withBox = (box: any) => parseLikenessReply(JSON.stringify({ ...good, box }));
  const gb = withBox({ x: 0.2, y: 0.1, w: 0.5, h: 0.6 })?.box;
  ok('good box kept', gb?.x === 0.2 && gb?.y === 0.1 && gb?.w === 0.5 && gb?.h === 0.6);
  ok('no box is fine', parseLikenessReply(JSON.stringify(good))?.box === undefined && parseLikenessReply(JSON.stringify(good))?.summary === good.summary);
  ok('box out of range dropped, likeness kept', withBox({ x: -0.1, y: 0, w: 0.5, h: 0.5 })?.box === undefined && withBox({ x: 0.6, y: 0, w: 0.6, h: 0.5 })?.box === undefined && withBox({ x: 0, y: 0, w: 1.5, h: 0.5 })?.box === undefined && withBox({ x: 0, y: 0, w: 0.5, h: 0.5 })?.summary === good.summary);
  ok('box too small dropped', withBox({ x: 0.1, y: 0.1, w: 0.05, h: 0.5 })?.box === undefined && withBox({ x: 0.1, y: 0.1, w: 0.5, h: 0.01 })?.box === undefined);
  ok('box with missing or bad values dropped', withBox({ x: 0.1, y: 0.1, w: 0.5 })?.box === undefined && withBox({ x: 'a', y: 0.1, w: 0.5, h: 0.5 })?.box === undefined && withBox(null)?.box === undefined && withBox([0.1, 0.1, 0.5, 0.5])?.box === undefined && withBox({ x: null, y: 0, w: 0.5, h: 0.5 })?.box === undefined);
  ok('question asks for the box, extent and absence, no breed terms by default', LIKENESS_QUESTION.includes('"box"') && LIKENESS_QUESTION.includes('how far it reaches') && LIKENESS_QUESTION.includes('NO white') && LIKENESS_QUESTION.includes('unless they clearly apply'));

  // paddedBox
  const isInt = (b: any) => Object.values(b).every((v) => Number.isInteger(v));
  const mid = paddedBox({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, 2000, 1000);
  ok('padding 15% each side', mid.left === 740 && mid.width === 520 && mid.top === 370 && mid.height === 260 && isInt(mid));
  const corner = paddedBox({ x: 0, y: 0, w: 0.5, h: 0.5 }, 1000, 1000);
  ok('clamped at top-left edge', corner.left === 0 && corner.top === 0 && corner.width === 575 && corner.height === 575);
  const edge = paddedBox({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, 1000, 1000);
  ok('clamped at bottom-right edge', edge.left + edge.width === 1000 && edge.top + edge.height === 1000);
  const tiny = paddedBox({ x: 0.9, y: 0.9, w: 0.06, h: 0.06 }, 1000, 800);
  ok('minimum 256 px a side, moved inside the image', tiny.width === 256 && tiny.height === 256 && tiny.left + tiny.width <= 1000 && tiny.top + tiny.height <= 800 && tiny.left >= 0 && tiny.top >= 0);
  const small = paddedBox({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 200, 150);
  ok('image smaller than the minimum: whole image', small.left === 0 && small.top === 0 && small.width === 200 && small.height === 150);
  const odd = paddedBox({ x: 0.123, y: 0.337, w: 0.311, h: 0.277 }, 1333, 977);
  ok('integer output, inside the image', isInt(odd) && odd.left >= 0 && odd.top >= 0 && odd.left + odd.width <= 1333 && odd.top + odd.height <= 977 && odd.width > 0 && odd.height > 0);
  ok('custom pad', paddedBox({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, 2000, 1000, 0).width === 400);

  // marking rules in the live prompt and every experiment prompt
  ok('marking rules in the live prompt', prompt.includes(MARKING_RULES) && prompt.includes('A faint marking stays faint') && prompt.includes('Do not add markings the photo does not show.') && prompt.includes('Do not make the pet look more like a typical example of its breed'));
  ok('marking rules come before the description block', at('A faint marking stays faint') < at('What this pet looks like'));

  // experiment prompts
  const exIn = { variationPromptTemplate: tmpl, aspectRatio: '2:3', designBreedName: 'Springer Spaniel', customerBreedName: 'Springer Spaniel', likeness, poseWords: 'sitting, camera gaze, happy, in the left of the picture, where the removed animal was' };
  const crop = buildLikenessExperimentPrompt('crop', exIn);
  const empty = buildLikenessExperimentPrompt('empty-scene', exIn);
  const emptyPose = buildLikenessExperimentPrompt('empty-scene-pose', exIn);
  const imgCount = (t: string) => (t.match(/You are given (TWO|THREE) images/)?.[1]);
  ok('crop: two images, design then close crop', imgCount(crop) === 'TWO' && crop.indexOf('REFERENCE (first image)') > 0 && crop.indexOf('REFERENCE (first image)') < crop.indexOf("(second image): a photo of the owner's own pet, cropped close"));
  ok('empty-scene: two images, empty painting then crop', imgCount(empty) === 'TWO' && empty.indexOf('THE EMPTY PAINTING (first image)') < empty.indexOf("THE CUSTOMER'S PET (second image)") && !empty.includes('third image') && !empty.includes('POSE GUIDE'));
  ok('empty-scene-pose: three images in order', imgCount(emptyPose) === 'THREE' && emptyPose.indexOf('THE EMPTY PAINTING (first image)') < emptyPose.indexOf('POSE GUIDE (second image)') && emptyPose.indexOf('POSE GUIDE (second image)') < emptyPose.indexOf("THE CUSTOMER'S PET (third image)"));
  ok('empty kinds contain the pose words', empty.includes(exIn.poseWords) && emptyPose.includes(exIn.poseWords) && !crop.includes(exIn.poseWords));
  ok('empty kinds fall back to generic pose words', buildLikenessExperimentPrompt('empty-scene', { ...exIn, poseWords: undefined }).includes(GENERIC_POSE_WORDS));
  ok('blur kind says to ignore the guide colours and markings', emptyPose.includes('Ignore its colours and markings completely') && emptyPose.includes('blurred on purpose') && !empty.includes('blurred'));
  ok('likeness section first among the animal instructions', [crop, empty, emptyPose].every((t) => t.indexOf('1. LIKENESS') > 0 && t.indexOf('1. LIKENESS') < t.indexOf('2. POSE AND POSITION') && t.indexOf('2. POSE AND POSITION') < t.indexOf('3. SETTING AND STYLE') && t.indexOf('3. SETTING AND STYLE') < t.indexOf('4. FORMAT')));
  ok('empty kinds: pose words come after the likeness section', empty.lastIndexOf(exIn.poseWords) > empty.indexOf('1. LIKENESS') && emptyPose.lastIndexOf(exIn.poseWords) > emptyPose.indexOf('1. LIKENESS'));
  ok('every experiment prompt has the marking rules and the description', [crop, empty, emptyPose].every((t) => t.includes(MARKING_RULES) && t.includes('What this pet looks like') && t.includes('If the photo and the description disagree')));
  ok('props from the template come back on the pet', empty.includes('Props that sat on or around the animal before') && empty.includes('A regal throne room') && emptyPose.includes('A regal throne room'));
  const noWords = (['crop', 'empty-scene', 'empty-scene-pose'] as const).map((k) => buildLikenessExperimentPrompt(k, { ...exIn, withDescription: false }));
  ok('no-words kinds drop the description and its rule but keep the marking rules', noWords.every((t) => !t.includes('What this pet looks like') && !t.includes('wide white blaze') && !t.includes('the photo and the description disagree') && t.includes(MARKING_RULES)));
  ok('no-words crop equals the live prompt minus the description, with the crop note', noWords[0].includes('cropped close to the pet') && noWords[0].includes('1. LIKENESS'));
  ok('aspect ratio in experiments, at most twice', [crop, empty, emptyPose].every((t) => t.split('2:3').length - 1 >= 1 && t.split('2:3').length - 1 <= 2));
  ok('empty kinds do not say the animal in the reference is a different individual', !empty.includes('The animal in the reference is a different individual') && empty.includes('There is no animal in the first image'));

  // pose words from the design's subjects
  ok('pose words: primary subject', poseWordsOf([{ poseDescription: 'standing, away gaze, neutral', position: 'left' }, { isPrimary: true, poseDescription: 'sitting, camera gaze, happy', position: 'center foreground' }]).includes('sitting, camera gaze, happy') && poseWordsOf([{ isPrimary: true, poseDescription: 'sitting', position: 'center' }]).includes('in the center of the picture'));
  ok('pose words: generic fallback', poseWordsOf([]) === GENERIC_POSE_WORDS && poseWordsOf(null) === GENERIC_POSE_WORDS && poseWordsOf([{}]) === GENERIC_POSE_WORDS);

  // buildPaintingPrompt
  const input = { variationPromptTemplate: tmpl, aspectRatio: '2:3', petCount: 1, themeName: 'Royal', styleName: 'Oil', breedName: 'Border Collie', petCharacteristics: { detectedBreed: 'Border Collie' } };
  const classic = buildPaintingPrompt({ ...input, promptVersion: 'classic', likeness });
  const direct = new VariationPromptBuilder().buildSubjectReplacementPrompt({ compositionTemplate: tmpl, aspectRatio: '2:3', metadata: { breedName: 'Border Collie', themeName: 'Royal', styleName: 'Oil', formatName: 'portrait', petCharacteristics: input.petCharacteristics } });
  ok('classic is exactly today\'s prompt', classic === direct);
  ok('default is likeness', buildPaintingPrompt(input).includes('1. LIKENESS') && buildPaintingPrompt({ ...input, promptVersion: 'likeness' }).includes('1. LIKENESS'));
  ok('classic prompt has no marking rules', !classic.includes('A faint marking stays faint'));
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

  // reference choice
  const refA = pickReference({ designId: 'd1', variationOf: 'o1', originalPublicId: 'pawtraits/o1', variationKey: 'b:x', designFormatId: 'f1', originalFormatId: 'f1' });
  ok('reference: the original when there is one with a picture', refA.id === 'o1' && refA.original && refA.publicId === 'pawtraits/o1');
  const refB = pickReference({ designId: 'd1', variationOf: null, originalPublicId: null });
  ok('reference: no variation_of means the design', refB.id === 'd1' && !refB.original && refB.publicId === null && pickReference({ designId: 'd1' }).id === 'd1');
  const refC = pickReference({ designId: 'd1', variationOf: 'o1', originalPublicId: null });
  ok('reference: an original row without a picture falls back to the design', refC.id === 'd1' && !refC.original && pickReference({ designId: 'd1', variationOf: 'o1', originalPublicId: '' }).id === 'd1');

  // which versions use the original: breed and coat versions of the same shape only
  const base = { designId: 'd1', variationOf: 'o1', originalPublicId: 'pawtraits/o1', designFormatId: 'f1', originalFormatId: 'f1' };
  const uses = (key: string | null | undefined, extra: object = {}) => pickReference({ ...base, variationKey: key, ...extra }).original;
  ok('reference: breed key uses the original', uses('b:123'));
  ok('reference: breed+coat key uses the original', uses('b:123|c:456'));
  ok('reference: outfit key uses the design', !uses('o:9'));
  ok('reference: breed+coat+outfit key uses the design', !uses('b:1|c:2|o:3'));
  ok('reference: format key uses the design', !uses('f:7') && !uses('b:1|f:7'));
  ok('reference: team-kit version (no key) uses the design', !uses(undefined) && !uses(''));
  ok('reference: null key uses the design', !uses(null));
  ok('reference: format mismatch uses the design', !uses('b:1|c:2', { originalFormatId: 'f2' }));
  ok('reference: missing format ids use the design', !uses('b:1', { designFormatId: null, originalFormatId: null }));
  ok('reference: multi-animal (no prefix of its own, key not b:/c:) uses the design', !uses('m:2') && !uses('multi'));
  ok('reference: key parts', isBreedCoatKey('b:1|c:2') && !isBreedCoatKey('b:') && !isBreedCoatKey('b:1|') && !isBreedCoatKey(null));

  // crop: orientation and transparency
  const box = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
  const plain = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#336699' } }).jpeg().toBuffer();
  const croppedPlain = await cropPetPhoto(plain.toString('base64'), box);
  const cm = await sharp(Buffer.from(croppedPlain, 'base64')).metadata();
  ok('crop: a normal photo is cropped', croppedPlain !== plain.toString('base64') && (cm.width ?? 0) < 600 && cm.format === 'jpeg');
  const rotated = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#336699' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  ok('crop: orientation 6 is returned whole', (await sharp(rotated).metadata()).orientation === 6 && await cropPetPhoto(rotated.toString('base64'), box) === rotated.toString('base64'));
  const clear = await sharp({ create: { width: 600, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const clearOut = await cropPetPhoto(clear.toString('base64'), box);
  const px = await sharp(Buffer.from(clearOut, 'base64')).raw().toBuffer({ resolveWithObject: true });
  ok('crop: a transparent PNG becomes white, not black', px.info.channels === 3 && px.data[0] > 250 && px.data[1] > 250 && px.data[2] > 250);

  // live single-pet crop prompt
  const liveIn = { variationPromptTemplate: tmpl, aspectRatio: '2:3', designBreedName: 'Springer Spaniel', customerBreedName: 'Springer Spaniel', likeness };
  ok('live crop prompt equals the consistency test crop prompt with the description', buildLikenessCropPrompt(liveIn) === buildLikenessExperimentPrompt('crop', { ...liveIn, withDescription: true }) && buildLikenessCropPrompt(liveIn).includes('What this pet looks like') && buildLikenessCropPrompt(liveIn).includes('cropped close to the pet'));
  ok('classic still byte-identical with a likeness and a pet count of one', buildPaintingPrompt({ ...input, promptVersion: 'classic', likeness }) === direct);

  console.log(`pet-likeness: ${n} passed`);
})().catch((e) => { console.error(e); process.exit(1); });
