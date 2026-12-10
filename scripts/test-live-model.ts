/**
 * The live image model (Nano Banana 3, minimal thinking) and the 2.1 rollback (no network).
 * Run: npx tsx scripts/test-live-model.ts
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { ThinkingLevel } from '@google/genai';
import { GEMINI_IMAGE_MODELS, GEMINI_TRIAL_MODELS, NANO_BANANA_2_1, NANO_BANANA_3, isTrialModel, thinkingConfigFor } from '../lib/gemini-models';
import { withLiveThinking } from '../lib/ai/usage';

let pass = 0;
const ok = (name: string, cond: unknown) => { assert.ok(cond, name); pass++; };

// thinkingConfigFor
ok('nb3 minimal', thinkingConfigFor(NANO_BANANA_3)?.thinkingLevel === ThinkingLevel.MINIMAL);
ok('nb3 preview minimal', thinkingConfigFor('gemini-nano-banana-3-preview')?.thinkingLevel === ThinkingLevel.MINIMAL);
ok('2.1 none', thinkingConfigFor(NANO_BANANA_2_1) === undefined);
ok('3 pro image none', thinkingConfigFor('gemini-3-pro-image') === undefined);
ok('lite none', thinkingConfigFor('gemini-3.1-flash-lite-image') === undefined);
ok('medium', thinkingConfigFor(NANO_BANANA_3, 'medium')?.thinkingLevel === ThinkingLevel.MEDIUM);
ok('high', thinkingConfigFor(NANO_BANANA_3, 'high')?.thinkingLevel === ThinkingLevel.HIGH);
ok('default sends nothing', thinkingConfigFor(NANO_BANANA_3, 'default') === undefined);
ok('unknown level sends nothing', thinkingConfigFor(NANO_BANANA_3, 'banana') === undefined);
ok('2.1 none at any level', thinkingConfigFor(NANO_BANANA_2_1, 'high') === undefined);

// withLiveThinking
const imageConfig = { imageSize: '2K', aspectRatio: '2:3' };
const nb3Req: any = { model: NANO_BANANA_3, contents: [{ text: 'x' }], config: { imageConfig } };
const snapshot = JSON.stringify(nb3Req);
const out = withLiveThinking(nb3Req);
ok('nb3 gets thinking', out.config.thinkingConfig.thinkingLevel === ThinkingLevel.MINIMAL);
ok('nb3 keeps imageConfig', out.config.imageConfig === imageConfig && out.contents === nb3Req.contents && out.model === NANO_BANANA_3);
ok('input not mutated', JSON.stringify(nb3Req) === snapshot && !('thinkingConfig' in nb3Req.config) && out !== nb3Req && out.config !== nb3Req.config);
const explicit = { model: NANO_BANANA_3, config: { imageConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } } };
ok('explicit thinking wins', withLiveThinking(explicit).config.thinkingConfig.thinkingLevel === ThinkingLevel.HIGH);
const prev = { model: NANO_BANANA_2_1, contents: ['x'], config: { imageConfig } };
ok('2.1 deep-equal and same object', assert.deepStrictEqual(withLiveThinking(prev), { model: NANO_BANANA_2_1, contents: ['x'], config: { imageConfig } }) === undefined && withLiveThinking(prev) === prev);
ok('3 pro image unchanged', (withLiveThinking<any>({ model: 'gemini-3-pro-image', config: { imageConfig } }).config).thinkingConfig === undefined);
const noConfig: any = withLiveThinking<any>({ model: NANO_BANANA_3 });
ok('no config: nb3 gets only thinkingConfig', JSON.stringify(Object.keys(noConfig.config)) === '["thinkingConfig"]');
ok('no config: 2.1 stays without config', !('config' in withLiveThinking({ model: NANO_BANANA_2_1 })));

// Defaults (assumes the test environment does not set the override variables)
ok('pro default is nb3', GEMINI_IMAGE_MODELS.pro === NANO_BANANA_3);
ok('flash default is nb3', GEMINI_IMAGE_MODELS.flash === NANO_BANANA_3);
ok('trial ids', GEMINI_TRIAL_MODELS.map((m) => m.id).join() === `${NANO_BANANA_3},${NANO_BANANA_2_1}`);
ok('trial labels', GEMINI_TRIAL_MODELS.map((m) => m.label).join('|') === 'Nano Banana 3 (live)|Nano Banana 2.1 (previous)');
ok('trial both allowed', isTrialModel(NANO_BANANA_3) && isTrialModel(NANO_BANANA_2_1));
ok('trial other rejected', !isTrialModel('gemini-3-pro-image'));

// Rollback by env var, in a fresh process (the registry reads env at load)
const probe = (env: Record<string, string>, code: string) => execFileSync('npx', ['tsx', '-e', code], { env: { ...process.env, ...env }, encoding: 'utf8' }).trim();
const rollback = JSON.parse(probe({ GEMINI_IMAGE_MODEL_PRO: NANO_BANANA_2_1, GEMINI_IMAGE_MODEL_FLASH: NANO_BANANA_2_1 },
  `import { GEMINI_IMAGE_MODELS, GEMINI_TRIAL_MODELS } from './lib/gemini-models'; import { withLiveThinking } from './lib/ai/usage';
   const r = { model: GEMINI_IMAGE_MODELS.pro, contents: ['x'], config: { imageConfig: { imageSize: '2K' } } };
   console.log(JSON.stringify({ pro: GEMINI_IMAGE_MODELS.pro, flash: GEMINI_IMAGE_MODELS.flash, same: JSON.stringify(withLiveThinking(r)) === JSON.stringify(r), trial: GEMINI_TRIAL_MODELS.map((m) => m.id + ':' + m.label) }));`));
ok('rollback: models are 2.1', rollback.pro === NANO_BANANA_2_1 && rollback.flash === NANO_BANANA_2_1);
ok('rollback: request byte-for-byte unchanged', rollback.same === true);
ok('rollback: trial list de-duplicated', rollback.trial.length === 2 && rollback.trial[0] === `${NANO_BANANA_2_1}:Nano Banana 2.1 (live)` && rollback.trial[1] === `${NANO_BANANA_3}:Nano Banana 3`);
const off = probe({ GEMINI_IMAGE_THINKING: 'default' }, `import { thinkingConfigFor } from './lib/gemini-models'; console.log(String(thinkingConfigFor('${NANO_BANANA_3}')));`);
ok('GEMINI_IMAGE_THINKING=default sends nothing', off === 'undefined');

console.log(`live-model: ${pass} passed`);
