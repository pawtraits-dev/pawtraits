/** QR report roll-ups: per design (with details) and per breed. Run: npx tsx scripts/test-qr-report.ts */
import assert from 'node:assert/strict';
import { rollUpImages, rollUpBreeds, mergeCardScans, NO_BREED, MISSING_DESIGN, type ScanRow, type DesignDetails } from '../lib/stock/qr-report';

export {};
let passed = 0;
const t = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name); throw e; } };

const info = new Map<string, DesignDetails>([
  ['lab1', { title: 'Game Day', thumb: 'https://x/lab1.jpg', breed: 'Labrador Retriever', animal: 'dog' }],
  ['lab2', { title: 'Beach Day', thumb: 'https://x/lab2.jpg', breed: 'Labrador Retriever', animal: 'dog' }],
  ['tabby', { title: 'Queen Cleo', thumb: null, breed: 'Tabby', animal: 'cat' }],
  ['nob', { title: 'Mystery', thumb: null, breed: null, animal: null }],
]);
const scan = (ref: number, img: string | null, order: string | null = null): ScanRow => ({ stock_ref: ref, image_id: img, order_id: order });
const scans = [
  scan(1001, 'lab1'), scan(1001, 'lab1', 'o1'), scan(1001, 'lab1'),
  scan(1002, 'lab2'), scan(1002, 'lab2', 'o2'),
  scan(1003, 'tabby'), scan(1003, 'tabby'), scan(1003, 'tabby'), scan(1003, 'tabby'),
  scan(1004, 'nob'),
  scan(1999, null),
];

t('per design: counts, details, most scanned first', () => {
  const rows = rollUpImages(scans, info);
  assert.deepEqual(rows.map(r => [r.stock_ref, r.scans, r.orders]), [[1003, 4, 0], [1001, 3, 1], [1002, 2, 1], [1004, 1, 0], [1999, 1, 0]]);
  const lab = rows.find(r => r.stock_ref === 1001)!;
  assert.equal(lab.title, 'Game Day'); assert.equal(lab.thumb, 'https://x/lab1.jpg'); assert.equal(lab.breed, 'Labrador Retriever'); assert.equal(lab.animal, 'dog');
  assert.equal(rows.find(r => r.stock_ref === 1999)!.title, null);
});
t('per breed: designs, scans and orders summed; no breed and missing designs grouped', () => {
  const b = rollUpBreeds(rollUpImages(scans, info));
  const lab = b.find(r => r.breed === 'Labrador Retriever')!;
  assert.deepEqual([lab.designs, lab.scans, lab.orders, lab.animal], [2, 5, 2, 'dog']);
  assert.deepEqual(b.map(r => r.breed), ['Labrador Retriever', 'Tabby', NO_BREED, MISSING_DESIGN].sort((x, y) => (b.find(r => r.breed === y)!.scans - b.find(r => r.breed === x)!.scans) || x.localeCompare(y)));
  assert.equal(b.reduce((n, r) => n + r.scans, 0), scans.length);
});
t('same breed name for a dog and a cat stays separate', () => {
  const i2 = new Map<string, DesignDetails>([['a', { title: 'A', thumb: null, breed: 'Mixed', animal: 'dog' }], ['b', { title: 'B', thumb: null, breed: 'Mixed', animal: 'cat' }]]);
  assert.equal(rollUpBreeds(rollUpImages([scan(1, 'a'), scan(2, 'b')], i2)).length, 2);
});
t('no scans', () => { assert.deepEqual(rollUpImages([], info), []); assert.deepEqual(rollUpBreeds([]), []); });
t('card scans: merge into existing breeds, card-only breeds appear, totals and visitors', () => {
  const b = rollUpBreeds(rollUpImages(scans, info));
  const card = [{ breed_id: 'B-LAB', scans: 3, visitors: 2 }, { breed_id: 'B-PUG', scans: 9, visitors: 4 }, { breed_id: null, scans: 1, visitors: 1 }];
  const names = new Map([['B-LAB', { name: 'Labrador Retriever', animal: 'dog' }], ['B-PUG', { name: 'Pug', animal: 'dog' }]]);
  const m = mergeCardScans(b, card, names);
  const lab = m.find(r => r.breed === 'Labrador Retriever')!;
  assert.deepEqual([lab.scans, lab.card_scans, lab.card_visitors], [5, 3, 2]);
  const pug = m.find(r => r.breed === 'Pug')!;
  assert.deepEqual([pug.designs, pug.scans, pug.card_scans, pug.card_visitors, pug.animal], [0, 0, 9, 4, 'dog']);
  assert.equal(m.find(r => r.breed === 'Tabby')!.card_scans, 0);
  assert.equal(m.find(r => r.breed === NO_BREED)!.card_scans, 1);
  assert.equal(m.reduce((n, r) => n + (r.card_scans ?? 0), 0), 13);
  assert.equal(m[0].breed, 'Pug');                       // 9 card scans beats 5 + 3
  assert.equal(b.find(r => r.breed === 'Pug'), undefined); // inputs not mutated
});
t('card scans: none leaves rows as before with zero card counts', () => {
  const b = rollUpBreeds(rollUpImages(scans, info));
  const m = mergeCardScans(b, [], new Map());
  assert.deepEqual(m.map(r => [r.breed, r.scans]), b.map(r => [r.breed, r.scans]));
  assert.ok(m.every(r => r.card_scans === 0 && r.card_visitors === 0));
});
console.log(`qr-report: ${passed} passed`);
