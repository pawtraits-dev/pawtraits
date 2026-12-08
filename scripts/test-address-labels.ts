/**
 * Checks for address labels (lib/fulfillment/address-labels.ts, generateAddressLabels) and the rear label changes.
 * No network, no database. Run: npx tsx scripts/test-address-labels.ts
 * With --sample, also writes /tmp/label-samples.pdf (address labels, then rear labels, with guides).
 */
export {};
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PDFDocument } = require('pdf-lib');
const { buildAddressLabels, addressRefOf, addressNameOf } = require('../lib/fulfillment/address-labels');
const { buildRearLabels, REAR_LABEL_COPIES } = require('../lib/fulfillment/rear-labels');
const { generateAddressLabels, generatePrintLabels } = require('../lib/stock/print-labels');
const { DEFAULT_REFERRAL_RATES } = require('../lib/referrals/rates');

let passed = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); passed++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.deepEqual(a, b, msg); passed++; };

const foamex = (id: string) => ({ id, product_id: 'FOAM-PRINT-M', image_id: 'img-' + id, image_title: 'Game Day Glory', quantity: 1,
  product_data: { product_type: 'physical_print', width_cm: 20, height_cm: 30, medium: { name: 'Foamex' }, size_name: 'Medium' } });
const mug = { id: 'm', product_id: 'MUG', image_id: 'img-m', image_title: 'Mug', quantity: 1, product_data: { product_type: 'mug', name: 'Mug', medium: { name: 'Ceramic' } } };
const order = (o: any = {}) => ({ id: 'o1', order_number: 'PW-1', shipping_first_name: 'Steve', shipping_last_name: 'Quilter', shipping_address_line_1: '12 Fortune Green Rd',
  shipping_address_line_2: 'Flat 3', shipping_city: 'London', shipping_postcode: 'nw6 1dt', shipping_country: 'GB', order_items: [foamex('a')], ...o });

(async () => {
  // UK order: no country
  {
    const [l] = buildAddressLabels([order()]);
    eq(l.lines, ['Steve Quilter', '12 Fortune Green Rd', 'Flat 3', 'London'], 'UK lines');
    eq(l.postcode, 'NW6 1DT', 'postcode upper-cased');
    eq(l.country, '', 'no country line in the UK');
    eq(buildAddressLabels([order({ shipping_country: 'United Kingdom' })])[0].country, '', 'UK by name: no country');
    eq(buildAddressLabels([order({ shipping_country: null })])[0].country, '', 'no country set: none printed');
  }
  // Abroad
  {
    eq(buildAddressLabels([order({ shipping_country: 'FR' })])[0].country, 'France', 'country by code');
    eq(buildAddressLabels([order({ shipping_country: 'Germany' })])[0].country, 'Germany', 'country by name');
  }
  // Missing line 2
  eq(buildAddressLabels([order({ shipping_address_line_2: null })])[0].lines, ['Steve Quilter', '12 Fortune Green Rd', 'London'], 'no line 2');
  // Old single-line address
  eq(buildAddressLabels([order({ shipping_address_line_1: '', shipping_address: '9 Old Rd' })])[0].lines[1], '9 Old Rd', 'old address column');
  // Name fallback
  {
    const n = buildAddressLabels([order({ shipping_first_name: '', shipping_last_name: '', order_type: 'partner_for_client', client_name: 'Jo Client' })]);
    eq(n[0].lines[0], 'Jo Client', 'client name when no shipping name');
    eq(buildAddressLabels([order({ shipping_first_name: '', shipping_last_name: 'Quilter' })])[0].lines[0], 'Quilter', 'last name only');
  }
  // Tidy spaces
  {
    const t = buildAddressLabels([order({ shipping_first_name: '  Steve ', shipping_address_line_1: '12   Fortune\n Green Rd ', shipping_postcode: ' nw6   1dt ' })])[0];
    eq(t.lines.slice(0, 2), ['Steve Quilter', '12 Fortune Green Rd'], 'spaces tidied');
    eq(t.postcode, 'NW6 1DT', 'postcode spaces tidied');
  }
  // No self-print lines: skipped
  {
    const r = buildAddressLabels([order({ id: 'x', order_items: [mug] }), order({ id: 'y' })]);
    eq(r.length, 1, 'order with no foamex lines skipped');
    eq(buildAddressLabels([]).length, 0, 'empty');
  }

  // Order reference: short as is; long ones as "Ref " and the last 8 characters
  {
    eq(buildAddressLabels([order()])[0].ref, 'PW-1', 'a short reference is printed as is');
    eq(addressRefOf('PW-1234567890123'), 'Ref 67890123', 'a 16-character reference: Ref + last 8');
    eq(addressRefOf('PW-1796234543574-8HFnPw'), 'Ref 4-8HFnPw', 'the real long reference');
    eq(addressRefOf('PW-12345678901'), 'PW-12345678901', 'exactly 14 characters stays whole');
    eq(buildAddressLabels([order({ order_number: 'PW-1796234543574-8HFnPw' })])[0].ref, 'Ref 4-8HFnPw', 'built into the label');
    eq(addressRefOf(null), '', 'no order number: none');
  }
  // The name is the shipping name: never a placeholder or an email address
  {
    eq(addressNameOf(order({ shipping_first_name: 'Uploaded', shipping_last_name: 'Pet' })), '', 'placeholder name is not printed');
    eq(addressNameOf(order({ shipping_first_name: 'steve@example.com', shipping_last_name: '' })), '', 'an email is not printed as a name');
    eq(addressNameOf(order({ customer_email: 'steve@example.com', shipping_first_name: 'Steve', shipping_last_name: 'Quilter' })), 'Steve Quilter', 'the shipping name, not the customer email');
    ok(!JSON.stringify(buildAddressLabels([order({ customer_email: 'steve@example.com' })])).includes('@'), 'no email anywhere on the label');
  }

  // PDF generation
  const many = (n: number) => Array.from({ length: n }, () => buildAddressLabels([order()])[0]);
  const pages = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();
  {
    const one = await generateAddressLabels(many(1));
    ok(one.length > 1000 && Buffer.from(one.slice(0, 5)).toString() === '%PDF-', 'valid PDF for 1 label');
    eq(await pages(one), 1, 'one page');
    eq(await pages(await generateAddressLabels(many(22))), 2, '22 labels: two pages');
    eq(await pages(await generateAddressLabels(many(1), { startPosition: 21 })), 1, 'start 21: one page');
    eq(await pages(await generateAddressLabels(many(2), { startPosition: 21 })), 2, 'start 21 with 2 labels: second on page 2');
    eq(await pages(await generateAddressLabels([])), 1, 'empty: one blank page');
    const long = { lines: ['Bartholomew Maximilian Featherstonehaugh-Cholmondeley', 'Apartment 1234, The Extremely Long Building Name Residences', 'Flat 22', 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch', 'Another', 'And another', 'And another still'], postcode: 'LL61 5UJ', country: 'United Kingdom of Great Britain' };
    ok((await generateAddressLabels([long], { showGuides: true })).length > 1000, 'very long lines still draw');
    ok((await generateAddressLabels([{ ...long, ref: 'Ref 74-8HFnPw' }], { showGuides: true })).length > 1000, 'very long lines with a reference still draw');
  }

  // Rear labels: main line is the title; stall labels unchanged
  {
    const o = order({ order_items: [foamex('a')] });
    const r = buildRearLabels([o], null, DEFAULT_REFERRAL_RATES, { breeds: new Map([['a', 'Cocker Spaniel']]), petNames: new Map([['a', 'Biscuit']]) }).labels[0];
    eq(r.title, 'Game Day Glory', 'rear label title is the print name');
    ok(!r.breed, 'rear label has no breed, so the title is the bold line');
    eq(r.petLine, 'Made for Biscuit', 'pet line');
    eq(r.brand, true, 'brand mark on rear labels');
    eq(r.ref, undefined, 'no reference on a rear label');
    ok((await generatePrintLabels([r])).length > 1000, 'rear label draws with the brand mark');
    // Stall labels as the trade-orders route builds them: no paw flag, the breed is the main line
    const stall = { title: 'T', breed: 'Labrador Retriever', sizeCode: 'M', sizeText: '20×30 cm', qrUrl: 'https://pawtraits.pics/S/1M' };
    ok(!('brand' in stall), 'stall labels carry no brand flag');
    const a = await generatePrintLabels([stall]);
    const b = await generatePrintLabels([{ ...stall, brand: false }]);
    eq(Buffer.from(a).length > 1000, true, 'stall label draws');
    ok(a.length === b.length, 'brand false draws the same as no brand');
  }

  // Two copies per print unit, adjacent
  {
    eq(REAR_LABEL_COPIES, 2, 'two copies');
    const q = (n: number, id: string, title: string) => ({ ...foamex(id), quantity: n, image_title: title });
    eq(buildRearLabels([order({ order_items: [q(1, 'a', 'One')] })], null, DEFAULT_REFERRAL_RATES).labels.length, 2, 'quantity 1 gives 2 labels');
    const r = buildRearLabels([order({ order_items: [q(2, 'a', 'One'), q(1, 'b', 'Two')] })], null, DEFAULT_REFERRAL_RATES).labels;
    eq(r.map((l: any) => l.title), ['One', 'One', 'One', 'One', 'Two', 'Two'], 'quantity 2 gives 4 as adjacent pairs, then the next line');
    eq(buildRearLabels([order({ order_items: [q(3, 'a', 'One')] })], null, DEFAULT_REFERRAL_RATES).labels.length, 6, 'quantity 3 gives 6');
  }

  if (process.argv.includes('--sample')) {
    const out = await PDFDocument.create();
    const orders = [order(), order({ shipping_first_name: 'Bartholomew', shipping_last_name: 'Featherstonehaugh-Cholmondeley', shipping_address_line_1: 'The Old Rectory, Church Lane, Great Snoring', shipping_city: 'Fakenham', shipping_postcode: 'nr21 0ha' }),
      order({ shipping_country: 'FR', shipping_city: 'Paris', shipping_postcode: '75001' }), order({ shipping_address_line_2: '' })];
    for (const bytes of [await generateAddressLabels(buildAddressLabels(orders), { showGuides: true }),
      await generatePrintLabels(buildRearLabels(orders, null, DEFAULT_REFERRAL_RATES, { petNames: new Map([['a', 'Biscuit']]) }).labels, { showGuides: true })]) {
      const d = await PDFDocument.load(bytes);
      (await out.copyPages(d, d.getPageIndices())).forEach((p: any) => out.addPage(p));
    }
    fs.writeFileSync('/tmp/label-samples.pdf', await out.save());
  }
  console.log(`address-labels: ${passed} passed`);
})().catch(e => { console.error(e); process.exit(1); });
