/**
 * Checks for the combined label sheet (lib/fulfillment/combined-labels.ts, generateCombinedLabels).
 * No network, no database. Run: npx tsx scripts/test-combined-labels.ts
 * With --sample, also writes /tmp/combined-labels-sample.pdf (with guides).
 */
export {};
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PDFDocument } = require('pdf-lib');
const { buildCombinedRows } = require('../lib/fulfillment/combined-labels');
const { generateCombinedLabels } = require('../lib/stock/print-labels');
const { DEFAULT_REFERRAL_RATES } = require('../lib/referrals/rates');

let passed = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); passed++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.deepEqual(a, b, msg); passed++; };

const foamex = (id: string, title = 'Game Day Glory', quantity = 1) => ({ id, product_id: 'FOAM-PRINT-M', image_id: 'img-' + id, image_title: title, quantity,
  product_data: { product_type: 'physical_print', width_cm: 20, height_cm: 30, medium: { name: 'Foamex' }, size_name: 'Medium' } });
const mug = { id: 'm', product_id: 'MUG', image_id: 'img-m', image_title: 'Mug', quantity: 1, product_data: { product_type: 'mug', name: 'Mug', medium: { name: 'Ceramic' } } };
const order = (o: any = {}) => ({ id: 'o1', order_number: 'PW-1', shipping_first_name: 'Steve', shipping_last_name: 'Quilter', shipping_address_line_1: '12 Fortune Green Rd',
  shipping_address_line_2: 'Flat 3', shipping_city: 'London', shipping_postcode: 'nw6 1dt', shipping_country: 'GB', order_items: [foamex('a')], ...o });
const build = (orders: any[]) => buildCombinedRows(orders, null, DEFAULT_REFERRAL_RATES);
const pages = async (rowCount: number, startRow: number) => {
  const rows = build([order({ order_items: Array.from({ length: rowCount }, (_, i) => foamex('p' + i, 'Print ' + i)) })]).rows;
  eq(rows.length, rowCount, `${rowCount} rows built`);
  return (await PDFDocument.load(await generateCombinedLabels(rows, { startRow }))).getPageCount();
};

(async () => {
  // One order, one print: one row
  {
    const { rows } = build([order()]);
    eq(rows.length, 1, '1 print gives 1 row');
    eq(rows[0].address.lines[0], 'Steve Quilter', 'the row carries the address');
    eq(rows[0].address.postcode, 'NW6 1DT', 'postcode tidied');
    eq(rows[0].rear.title, 'Game Day Glory', 'the row carries the rear label');
    eq(rows[0].rear.ref, undefined, 'no reference on the rear label');
    eq(rows[0].address.ref, 'PW-1', 'the address label carries the order reference');
  }
  // Two prints: two rows, same address; quantity 2: two rows
  {
    const two = build([order({ order_items: [foamex('a', 'One'), foamex('b', 'Two')] })]).rows;
    eq(two.map((r: any) => r.rear.title), ['One', 'Two'], '2 prints give 2 rows, in line order');
    eq(two[0].address, two[1].address, 'same address on both rows');
    ok(two[0].address !== two[1].address, 'each row has its own address object');
    const qty = build([order({ order_items: [foamex('a', 'One', 2)] })]).rows;
    eq(qty.length, 2, 'quantity 2 gives 2 rows');
    eq(qty[0].address, qty[1].address, 'same address for both units');
    eq(build([order({ order_items: [foamex('a', 'One', 3), foamex('b', 'Two')] })]).rows.length, 4, 'quantity 3 plus 1 gives 4 rows');
  }
  // Selection order is kept
  {
    const rows = build([
      order({ id: 'o1', order_number: 'PW-1', shipping_first_name: 'Ann', order_items: [foamex('a', 'A1'), foamex('b', 'A2')] }),
      order({ id: 'o2', order_number: 'PW-2', shipping_first_name: 'Bob', order_items: [foamex('c', 'B1')] }),
    ]).rows;
    eq(rows.map((r: any) => r.rear.title), ['A1', 'A2', 'B1'], 'orders keep their order');
    eq(rows.map((r: any) => r.address.lines[0].split(' ')[0]), ['Ann', 'Ann', 'Bob'], 'addresses follow their orders');
  }
  // Non-foamex lines and orders are skipped
  {
    eq(build([order({ order_items: [mug, foamex('a', 'Only')] })]).rows.map((r: any) => r.rear.title), ['Only'], 'a mug line is skipped');
    eq(build([order({ order_items: [mug] })]).rows.length, 0, 'an order with no prints gives no rows');
    eq(build([order({ id: 'o1', order_items: [mug] }), order({ id: 'o2', order_items: [foamex('a', 'Kept')] })]).rows.length, 1, 'such an order is skipped, not blank');
  }
  // Thumbnails and pet names flow through
  {
    const r = buildCombinedRows([order()], null, DEFAULT_REFERRAL_RATES, { petNames: new Map([['a', 'Biscuit']]), publicIds: new Map([['a', 'pub/1']]) });
    eq(r.rows[0].rear.petLine, 'Made for Biscuit', 'pet name');
    eq(buildCombinedRows([order()], null, DEFAULT_REFERRAL_RATES, { petNames: new Map([['a', 'Uploaded Pet']]) }).rows[0].rear.petLine, undefined, 'placeholder pet name: no line');
    eq(buildCombinedRows([order()], null, DEFAULT_REFERRAL_RATES, { titles: new Map([['a', 'Midnight Sonata']]) }).rows[0].rear.title, 'Midnight Sonata', 'design name flows through');
    eq(Array.from(r.thumbKeys.keys()), ['pub/1'], 'thumbnail key collected');
  }
  // Page counts
  {
    eq(await pages(7, 1), 1, '7 rows from row 1: 1 page');
    eq(await pages(8, 1), 2, '8 rows from row 1: 2 pages');
    eq(await pages(1, 7), 1, '1 row from row 7: 1 page');
    eq(await pages(2, 7), 2, '2 rows from row 7: 2 pages');
    eq(await pages(8, 7), 2, '8 rows from row 7: 2 pages (1 + 7)');
    eq(await pages(9, 7), 3, '9 rows from row 7: 3 pages');
    eq(await pages(8, 99), 2, 'startRow is clamped to 7 (1 + 7 rows)');
    eq((await PDFDocument.load(await generateCombinedLabels([]))).getPageCount(), 1, 'no rows: one blank page');
  }

  if (process.argv.includes('--sample')) {
    const orders = [
      order({ id: 'o1', order_items: [foamex('a', 'Game Day Glory'), foamex('b', 'Midnight Sonata', 2)] }),
      order({ id: 'o2', order_number: 'PW-2', shipping_first_name: 'Bartholomew', shipping_last_name: 'Featherstonehaugh-Cholmondeley', shipping_address_line_1: 'The Old Rectory, Church Lane, Great Snoring', shipping_city: 'Fakenham', shipping_postcode: 'nr21 0ha', order_items: [foamex('c', 'Sir Barkalot')] }),
      order({ id: 'o3', order_number: 'PW-3', shipping_country: 'FR', shipping_city: 'Paris', shipping_postcode: '75001', order_items: [foamex('d', 'Le Chien', 3)] }),
    ];
    const { rows } = buildCombinedRows(orders, null, DEFAULT_REFERRAL_RATES, { petNames: new Map([['a', 'Biscuit'], ['b', 'Uploaded Pet'], ['d', 'Fifi']]) });
    fs.writeFileSync('/tmp/combined-labels-sample.pdf', await generateCombinedLabels(rows, { startRow: 2, showGuides: true }));
    console.log(`sample: ${rows.length} rows, /tmp/combined-labels-sample.pdf`);
  }
  console.log(`combined-labels: ${passed} passed`);
})().catch(e => { console.error(e); process.exit(1); });
