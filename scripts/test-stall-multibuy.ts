/**
 * Multi-buy saving (10% off 2 prints, 15% off 3 or more, of the counted prints' value): tiers, the saving by number
 * of prints, the cap, the choice against referral and partner discounts, the wording, the settings' validation and
 * the server's price floor. Pure functions only: no network, no database.
 * Run: npx tsx scripts/test-stall-multibuy.ts
 */
import assert from 'node:assert/strict';
import {
  multibuySavingPence as save, multibuyPctFor, nextMultibuyStep as next, parseMultibuyConfig, validateMultibuyPct, validateMultibuyCap,
  multibuyMessage as msg, multibuyLineLabel, basketStallSummary as basket, chooseDiscount, multibuyCeilingPence, MULTIBUY_BIGGER_NOTICE, multibuyLimited,
  DEFAULT_MULTIBUY_PCT, DEFAULT_MULTIBUY_PENCE, validateMultibuyPence,
} from '../lib/stall/multibuy';
import { evaluatePriceCheck as evalCheck, goodsFloorPence, loadProductFacts, recordedDiscounts, applyDiscountChoice, PARTNER_DISCOUNT_RATE } from '../lib/checkout/price-check';
import { SETTING_DEFAULTS, validateSetting, multibuyConfigFromReads } from '../lib/app-settings';
import { resolveStallSize } from '../lib/stall/offer';
import { orderMultibuyPence, basketPrintSummary, serverPrintSummary, parseMultibuyPrintMedia, validateMultibuyPrintMedia, isMultibuyPrintProduct, DEFAULT_MULTIBUY_PRINT_MEDIA } from '../lib/stall/multibuy';
import { multibuyPrintMediaFromRead } from '../lib/app-settings';

let n = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

const CFG = parseMultibuyConfig(DEFAULT_MULTIBUY_PCT, 0);
const T = CFG.pctTiers;
eq(T, [{ count: 2, pct: 10 }, { count: 3, pct: 15 }], 'default tiers are 10% and 15%');
eq(CFG.capPence, 0, 'default: no cap');
eq(parseMultibuyConfig(undefined, undefined), CFG, 'missing settings = defaults');
eq(SETTING_DEFAULTS.multibuy_pct, { '2': 10, '3': 15 }, 'default in settings');
eq(SETTING_DEFAULTS.multibuy_cap_pence, 0, 'default cap in settings is 0 = no limit');
eq(SETTING_DEFAULTS.stall_multibuy_pence, { '2': 500, '3': 1500 }, 'the old fixed-pounds row is left alone');
eq(DEFAULT_MULTIBUY_PENCE, { '2': 500, '3': 1500 }, 'old default kept');
eq(validateMultibuyPence({ '2': 500, '3': 1500 }), null, 'old validation kept');
eq(validateSetting('stall_multibuy_pence', { '2': 500, '3': 1500 }), null, 'old setting still validates');
ok(validateSetting('stall_multibuy_pence', { '2': 1500, '3': 500 }) !== null, 'old setting still rejects a smaller higher tier');

// Percent by number of prints
eq([0, 1, 2, 3, 4, 5, 10].map(c => multibuyPctFor(c, T)), [0, 0, 10, 15, 15, 15, 15], 'percent by count 0/1/2/3/4/5/10');
// Saving by number of prints (counts 1/2/3/5) on £100 of prints
for (const [count, want] of [[0, 0], [1, 0], [2, 1000], [3, 1500], [5, 1500]] as const) eq(save(count, 10000, T), want, `${count} prints on £100`);
// Custom tiers: highest key at or below the count applies
const C = parseMultibuyConfig({ '2': 5, '4': 20 }, 0).pctTiers;
eq([1, 2, 3, 4, 5].map(c => save(c, 10000, C)), [0, 500, 500, 2000, 2000], 'custom tiers');
// Off
eq(parseMultibuyConfig({}, 0).pctTiers, [], 'empty = off');
eq(save(5, 99999, []), 0, 'off saves nothing');
// Bad data = off (never guess money)
for (const bad of ['x', 5, [], null, { '1': 10 }, { '2': -1 }, { '2': 1.5 }, { '2': 51 }, { a: 1 }, { '2': 15, '3': 10 }, { '2': '10' }]) eq(parseMultibuyConfig(bad, 0).pctTiers, [], `bad percent data off: ${JSON.stringify(bad)}`);
for (const bad of ['x', -1, 1.5, null, 100001, [], {}]) eq(parseMultibuyConfig(DEFAULT_MULTIBUY_PCT, bad).pctTiers, [], `bad cap turns the saving off: ${JSON.stringify(bad)}`);

// Rounding to the penny
eq(save(3, 3333, T), 500, '15% of £33.33 = 499.95p -> 500p');
eq(save(2, 3335, T), 334, '10% of £33.35 = 333.5p rounds up to 334p');
eq(save(2, 3334, T), 333, '10% of £33.34 = 333.4p rounds down to 333p');
eq(save(2, 1, T), 0, '10% of 1p is 0p');
eq(save(2, 0, T), 0, 'nothing to save on nothing');
eq(save(3, -50, T), 0, 'negative subtotal');
eq(save(NaN, 5000, T), 0, 'NaN count');
eq(save(3, NaN, T), 0, 'NaN subtotal');

// The cap (0 = none)
eq(save(3, 100000, T, 0), 15000, 'cap 0 = no limit');
eq(save(3, 100000, T, 5000), 5000, 'cap £50 limits £150 to £50');
eq(save(3, 10000, T, 5000), 1500, 'a saving under the cap is untouched');
eq(save(2, 10000, T, 1000), 1000, 'a saving exactly at the cap');
eq(multibuyCeilingPence(T, 0, 20000), 3000, 'unchecked ceiling: top percent of the stated goods');
eq(multibuyCeilingPence(T, 1000, 20000), 1000, 'unchecked ceiling respects the cap');
eq(multibuyCeilingPence([], 0, 20000), 0, 'unchecked ceiling when off');

// Validation (admin write)
eq(validateMultibuyPct({}), null, 'empty valid');
eq(validateMultibuyPct({ '2': 10, '3': 15 }), null, 'default valid');
eq(validateMultibuyPct({ '2': 10, '3': 10 }), null, 'equal is fine');
eq(validateMultibuyPct({ '2': 0, '3': 50 }), null, '0 and 50 are the limits');
ok(validateMultibuyPct({ '2': 10, '3': 5 }) !== null, 'a higher count must not give a smaller percent');
ok(validateMultibuyPct({ '1': 10 }) !== null, 'count below 2');
ok(validateMultibuyPct({ '2': -5 }) !== null, 'negative percent');
ok(validateMultibuyPct({ '2': 51 }) !== null, 'over 50 percent');
ok(validateMultibuyPct({ '2': 7.5 }) !== null, 'fractional percent');
ok(validateMultibuyPct({ two: 5 }) !== null, 'non-numeric key');
ok(validateMultibuyPct([]) !== null && validateMultibuyPct(null) !== null && validateMultibuyPct('x') !== null, 'not an object');
eq(validateSetting('multibuy_pct', { '2': 10, '3': 15 }), null, 'validateSetting accepts');
ok(validateSetting('multibuy_pct', { '2': 15, '3': 10 }) !== null, 'validateSetting rejects');
eq(validateSetting('multibuy_cap_pence', 0), null, 'cap 0 accepted');
eq(validateSetting('multibuy_cap_pence', 2500), null, 'cap £25 accepted');
ok(validateSetting('multibuy_cap_pence', -1) !== null && validateSetting('multibuy_cap_pence', 2.5) !== null && validateSetting('multibuy_cap_pence', '5') !== null, 'bad caps rejected');
ok(validateMultibuyCap(100001) !== null, 'a cap over £1,000 is refused');

// Next step
eq(next(0, T), null, 'no prints, no step');
eq(next(1, T), { addOne: true, nextPct: 10 }, 'one print: add one to save 10%');
eq(next(2, T), { addOne: true, nextPct: 15 }, 'two prints: add one to save 15%');
eq(next(3, T), null, 'three prints: nothing more');
eq(next(1, []), null, 'off: no step');

// Words (percent from the tiers, £X from the computed saving)
const sub = (c: number) => c * 2500;                    // prints at £25
eq(msg(0, T, 0, 0, false), null, 'no prints: no note');
eq(msg(1, T, sub(1), 0, false), 'Add another print and save 10%.', 'online note for 1 print');
eq(msg(2, T, sub(2), 0, false), "You're saving 10% (£5). Add a third print and save 15%.", 'online note for 2 prints');
eq(msg(3, T, sub(3), 0, false), "Multi-buy: you're saving 15% (£11.25).", 'online note for 3 prints');
eq(msg(5, T, sub(5), 0, false), "Multi-buy: you're saving 15% (£18.75).", 'online note for 5 prints');
eq(msg(1, T, sub(1), 0, true), 'Add another print and save 10%. Scan the sticker on the back of it.', 'stall wording for 1');
eq(msg(2, T, sub(2), 0, true), "You're saving 10% (£5). Add a third print and save 15%. Scan the sticker on the back of it.", 'stall wording for 2');
eq(msg(3, T, sub(3), 0, true), "Multi-buy: you're saving 15% (£11.25).", 'stall wording for 3 has no sticker line');
eq(msg(2, [], sub(2), 0, true), null, 'off: no note');
eq(msg(1, parseMultibuyConfig({ '2': 12, '3': 20 }, 0).pctTiers, sub(1), 0, false), 'Add another print and save 12%.', 'percent follows the setting');
eq(msg(3, T, 100000, 5000, false), "Multi-buy: you're saving £50.", 'the limit cut the saving: £ amount only, no percent');
eq(msg(3, T, 100000, 15000, false), "Multi-buy: you're saving 15% (£150).", 'a limit that did not bite: wording unchanged');
eq(msg(3, T, 100000, 20000, false), "Multi-buy: you're saving 15% (£150).", 'a limit above the saving: wording unchanged');
eq(msg(2, T, 100000, 5000, false), "You're saving 10% (£50). Add a third print and save 15%.", 'below the top tier the wording is unchanged');
eq(multibuyLimited(3, 100000, T, 5000), true, 'limited: the limit cut the saving');
eq(multibuyLimited(3, 100000, T, 15000), false, 'not limited: limit equals the saving');
eq(multibuyLimited(3, 100000, T, 0), false, 'not limited: no limit');
eq(multibuyLimited(1, 100000, T, 5000), false, 'not limited: no saving at 1 print');
eq(multibuyLineLabel(3, T, true), 'Multi-buy saving', 'label with the limit: no percent');
eq(multibuyLineLabel(3, T, false), 'Multi-buy saving (15%)', 'label without the limit unchanged');
eq(msg(3, T, 0, 0, false), null, 'three free prints: nothing saved, nothing to say');
eq(multibuyLineLabel(2, T), 'Multi-buy saving (10%)', 'summary line at 2 prints');
eq(multibuyLineLabel(4, T), 'Multi-buy saving (15%)', 'summary line at 4 prints');
eq(MULTIBUY_BIGGER_NOTICE, "Your multi-buy saving is bigger, so we've used that instead.", 'the "bigger" notice');

// Basket reading: only stall lines count
eq(basket([
  { productId: 'stall_print_M', quantity: 1, pricing: { sale_price: 3000 } },
  { productId: 'stall_print_XL', quantity: 1, pricing: { sale_price: 5000 } },
  { productId: '3f8c2a41-0000-4000-8000-000000000000', quantity: 2, pricing: { sale_price: 4500 } },
]), { count: 2, subtotalPence: 8000 }, 'made-to-order lines neither count nor add to the stall subtotal');

// ---- The choice: multi-buy or referral / partner discount, never both ----
{
  const ch = (prints: number, printsSub: number, goods: number, rate: number, cap = 0) =>
    chooseDiscount({ printsSubtotalPence: printsSub, goodsSubtotalPence: goods, pctTiers: T, printCount: prints, capPence: cap, referralRate: rate });
  // Two £25 prints = £50: multi-buy 10% = £5; referral 10% of £50 = £5: a tie goes to the referral
  eq(ch(2, 5000, 5000, 0.10), { multibuyPence: 0, referralPence: 500, applied: 'referral' }, 'referral 10% vs multi-buy 10%: the tie goes to the referral');
  // Three £25 prints = £75: multi-buy 15% = £11.25 beats referral 10% = £7.50
  eq(ch(3, 7500, 7500, 0.10), { multibuyPence: 1125, referralPence: 0, applied: 'multibuy' }, 'multi-buy 15% beats referral 10%');
  // Partner 20% beats multi-buy 15%
  eq(ch(3, 7500, 7500, PARTNER_DISCOUNT_RATE), { multibuyPence: 0, referralPence: 1500, applied: 'referral' }, 'partner 20% beats multi-buy 15%');
  // Mugs and downloads: referral is on the whole goods, multi-buy only on the prints
  eq(ch(2, 5000, 8000, 0.10), { multibuyPence: 0, referralPence: 800, applied: 'referral' }, 'a mug in the basket makes the referral bigger (10% of all goods vs 10% of prints)');
  eq(ch(3, 7500, 9000, 0.10), { multibuyPence: 1125, referralPence: 0, applied: 'multibuy' }, 'multi-buy 15% of prints (£11.25) beats referral 10% of £90 (£9)');
  eq(ch(3, 7500, 12000, 0.10), { multibuyPence: 0, referralPence: 1200, applied: 'referral' }, '... but not 10% of £120 (£12)');
  // Neither
  eq(ch(1, 2500, 2500, 0), { multibuyPence: 0, referralPence: 0, applied: 'none' }, 'one print, no referral: none');
  eq(ch(0, 0, 900, 0), { multibuyPence: 0, referralPence: 0, applied: 'none' }, 'downloads only: none');
  eq(ch(1, 2500, 2500, 0.10), { multibuyPence: 0, referralPence: 250, applied: 'referral' }, 'one print with a referral: the referral');
  eq(ch(3, 7500, 7500, 0), { multibuyPence: 1125, referralPence: 0, applied: 'multibuy' }, 'multi-buy alone');
  // The cap applies to the multi-buy before the comparison
  eq(ch(3, 100000, 100000, 0.10, 5000), { multibuyPence: 0, referralPence: 10000, applied: 'referral' }, 'capped multi-buy (£50) loses to referral 10% of £1,000');
  eq(ch(3, 100000, 100000, 0.05, 5000), { multibuyPence: 0, referralPence: 5000, applied: 'referral' }, 'capped multi-buy (£50) ties referral 5% (£50): the referral');
  eq(ch(3, 100000, 100000, 0.04, 5000), { multibuyPence: 5000, referralPence: 0, applied: 'multibuy' }, 'capped multi-buy (£50) beats referral 4% (£40)');
  eq(ch(3, 7500, NaN, 0.10), { multibuyPence: 0, referralPence: 0, applied: 'none' }, 'unusable goods figure: nothing applied');
}

// ---- The server's floor in each case: the exact amount is ok, £1 under is low ----
{
  const fl = (o: { catalogue: number; stall: number; count: number; printSub: number; rate: number; cap?: number }) =>
    applyDiscountChoice({ catalogue: o.catalogue, stallTotal: o.stall, printCount: o.count, printSubtotal: o.printSub, pctTiers: T, capPence: o.cap ?? 0, referralRate: o.rate });
  const status = (f: ReturnType<typeof fl>, paidForGoods: number, shipping = 500, rewards = 0) =>
    evalCheck({ amount: paidForGoods + shipping, goodsFloor: f.floor, shipping, discountRate: f.discountRate, rewardsAllowed: rewards }).status;

  // Multi-buy only: 2 online prints at £25 = £50, 10% = £5 -> £45
  const a = fl({ catalogue: 5000, stall: 0, count: 2, printSub: 5000, rate: 0 });
  eq([a.floor, a.discountRate, a.choice.applied], [4500, 0, 'multibuy'], 'floor: multi-buy only');
  eq(status(a, 4500), 'ok', 'multi-buy only: the exact amount is ok');
  eq(status(a, 4400), 'low', 'multi-buy only: £1 under is low');
  eq(status(a, 5000), 'ok', 'multi-buy only: paying full price (an old page) is not low');

  // Tie: 2 prints £50, referral 10% = multi-buy 10% = £5 -> referral applied, floor £50 less 10%
  const b = fl({ catalogue: 5000, stall: 0, count: 2, printSub: 5000, rate: 0.10 });
  eq([b.floor, b.discountRate, b.choice.applied], [5000, 0.10, 'referral'], 'floor: a tie goes to the referral (rate kept, no saving taken off first)');
  eq(status(b, 4500), 'ok', 'tie: the exact amount is ok');
  eq(status(b, 4400), 'low', 'tie: £1 under is low');

  // Multi-buy 15% beats referral 10%: 3 prints £75 -> £63.75; the referral is not used
  const c = fl({ catalogue: 7500, stall: 0, count: 3, printSub: 7500, rate: 0.10 });
  eq([c.floor, c.discountRate, c.choice.applied], [6375, 0, 'multibuy'], 'floor: 15% beats a 10% referral; the rate is dropped');
  eq(status(c, 6375), 'ok', 'multi-buy beats referral: the exact amount is ok');
  eq(status(c, 6275), 'low', 'multi-buy beats referral: £1 under is low');
  eq(status(c, 6750 - 0), 'ok', 'a browser that took the referral instead (£67.50) pays more than the floor: not low');
  eq(status(c, 5600), 'low', 'both taken off (£56) is low: they are never combined');

  // Partner 20% beats multi-buy 15%: £75 -> £60
  const d = fl({ catalogue: 7500, stall: 0, count: 3, printSub: 7500, rate: PARTNER_DISCOUNT_RATE });
  eq([d.floor, d.discountRate, d.choice.applied], [7500, 0.20, 'referral'], 'floor: partner 20% beats 15%');
  eq(status(d, 6000), 'ok', 'partner: the exact amount is ok');
  eq(status(d, 5900), 'low', 'partner: £1 under is low');

  // Mixed stall + online, with a mug and a download untouched
  // stall M £30 + online foamex £25 + online art-paper £20 = 3 prints, £75; mug £12 and download £9 outside it
  const e = fl({ catalogue: 2500 + 2000 + 1200 + 900, stall: 3000, count: 3, printSub: 3000 + 2500 + 2000, rate: 0 });
  eq(e.choice.multibuyPence, 1125, 'mixed: 15% of the three prints only (£11.25)');
  eq(e.floor, 3000 + 2500 + 2000 + 1200 + 900 - 1125, 'mixed: the mug and the download stay full price');
  eq(status(e, e.floor), 'ok', 'mixed: the exact amount is ok');
  eq(status(e, e.floor - 100), 'low', 'mixed: £1 under is low');

  // The cap
  const f = fl({ catalogue: 100000, stall: 0, count: 3, printSub: 100000, rate: 0, cap: 5000 });
  eq(f.floor, 95000, 'cap: £50 off £1,000');
  eq(status(f, 95000), 'ok', 'cap: the exact amount is ok');
  eq(status(f, 94500), 'low', 'cap: £5 under is low (on a £1,000 basket the existing 0.5% rounding tolerance is about £4.75)');

  // Credit comes off last
  eq(status(a, 4000, 500, 500), 'ok', 'credit comes off after the saving');
  eq(status(a, 3900, 500, 500), 'low', 'credit: £1 under is low');
  // Skipping delivery is still caught; no prints = no change
  const g = fl({ catalogue: 2500, stall: 0, count: 0, printSub: 0, rate: 0 });
  eq([g.floor, g.discountRate, g.choice.applied], [2500, 0, 'none'], 'no prints: nothing changes');
  eq(status(g, 2500), 'ok', 'no prints: the exact amount is ok');
  eq(evalCheck({ amount: 2500, goodsFloor: g.floor, shipping: 395, discountRate: 0, rewardsAllowed: 0 }).status, 'low', 'skipping delivery is still caught');
  // goodsFloorPence unchanged behaviour
  eq(goodsFloorPence(0, 6000, 600), 5400, 'floor = stall - saving');
  eq(goodsFloorPence(2500, 6000, 600), 7900, 'catalogue goods are untouched by the saving');
  eq(goodsFloorPence(0, 1000, 1500), 0, 'saving never takes the floor below the prints');
  eq(goodsFloorPence(1000, 0, 1500, 1000), 0, 'floor: saving capped at the print subtotal');
  eq(goodsFloorPence(3000, 0, 1500, 1000), 2000, 'floor: a mug in the basket is not discounted beyond the print subtotal');
  eq(goodsFloorPence(4000, 3000, 500, 3000 + 2500), 6500, 'floor: stall + online, one saving');
}

// ---- What gets recorded: the saving applied (0 when the referral won), so discount_amount is 0 only when the multi-buy won ----
{
  const won = chooseDiscount({ printsSubtotalPence: 7500, goodsSubtotalPence: 7500, pctTiers: T, printCount: 3, capPence: 0, referralRate: 0.10 });
  eq([won.multibuyPence, won.referralPence], [1125, 0], 'multi-buy won: recorded saving 1125, referral discount 0 (discount_amount stays 0)');
  const lost = chooseDiscount({ printsSubtotalPence: 5000, goodsSubtotalPence: 5000, pctTiers: T, printCount: 2, capPence: 0, referralRate: 0.10 });
  eq([lost.multibuyPence, lost.referralPence], [0, 500], 'referral won: recorded multi-buy 0, referral discount 500');
}

// Settings read: no row = default, error = off
{
  const row = (value: unknown) => ({ data: { value }, error: null });
  const none = { data: null, error: null };
  const down = { data: null, error: new Error('down') };
  eq(multibuyConfigFromReads(none, none), CFG, 'no rows = default 10% / 15%, no cap');
  eq(multibuyConfigFromReads(row({}), none).pctTiers, [], 'row {} = off');
  eq(multibuyConfigFromReads(down, none).pctTiers, [], 'percent read error = off, not default');
  eq(multibuyConfigFromReads(none, down).pctTiers, [], 'cap read error = off, not default');
  eq(multibuyConfigFromReads(row({ '2': 7 }), none).pctTiers, [{ count: 2, pct: 7 }], 'row value used');
  eq(multibuyConfigFromReads(none, row(2500)), { pctTiers: T, capPence: 2500 }, 'cap row used');
  eq(multibuyConfigFromReads(row('junk'), none).pctTiers, [], 'unusable percent row = off');
  eq(multibuyConfigFromReads(none, row('junk')).pctTiers, [], 'unusable cap row = off');
  eq(multibuyConfigFromReads(row(null), none).pctTiers, [], 'a stored null percent is unusable = off');
  // The old fixed-pounds row: switched off before, so deploying must not switch the saving back on
  eq(multibuyConfigFromReads(none, none, row({})).pctTiers, [], 'new row missing, old row {} = off');
  eq(multibuyConfigFromReads(none, none, row({ '2': 0, '3': 0 })).pctTiers, [], 'new row missing, old row all 0 = off');
  eq(multibuyConfigFromReads(none, none, row({ '2': 500, '3': 1500 })), CFG, 'new row missing, old row with amounts = defaults');
  eq(multibuyConfigFromReads(none, none, row({ '2': 0, '3': 1500 })), CFG, 'new row missing, old row with one amount = defaults');
  eq(multibuyConfigFromReads(none, none, none), CFG, 'new and old rows missing = defaults');
  eq(multibuyConfigFromReads(none, none, down).pctTiers, [], 'new row missing, old row read error = off');
  eq(multibuyConfigFromReads(row({ '2': 7 }), none, row({})).pctTiers, [{ count: 2, pct: 7 }], 'new row present: the old {} row is ignored');
  eq(multibuyConfigFromReads(row({ '2': 7 }), none, down).pctTiers, [{ count: 2, pct: 7 }], 'new row present: an old-row read error is ignored');
  eq(multibuyConfigFromReads(none, none, row('junk')), CFG, 'old row unusable (not an object) = defaults');
}

// What the order records: what the browser actually applied, capped at the server's figures
{
  const refOk: { applied: boolean; discount: number; ownerCustomerId: string | null; reason: string } = { applied: true, discount: 700, ownerCustomerId: 'owner-1', reason: 'ok' };
  const refNo = { applied: false, discount: 0, ownerCustomerId: null, reason: 'no code' };
  const rd = (browserMultibuy: number, browserReferral: number, serverChoice: 'multibuy' | 'referral' | 'none', multibuyCandidate: number, referralCandidate = refOk) =>
    recordedDiscounts({ browserMultibuy, browserReferral, serverChoice, multibuyCandidate, referralCandidate });
  eq(rd(500, 0, 'referral', 500), { multibuyPence: 500, useReferral: false, referralPence: 0 }, 'browser only multi-buy, server chose referral: multi-buy recorded');
  eq(rd(500, 0, 'multibuy', 500), { multibuyPence: 500, useReferral: false, referralPence: 0 }, 'browser only multi-buy, server chose multi-buy: recorded');
  eq(rd(0, 700, 'multibuy', 900), { multibuyPence: 0, useReferral: true, referralPence: 700 }, 'browser only referral, server chose multi-buy: referral recorded, owner kept by the candidate');
  eq(refOk.ownerCustomerId, 'owner-1', 'the referral candidate keeps its owner');
  eq(rd(0, 700, 'multibuy', 900, refNo), { multibuyPence: 0, useReferral: false, referralPence: 0 }, 'browser only referral, not confirmed: nothing recorded');
  eq(rd(500, 700, 'multibuy', 900), { multibuyPence: 500, useReferral: false, referralPence: 0 }, 'both claimed, server chose multi-buy: only multi-buy');
  eq(rd(500, 700, 'referral', 900), { multibuyPence: 0, useReferral: true, referralPence: 700 }, 'both claimed, server chose referral: only referral');
  eq(rd(500, 700, 'none', 900), { multibuyPence: 0, useReferral: false, referralPence: 0 }, 'both claimed, server chose neither: nothing');
  eq(rd(0, 0, 'multibuy', 900), { multibuyPence: 0, useReferral: false, referralPence: 0 }, 'neither claimed: nothing recorded');
  eq(rd(undefined as any, undefined as any, 'multibuy', 900), { multibuyPence: 0, useReferral: false, referralPence: 0 }, 'missing figures: nothing recorded');
  eq(rd(2000, 0, 'multibuy', 900), { multibuyPence: 900, useReferral: false, referralPence: 0 }, 'multi-buy capped at the server figure');
  eq(rd(300, 0, 'multibuy', 900), { multibuyPence: 300, useReferral: false, referralPence: 0 }, 'multi-buy capped at the browser claim');
  eq(rd(0, 2000, 'referral', 0), { multibuyPence: 0, useReferral: true, referralPence: 700 }, 'referral capped at the server figure');
  eq(rd(0, 300, 'referral', 0), { multibuyPence: 0, useReferral: true, referralPence: 300 }, 'referral capped at the browser claim');
  eq(rd(2000, 2000, 'referral', 900), { multibuyPence: 0, useReferral: true, referralPence: 700 }, 'both claimed: each capped');
  eq(rd(500, 0, 'none', 0), { multibuyPence: 0, useReferral: false, referralPence: 0 }, 'server multi-buy figure 0: nothing recorded');
}

// Basket line sizes: each line is priced at its own size; an unpriced size is refused, never re-priced
const priced = ['S', 'M', 'L'] as const;
eq(resolveStallSize('S', [...priced], 'L', true), 'S', 'strict: own size S despite last scan L');
eq(resolveStallSize('L', [...priced], 'S', true), 'L', 'strict: own size L');
eq(resolveStallSize('XL', [...priced], 'M', true), null, 'strict: XL with no price refused');
eq(resolveStallSize(null, [...priced], 'L', true), null, 'strict: no size refused');
eq(resolveStallSize('XL', [...priced], 'L', false), 'L', 'browsing: falls back to the scanned size');
eq(resolveStallSize(null, [...priced], null, false), 'M', 'browsing: falls back to M');

// Admin order view
eq(orderMultibuyPence('{"stallMultibuy":500}'), 500, 'order metadata as JSON string');
eq(orderMultibuyPence({ stallMultibuy: 1500 }), 1500, 'order metadata as object');
eq(orderMultibuyPence('{}'), 0, 'none');
eq(orderMultibuyPence('not json'), 0, 'bad json');
eq(orderMultibuyPence(null), 0, 'null');

// Digital downloads (and made-to-order prints) never count towards the multi-buy and never get the saving
{
  const stall = (size: string, pence: number) => ({ productId: `stall_print_${size}`, quantity: 1, pricing: { sale_price: pence } });
  const download = (pence: number) => ({ productId: '5b1f0c2e-0000-4000-8000-00000000d1g1', quantity: 1, pricing: { sale_price: pence }, product: { product_type: 'digital_download' } });
  const madeToOrder = (pence: number) => ({ productId: '9a2e7d10-0000-4000-8000-000000000f0a', quantity: 2, pricing: { sale_price: pence } });
  const s1 = basket([stall('M', 3000), download(900), download(900)]);
  eq(s1.count, 1, 'downloads do not count: one stall print plus two downloads is a count of 1');
  eq(s1.subtotalPence, 3000, 'downloads are not in the stall subtotal');
  eq(save(s1.count, s1.subtotalPence, T), 0, 'no saving with one stall print and downloads');
  const s2 = basket([download(900), download(900), download(900)]);
  eq(save(s2.count, s2.subtotalPence, T), 0, 'downloads only: no saving');
  const s3 = basket([stall('S', 2000), stall('M', 3000), download(900), madeToOrder(2500)]);
  eq(s3.count, 2, 'two stall prints counted; the download and the made-to-order print are not');
  eq(save(s3.count, s3.subtotalPence, T), 500, 'two stall prints (£50) save 10% = £5, whatever else is in the basket');
  const s4 = basket([stall('S', 2000), stall('S', 2000), stall('M', 3000), download(900)]);
  eq(save(s4.count, s4.subtotalPence, T), 1050, 'three stall prints (£70) save 15% = £10.50; the download is still full price');
  ok(save(s4.count, s4.subtotalPence, T) <= s4.subtotalPence, 'the saving never exceeds what the stall prints cost');
}

// ---- Online prints count too (one saving for stall + online prints) ----
{
  const PM = DEFAULT_MULTIBUY_PRINT_MEDIA;
  eq(PM, ['foamex', 'foam-print', 'art-paper', 'wood-frame', 'acrylic-block'], 'default print media');
  eq(SETTING_DEFAULTS.multibuy_print_media, PM, 'default print media in settings');
  eq(parseMultibuyPrintMedia(undefined), PM, 'missing setting = default media');
  eq(parseMultibuyPrintMedia(null), [], 'a stored null is unusable = online off');
  eq(parseMultibuyPrintMedia('foamex'), [], 'unusable stored value = online off');
  eq(parseMultibuyPrintMedia(['Foamex!']), [], 'bad slug = online off');
  eq(parseMultibuyPrintMedia(['art-paper']), ['art-paper'], 'a valid list is used');
  eq(parseMultibuyPrintMedia([]), [], 'an empty list means no online media count');
  eq(multibuyPrintMediaFromRead({ data: null, error: null }), PM, 'no row = default media');
  eq(multibuyPrintMediaFromRead({ data: null, error: new Error('x') }), [], 'failed read = online prints off');
  eq(multibuyPrintMediaFromRead({ data: { value: 'junk' }, error: null }), [], 'unusable stored value = online prints off');
  eq(multibuyPrintMediaFromRead({ data: { value: ['wood-frame'] }, error: null }), ['wood-frame'], 'stored list is read');
  eq(validateSetting('multibuy_print_media', ['foamex']), null, 'valid setting');
  ok(validateSetting('multibuy_print_media', 'foamex') !== null, 'a string is not a list');
  ok(validateSetting('multibuy_print_media', [3]) !== null, 'numbers are not slugs');
  ok(validateMultibuyPrintMedia(Array.from({ length: 21 }, (_, i) => `m${i}`)) !== null, 'at most 20 media');

  const line = (medium: string | null, type: string, pence: number, quantity = 1, productId = 'a1111111-0000-4000-8000-000000000001') =>
    ({ productId, quantity, pricing: { sale_price: pence }, product: { product_type: type, medium: medium ? { slug: medium } : undefined } });
  const stall = (size: string, pence: number) => ({ productId: `stall_print_${size}`, quantity: 1, pricing: { sale_price: pence } });
  const saving = (items: any[]) => { const b = basketPrintSummary(items, PM); return save(b.count, b.subtotalPence, T); };

  eq(saving([line('foamex', 'physical_print', 2500), line('foamex', 'physical_print', 3500)]), 600, '2 online foamex prints (£60) save 10% = £6');
  eq(saving([line('art-paper', 'physical_print', 2000, 3)]), 900, '3 art-paper prints in one line (quantity 3, £60) save 15% = £9');
  eq(saving([stall('M', 3000), line('wood-frame', 'physical_print', 4000)]), 700, '1 stall + 1 online print (£70) save £7');
  eq(saving([line('foam-print', 'physical_print', 5000), line('acrylic-block', 'physical_print', 5000), line('art-paper', 'physical_print', 1500)]), 1725, 'three online prints in three media (£115) save 15% = £17.25');
  eq(saving([line('mug', 'physical_print', 1200), line('mug', 'physical_print', 1200)]), 0, '2 mugs: no saving');
  eq(saving([line('foamex', 'physical_print', 2500), line('mug', 'physical_print', 1200)]), 0, '1 print + 1 mug: no saving');
  eq(saving([line('phone-case', 'physical_print', 2500), line('phone-case', 'physical_print', 2500)]), 0, 'phone cases never count');
  eq(saving([line('foamex', 'physical_print', 2500), line('phone-case', 'physical_print', 2500)]), 0, '1 print + 1 phone case: no saving');
  eq(saving([line('digital', 'digital_download', 900, 3)]), 0, 'downloads never count');
  eq(saving([line('foamex', 'digital_download', 900), line('foamex', 'digital_download', 900)]), 0, 'a download never counts, even with a print medium');
  eq(saving([line('foamex', 'physical_print', 2500), line('digital', 'digital_download', 900)]), 0, '1 print + 1 download: no saving');
  eq(saving([line('foamex', 'physical_print', 2500, 2), line('mug', 'physical_print', 1200), line('digital', 'digital_download', 900)]), 500, '2 prints + a mug + a download: only the prints are discounted (10% of £50)');
  eq(saving([line(null, 'physical_print', 2500), line(null, 'physical_print', 2500)]), 0, 'no medium known: not counted');
  eq(saving([{ productId: 'x', quantity: 2, pricing: { sale_price: 2500 } }]), 0, 'no product object: not counted');
  eq(basketPrintSummary([stall('S', 2000), line('foamex', 'physical_print', 2500, 2)], PM), { count: 3, subtotalPence: 7000, stallCount: 1 }, 'stall + quantity 2 online: count 3, subtotal 70');
  eq(basketPrintSummary([line('art-paper', 'physical_print', 2000, 2)], ['foamex']), { count: 0, subtotalPence: 0, stallCount: 0 }, 'a medium not in the setting does not count');
  ok(isMultibuyPrintProduct('physical_print', 'foamex', PM) && !isMultibuyPrintProduct('hybrid', 'foamex', PM), 'only physical prints');
  const capB = basketPrintSummary([line('foamex', 'physical_print', 100), line('foamex', 'physical_print', 150)], PM);
  eq(save(capB.count, capB.subtotalPence, T), 25, '10% of £2.50 = 25p');
  eq(basket([stall('M', 3000), line('foamex', 'physical_print', 2500) as any]).count, 1, 'basketStallSummary still counts stall lines only');

  // Server counting from loaded products: the browser's claims are not consulted
  const products = new Map<string, any>([
    ['p1', { product_type: 'physical_print', mediumSlug: 'foamex' }],
    ['p2', { product_type: 'physical_print', mediumSlug: 'mug' }],
    ['p3', { product_type: 'digital_download', mediumSlug: 'digital' }],
    ['p4', { product_type: 'physical_print', mediumSlug: 'art-paper' }],
  ]);
  const unitPence = new Map<string, number>([['p1', 2500], ['p2', 1200], ['p3', 900], ['p4', 2000]]);
  const sp = (lines: Array<{ productId: string; quantity: number }>, stallCount = 0, stallTotalPence = 0) => serverPrintSummary({ stallCount, stallTotalPence, lines, products, unitPence, printMedia: PM });
  eq(sp([{ productId: 'p1', quantity: 2 }]), { count: 2, subtotalPence: 5000 }, 'server: 2 foamex prints');
  eq(sp([{ productId: 'p1', quantity: 1 }, { productId: 'p2', quantity: 1 }, { productId: 'p3', quantity: 2 }]), { count: 1, subtotalPence: 2500 }, 'server: mug and downloads do not count');
  eq(sp([{ productId: 'p4', quantity: 1 }], 1, 3000), { count: 2, subtotalPence: 5000 }, 'server: stall + online combine');
  eq(sp([{ productId: 'unknown', quantity: 5 }]), { count: 0, subtotalPence: 0 }, 'server: a product it did not load never counts');
  eq(serverPrintSummary({ stallCount: 0, stallTotalPence: 0, lines: [{ productId: 'p1', quantity: 2 }], products, unitPence: new Map(), printMedia: PM }), { count: 0, subtotalPence: 0 }, 'server: no price, no count');
  // Client and server give the same count, subtotal and choice for the same basket
  const clientB = basketPrintSummary([stall('M', 3000), line('foamex', 'physical_print', 2500, 2, 'p1'), line('mug', 'physical_print', 1200, 1, 'p2'), line('digital', 'digital_download', 900, 1, 'p3')], PM);
  const serverB = sp([{ productId: 'p1', quantity: 2 }, { productId: 'p2', quantity: 1 }, { productId: 'p3', quantity: 1 }], 1, 3000);
  eq([clientB.count, clientB.subtotalPence], [serverB.count, serverB.subtotalPence], 'client and server agree on the same basket');
  const goods = 3000 + 5000 + 1200 + 900;
  const clientChoice = chooseDiscount({ printsSubtotalPence: clientB.subtotalPence, goodsSubtotalPence: goods, pctTiers: T, printCount: clientB.count, capPence: 0, referralRate: 0.10 });
  const serverChoice = applyDiscountChoice({ catalogue: 5000 + 1200 + 900, stallTotal: 3000, printCount: serverB.count, printSubtotal: serverB.subtotalPence, pctTiers: T, capPence: 0, referralRate: 0.10 }).choice;
  eq(clientChoice, serverChoice, 'client and server make the same choice (a correct basket is never flagged low)');
  eq(clientChoice.applied, 'multibuy', 'three prints (£80) at 15% = £12 beat 10% of £101.00 (£10.10)');
}

// ---- A failed read never turns the price check off, and never guesses towards a saving ----
const readErrorChecks = async () => {
  const PM3 = DEFAULT_MULTIBUY_PRINT_MEDIA;
  const rows: Record<string, any[]> = {
    products: [{ id: 'p1', product_type: 'physical_print', medium_id: 'm1', requires_shipping: true }],
    media: [{ id: 'm1', slug: 'foamex' }],
  };
  const mockDb = (errors: string[]) => ({
    from: (table: string) => ({ select: (_c: string) => ({ in: async (_col: string, _v: string[]) => errors.includes(table) ? { data: null, error: new Error(table) } : { data: rows[table], error: null } }) }),
  });
  const lines = [{ productId: 'p1', quantity: 2 }];
  const prices = new Map([['p1', 2500]]);
  const run = (errors: string[]) => loadProductFacts(mockDb(errors), lines, prices, T, PM3);
  const goodRead = await run([]);
  eq(goodRead, { needsShipping: true, onlinePrints: { count: 2, subtotalPence: 5000 } }, 'no errors: delivery needed, 2 online prints counted');
  const noProducts = await run(['products']);
  eq(noProducts, { needsShipping: false, onlinePrints: { count: 0, subtotalPence: 0 } }, 'products read error: no throw, delivery not insisted on, no online prints');
  const noMedia = await run(['media']);
  eq(noMedia, { needsShipping: true, onlinePrints: { count: 0, subtotalPence: 0 } }, 'media read error: no throw, online count 0, delivery still needed');
  // With those counts the amount is still checked against catalogue prices (a result, not "unchecked")
  const f = applyDiscountChoice({ catalogue: 5000, stallTotal: 0, printCount: noMedia.onlinePrints.count, printSubtotal: noMedia.onlinePrints.subtotalPence, pctTiers: T, capPence: 0, referralRate: 0 });
  eq(f.floor, 5000, 'media error: floor has no saving');
  eq(evalCheck({ amount: 4500, goodsFloor: f.floor, shipping: 0, discountRate: f.discountRate, rewardsAllowed: 0 }).status, 'low', 'media error: a basket with the online saving is held as low (safe side)');
  eq((await loadProductFacts(mockDb([]), lines, prices, [], PM3)).onlinePrints.count, 0, 'tiers off: nothing counted');
};

readErrorChecks().then(() => {
  console.log(`test-stall-multibuy: ${n} passed`);
}).catch(e => { console.error(e); process.exit(1); });
