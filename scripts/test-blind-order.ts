/**
 * Blind order for the admin Consistency Test, and the trial model allow-list (no network).
 * Run: npx tsx scripts/test-blind-order.ts
 */
import { blindOrder } from '../lib/admin/blind-order';
import { GEMINI_TRIAL_MODELS, isTrialModel } from '../lib/gemini-models';

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown) => { if (cond) pass++; else { fail++; console.log('FAIL', name); } };

const keys = ['live', 'nb3', 'nb3-minimal', 'live-minimal'];
const a = blindOrder('test-abc', keys);
ok('same id and keys, same order', JSON.stringify(a) === JSON.stringify(blindOrder('test-abc', keys)));
ok('same set of keys in another order, same result', JSON.stringify(a) === JSON.stringify(blindOrder('test-abc', keys.slice().reverse())));
ok('letters run A, B, C… in display order', a.map((x) => x.letter).join('') === 'ABCD');
ok('every key appears exactly once', a.length === keys.length && keys.every((k) => a.filter((x) => x.key === k).length === 1));
ok('one key gives A', JSON.stringify(blindOrder('x', ['only'])) === JSON.stringify([{ key: 'only', letter: 'A' }]));
ok('empty list gives empty result', blindOrder('x', []).length === 0);
const ids = Array.from({ length: 10 }, (_, i) => `id-${i}-${i * 7919}`);
const sorted = keys.slice().sort().join(',');
ok('different ids do not always give the original order', ids.some((id) => blindOrder(id, keys).map((x) => x.key).join(',') !== sorted));
ok('different ids give more than one order', new Set(ids.map((id) => blindOrder(id, keys).map((x) => x.key).join(','))).size > 1);
ok('more than 26 keys get unique letters', new Set(blindOrder('x', Array.from({ length: 30 }, (_, i) => `k${i}`)).map((x) => x.letter)).size === 30);

// Trial models
ok('trial: first listed model', isTrialModel(GEMINI_TRIAL_MODELS[0].id));
ok('trial: nb3', isTrialModel('gemini-nano-banana-3'));
ok('trial: 2.1', isTrialModel('gemini-nano-banana-2.1'));
ok('trial: other model rejected', !isTrialModel('gemini-3-pro-image'));
ok('trial: empty string rejected', !isTrialModel(''));
ok('trial: undefined rejected', !isTrialModel(undefined));
ok('trial: number rejected', !isTrialModel(123));
ok('trial: no duplicate ids', new Set(GEMINI_TRIAL_MODELS.map((m) => m.id)).size === GEMINI_TRIAL_MODELS.length);

console.log(`blind-order: ${pass} passed`);
if (fail) { console.log(`${fail} failed`); process.exit(1); }
