/**
 * Stall multi-buy saving: tiers, the saving by number of prints, the upsell wording, the setting's validation
 * and the server's price floor. Pure functions only: no network, no database.
 * Run: npx tsx scripts/test-stall-multibuy.ts
 */
import assert from 'node:assert/strict';
import { stallMultibuySaving as save, nextMultibuyStep as next, parseMultibuyTiers as parse, validateMultibuyPence as validate, multibuyMessage as msg, marginalMultibuySaving as marginal, basketStallSummary as basket, DEFAULT_MULTIBUY_PENCE } from '../lib/stall/multibuy';
import { evaluatePriceCheck as evalCheck, goodsFloorPence, loadProductFacts } from '../lib/checkout/price-check';
import { SETTING_DEFAULTS, validateSetting, multibuyTiersFromRead } from '../lib/app-settings';
import { resolveStallSize } from '../lib/stall/offer';
import { orderMultibuyPence, basketPrintSummary, serverPrintSummary, parseMultibuyPrintMedia, validateMultibuyPrintMedia, isMultibuyPrintProduct, DEFAULT_MULTIBUY_PRINT_MEDIA } from '../lib/stall/multibuy';
import { multibuyPrintMediaFromRead } from '../lib/app-settings';

let n = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

const T = parse(DEFAULT_MULTIBUY_PENCE);
eq(T, [{ count: 2, savingPence: 500 }, { count: 3, savingPence: 1500 }], 'default tiers');
eq(parse(undefined), T, 'missing setting = defaults');
eq(parse(null), T, 'null setting = defaults');
eq(SETTING_DEFAULTS.stall_multibuy_pence, { '2': 500, '3': 1500 }, 'default in settings');

// Saving by number of stall prints (subtotal large enough)
for (const [count, want] of [[0, 0], [1, 0], [2, 500], [3, 1500], [4, 1500], [10, 1500]] as const) eq(save(count, 20000, T), want, `${count} prints`);
// Custom tiers: highest key at or below the count applies
const C = parse({ '2': 300, '4': 1000 });
eq([1, 2, 3, 4, 5].map(c => save(c, 99999, C)), [0, 300, 300, 1000, 1000], 'custom tiers');
// Off
eq(parse({}), [], 'empty = off');
eq(save(5, 99999, []), 0, 'off saves nothing');
// Bad data = off (never guess money)
for (const bad of ['x', 5, [], { '1': 100 }, { '2': -1 }, { '2': 1.5 }, { a: 1 }, { '2': 1500, '3': 500 }, { '2': '500' }]) eq(parse(bad), [], `bad data off: ${JSON.stringify(bad)}`);
// Capped by what the prints cost
eq(save(3, 1000, T), 1000, 'saving capped at the stall subtotal');
eq(save(2, 0, T), 0, 'nothing to save on nothing');
eq(save(3, -50, T), 0, 'negative subtotal');
eq(save(NaN, 5000, T), 0, 'NaN count');

// Validation (admin write)
eq(validate({}), null, 'empty valid');
eq(validate({ '2': 500, '3': 1500 }), null, 'default valid');
eq(validate({ '2': 500, '3': 500 }), null, 'equal is fine');
ok(validate({ '2': 500, '3': 100 }) !== null, 'a higher count must not save less');
ok(validate({ '1': 500 }) !== null, 'count below 2');
ok(validate({ '2': -5 }) !== null, 'negative pence');
ok(validate({ '2': 5.5 }) !== null, 'fractional pence');
ok(validate({ two: 5 }) !== null, 'non-numeric key');
ok(validate([]) !== null && validate(null) !== null && validate('x') !== null, 'not an object');
eq(validateSetting('stall_multibuy_pence', { '2': 500, '3': 1500 }), null, 'validateSetting accepts');
ok(validateSetting('stall_multibuy_pence', { '2': 1500, '3': 500 }) !== null, 'validateSetting rejects');

// Next step
eq(next(0, T), null, 'no prints, no step');
eq(next(1, T), { addOne: true, totalSavingAfter: 500, extraSaving: 500 }, 'one print: add one to save £5');
eq(next(2, T), { addOne: true, totalSavingAfter: 1500, extraSaving: 1000 }, 'two prints: add one to save £15 in total');
eq(next(3, T), null, 'three prints: nothing more');
eq(next(1, []), null, 'off: no step');

// Words (amounts come from the tiers)
eq(msg(0, T), null, 'no prints: no note');
eq(msg(1, T), 'Add another print and save £5. Scan the sticker on the back of it.', 'message for 1');
eq(msg(2, T), "You're saving £5. Add a third print and save £15 in total. Scan the sticker on the back of it.", 'message for 2');
eq(msg(3, T), "Multi-buy: you're saving £15.", 'message for 3');
eq(msg(7, T), "Multi-buy: you're saving £15.", 'message for 7');
eq(msg(2, []), null, 'off: no note');
eq(msg(1, parse({ '2': 750, '3': 2000 })), 'Add another print and save £7.50. Scan the sticker on the back of it.', 'amounts follow the setting');

// Joining a basket: the extra saving the buy sheet takes off the total shown
eq(marginal(0, 0, 3000, T), 0, 'first print: nothing off');
eq(marginal(1, 3000, 3000, T), 500, 'second print: £5 off');
eq(marginal(2, 6000, 3000, T), 1000, 'third print: a further £10 (£15 in total)');
eq(marginal(3, 9000, 3000, T), 0, 'fourth print: nothing more');

// Basket reading: only stall lines count
eq(basket([
  { productId: 'stall_print_M', quantity: 1, pricing: { sale_price: 3000 } },
  { productId: 'stall_print_XL', quantity: 1, pricing: { sale_price: 5000 } },
  { productId: '3f8c2a41-0000-4000-8000-000000000000', quantity: 2, pricing: { sale_price: 4500 } },
]), { count: 2, subtotalPence: 8000 }, 'made-to-order lines neither count nor add to the stall subtotal');

// The server's floor: stall prints + catalogue - saving, then referral %, then credit
const stall = 6000;                         // two prints at £30
const saving = save(2, stall, T);           // £5
eq(goodsFloorPence(0, stall, saving), 5500, 'floor = stall - saving');
eq(goodsFloorPence(2500, stall, saving), 8000, 'catalogue goods are untouched by the saving');
eq(goodsFloorPence(0, 1000, 1500), 0, 'saving never takes the floor below the stall prints');
const floor = goodsFloorPence(0, stall, saving);
const st = (amount: number, over: Partial<{ discountRate: number; rewardsAllowed: number; goodsFloor: number; shipping: number }> = {}) =>
  evalCheck({ amount, goodsFloor: floor, shipping: 0, discountRate: 0, rewardsAllowed: 0, ...over }).status;
eq(st(5500), 'ok', 'exact amount with the saving is ok');
eq(st(6000), 'ok', 'an old page that skips the saving is not low');
eq(st(5000), 'low', '£5 under the floor is low');
// Referral 10% comes off the goods after the saving: 5500 * 0.9 = 4950
eq(evalCheck({ amount: 4950, goodsFloor: floor, shipping: 0, discountRate: 0.10, rewardsAllowed: 0 }).required, 4950, 'referral taken after the saving');
eq(st(4950, { discountRate: 0.10 }), 'ok', 'saving then 10% referral, exact, is ok');
eq(st(4450, { discountRate: 0.10 }), 'low', '£5 under that is low');
eq(st(5400, { discountRate: 0.10 }), 'ok', 'skipping the saving but taking the referral is still not low');
eq(st(4500, { discountRate: 0.10, rewardsAllowed: 450 }), 'ok', 'then credit comes off last');
eq(st(5500, { goodsFloor: 5500, shipping: 395 }), 'low', 'skipping delivery is still caught');

// Upper limit: £50
eq(validate({ '2': 5000, '3': 5000 }), null, '£50 is allowed');
ok(/£50/.test(validate({ '2': 5001 }) || ''), 'above £50 refused with a clear message');
ok(validate({ '2': 500, '3': 150000 }) !== null, 'typing pence for pounds is refused');

// Note amounts use the capped saving
eq(msg(2, T, 300), "You're saving £3. Add a third print and save £15 in total. Scan the sticker on the back of it.", 'note: capped saving at 2 prints');
eq(msg(3, T, 1000), "Multi-buy: you're saving £10.", 'note: capped saving at 3 prints');
eq(msg(3, T, 99999), "Multi-buy: you're saving £15.", 'note: uncapped when the prints cost more');

// Settings read: no row = default, error = off
eq(multibuyTiersFromRead({ data: null, error: null }), T, 'no row = default tiers');
eq(multibuyTiersFromRead({ data: { value: {} }, error: null }), [], 'row {} = off');
eq(multibuyTiersFromRead({ data: null, error: new Error('down') }), [], 'read error = off, not default');
eq(multibuyTiersFromRead({ data: { value: { '2': 700 } }, error: null }), [{ count: 2, savingPence: 700 }], 'row value used');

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
  const T = parse(DEFAULT_MULTIBUY_PENCE);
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
  eq(save(s3.count, s3.subtotalPence, T), 500, 'two stall prints save £5, whatever else is in the basket');
  const s4 = basket([stall('S', 2000), stall('S', 2000), stall('M', 3000), download(900)]);
  eq(save(s4.count, s4.subtotalPence, T), 1500, 'three stall prints save £15; the download is still full price');
  ok(save(s4.count, s4.subtotalPence, T) <= s4.subtotalPence, 'the saving never exceeds what the stall prints cost');
}

// ---- Online prints count too (one saving for stall + online prints) ----
{
  const T2 = parse(DEFAULT_MULTIBUY_PENCE);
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
  const saving = (items: any[]) => { const b = basketPrintSummary(items, PM); return save(b.count, b.subtotalPence, T2); };

  eq(saving([line('foamex', 'physical_print', 2500), line('foamex', 'physical_print', 3500)]), 500, '2 online foamex prints save £5');
  eq(saving([line('art-paper', 'physical_print', 2000, 3)]), 1500, '3 art-paper prints in one line (quantity 3) save £15');
  eq(saving([stall('M', 3000), line('wood-frame', 'physical_print', 4000)]), 500, '1 stall + 1 online print save £5');
  eq(saving([line('foam-print', 'physical_print', 5000), line('acrylic-block', 'physical_print', 5000), line('art-paper', 'physical_print', 1500)]), 1500, 'three online prints in three media save £15');
  eq(saving([line('mug', 'physical_print', 1200), line('mug', 'physical_print', 1200)]), 0, '2 mugs: no saving');
  eq(saving([line('foamex', 'physical_print', 2500), line('mug', 'physical_print', 1200)]), 0, '1 print + 1 mug: no saving');
  eq(saving([line('phone-case', 'physical_print', 2500), line('phone-case', 'physical_print', 2500)]), 0, 'phone cases never count');
  eq(saving([line('foamex', 'physical_print', 2500), line('phone-case', 'physical_print', 2500)]), 0, '1 print + 1 phone case: no saving');
  eq(saving([line('digital', 'digital_download', 900, 3)]), 0, 'downloads never count');
  eq(saving([line('foamex', 'digital_download', 900), line('foamex', 'digital_download', 900)]), 0, 'a download never counts, even with a print medium');
  eq(saving([line('foamex', 'physical_print', 2500), line('digital', 'digital_download', 900)]), 0, '1 print + 1 download: no saving');
  eq(saving([line(null, 'physical_print', 2500), line(null, 'physical_print', 2500)]), 0, 'no medium known: not counted');
  eq(saving([{ productId: 'x', quantity: 2, pricing: { sale_price: 2500 } }]), 0, 'no product object: not counted');
  eq(basketPrintSummary([stall('S', 2000), line('foamex', 'physical_print', 2500, 2)], PM), { count: 3, subtotalPence: 7000, stallCount: 1 }, 'stall + quantity 2 online: count 3, subtotal 70');
  eq(basketPrintSummary([line('art-paper', 'physical_print', 2000, 2)], ['foamex']), { count: 0, subtotalPence: 0, stallCount: 0 }, 'a medium not in the setting does not count');
  ok(isMultibuyPrintProduct('physical_print', 'foamex', PM) && !isMultibuyPrintProduct('hybrid', 'foamex', PM), 'only physical prints');
  // Cap at the print subtotal
  const capB = basketPrintSummary([line('foamex', 'physical_print', 100), line('foamex', 'physical_print', 150)], PM);
  eq(save(capB.count, capB.subtotalPence, T2), 250, 'saving capped at what the prints cost (£2.50 of £5)');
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
  // Client and server give the same count and subtotal for the same basket
  const clientB = basketPrintSummary([stall('M', 3000), line('foamex', 'physical_print', 2500, 2, 'p1'), line('mug', 'physical_print', 1200, 1, 'p2'), line('digital', 'digital_download', 900, 1, 'p3')], PM);
  const serverB = sp([{ productId: 'p1', quantity: 2 }, { productId: 'p2', quantity: 1 }, { productId: 'p3', quantity: 1 }], 1, 3000);
  eq([clientB.count, clientB.subtotalPence], [serverB.count, serverB.subtotalPence], 'client and server agree on the same basket');

  // Price-check floor with online prints, the saving and a referral rate (10%)
  const online = sp([{ productId: 'p1', quantity: 2 }]);              // 2 x £25 = £50
  const sv = save(online.count, online.subtotalPence, T2);              // £5
  eq(sv, 500, 'floor test: saving is £5');
  const fl = goodsFloorPence(online.subtotalPence, 0, sv, online.subtotalPence);
  eq(fl, 4500, 'floor = £50 - £5');
  const required = Math.round(fl * 0.9);                                // 10% referral after the saving = £40.50
  eq(required, 4050, 'referral taken from the goods after the saving');
  const chk = (paid: number, floorV = fl) => evalCheck({ amount: paid + 500, goodsFloor: floorV, shipping: 500, discountRate: 0.10, rewardsAllowed: 0 }).status;
  eq(chk(required), 'ok', 'exact amount with the saving and referral is ok');
  eq(chk(required - 500), 'low', '£5 under is low');
  eq(chk(Math.round(online.subtotalPence * 0.9)), 'ok', 'a customer who skipped the saving (paid more) is not low');
  eq(goodsFloorPence(4000, 3000, 500, 3000 + 2500), 6500, 'floor: stall + online, one saving of £5');
  eq(goodsFloorPence(1000, 0, 1500, 1000), 0, 'floor: saving capped at the print subtotal');
  eq(goodsFloorPence(3000, 0, 1500, 1000), 2000, 'floor: a mug in the basket is not discounted beyond the print subtotal');

  // Wording for online-only baskets (no stall print)
  eq(msg(1, T2, Infinity, false), 'Add another print and save £5.', 'online note for 1 print');
  eq(msg(2, T2, Infinity, false), "You're saving £5. Add a third print and save £15 in total.", 'online note for 2 prints');
  eq(msg(3, T2, Infinity, false), "Multi-buy: you're saving £15.", 'online note for 3 prints');
  eq(msg(5, T2, Infinity, false), "Multi-buy: you're saving £15.", 'online note for 5 prints');
  eq(msg(0, T2, Infinity, false), null, 'no prints, no note');
  eq(msg(2, [], Infinity, false), null, 'tiers off, no note');
  eq(msg(1, T2, Infinity, true), 'Add another print and save £5. Scan the sticker on the back of it.', 'a stall print keeps the stall wording');
  eq(msg(2, T2, Infinity, true), "You're saving £5. Add a third print and save £15 in total. Scan the sticker on the back of it.", 'a stall print keeps the stall wording at 2');
}

// ---- A failed read never turns the price check off, and never guesses towards a saving ----
const readErrorChecks = async () => {
  const T3 = parse(DEFAULT_MULTIBUY_PENCE);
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
  const run = (errors: string[]) => loadProductFacts(mockDb(errors), lines, prices, T3, PM3);
  const goodRead = await run([]);
  eq(goodRead, { needsShipping: true, onlinePrints: { count: 2, subtotalPence: 5000 } }, 'no errors: delivery needed, 2 online prints counted');
  const noProducts = await run(['products']);
  eq(noProducts, { needsShipping: false, onlinePrints: { count: 0, subtotalPence: 0 } }, 'products read error: no throw, delivery not insisted on, no online prints');
  const noMedia = await run(['media']);
  eq(noMedia, { needsShipping: true, onlinePrints: { count: 0, subtotalPence: 0 } }, 'media read error: no throw, online count 0, delivery still needed');
  // With those counts the amount is still checked against catalogue prices (a result, not "unchecked")
  const floorNoMedia = goodsFloorPence(5000, 0, save(noMedia.onlinePrints.count, noMedia.onlinePrints.subtotalPence, T3), noMedia.onlinePrints.subtotalPence);
  eq(floorNoMedia, 5000, 'media error: floor has no saving');
  eq(evalCheck({ amount: 4500, goodsFloor: floorNoMedia, shipping: 0, discountRate: 0, rewardsAllowed: 0 }).status, 'low', 'media error: a basket with the online saving is held as low (safe side)');
  eq((await loadProductFacts(mockDb([]), lines, prices, [], PM3)).onlinePrints.count, 0, 'tiers off: nothing counted');
};

readErrorChecks().then(() => {
  console.log(`test-stall-multibuy: ${n} passed`);
}).catch(e => { console.error(e); process.exit(1); });
