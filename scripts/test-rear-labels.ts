/**
 * Checks for rear labels (lib/fulfillment/rear-labels.ts) and the label sheet drawing (lib/stock/print-labels.ts).
 * No network, no database. Run: npx tsx scripts/test-rear-labels.ts
 * With --sample, also writes tmp-sample.pdf (a 6-label sheet with guides, from the mock-up) for a visual check.
 */
export {};
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { buildRearLabels, sizeCodeOf, sizeTextOf, petLineFor, referralCtaPrefix } = require('../lib/fulfillment/rear-labels');
const { describeOrderItem, designTitle, breedWords, namesBreed } = require('../lib/fulfillment/shared');
const { generatePrintLabels, layoutCta, CL2163 } = require('../lib/stock/print-labels');
const crypto = require('node:crypto');
const { SITE_URL } = require('../lib/referrals/text');

let passed = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); passed++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.deepEqual(a, b, msg); passed++; };

const item = (id: string, o: any = {}) => ({
  id, product_id: 'FOAM-PRINT-M', image_id: 'img-' + id, image_title: 'Game Day Glory', quantity: 1,
  product_data: { product_type: 'physical_print', width_cm: 20, height_cm: 30, medium: { name: 'Foamex' }, size_name: 'Medium' }, ...o,
});
const rates = { friendPct: 15, referrerPct: 5 };

// quantity, downloads, mixed
{
  const o = { id: 'o1', order_number: 'PW-1', order_items: [item('a', { quantity: 2 })] };
  const { labels } = buildRearLabels([o], null, rates);
  eq(labels.length, 4, 'quantity 2 gives four labels (two copies each)');
  eq(labels[0], labels[1], 'identical labels');
  const dl = { id: 'o2', order_number: 'PW-2', order_items: [item('d', { product_data: { product_type: 'digital_download' } })] };
  eq(buildRearLabels([dl], null, rates).labels.length, 0, 'download-only gives none');
  const stall = { id: 'o3', order_number: 'PW-3', order_items: [item('s', { product_data: { product_type: 'stall_print' } })] };
  eq(buildRearLabels([stall], null, rates).labels.length, 0, 'stall item gives none');
  const mixed = { id: 'o4', order_number: 'PW-4', order_items: [item('d2', { product_data: { product_type: 'digital_download' } }), item('p1'), item('p2', { quantity: 3 })] };
  eq(buildRearLabels([mixed], null, rates).labels.length, 8, 'mixed order counts only posted items');
  // rear labels carry no order reference (it is on the address label and the packing slip)
  ok(buildRearLabels([mixed], null, rates).labels.every((l: any) => l.ref === undefined), 'no reference on rear labels');
}

// split order: labels only for the lines we print ourselves
{
  const split = { id: 'o5', order_number: 'PW-5', gelato_order_id: 'G1', order_items: [item('f', { quantity: 2, fulfillment_provider: 'self_print' }), item('m', { fulfillment_provider: 'gelato' })] };
  const { labels } = buildRearLabels([split], null, rates);
  eq(labels.length, 4, 'split order: four labels (two copies each) for the foamex, none for the Gelato line');
}

// pet name: "Made for <name>" only for a real name
{
  eq(petLineFor('Biscuit'), 'Made for Biscuit', 'pet name');
  eq(petLineFor('biscuit'), 'Made for biscuit', 'kept as typed');
  eq(petLineFor('  Sir   Wigglesworth '), 'Made for Sir Wigglesworth', 'trimmed, spaces collapsed');
  eq(petLineFor('Uploaded Pet'), null, 'placeholder: no line');
  eq(petLineFor('uploaded pet'), null, 'placeholder in lower case');
  eq(petLineFor(' PET '), null, 'placeholder "pet"');
  eq(petLineFor('Dog'), null, 'placeholder "dog"');
  eq(petLineFor(null), null, 'null');
  eq(petLineFor('   '), null, 'blank');
  eq(petLineFor('12345'), null, 'only digits');
  eq(petLineFor('Bartholomew Maximilian Fitzgerald the Third'), null, 'a 30-plus character name gives no line');
  eq(petLineFor('x'.repeat(25)), null, '25 characters: no line');
  eq(petLineFor('x'.repeat(24)), 'Made for ' + 'x'.repeat(24), '24 characters: kept');
  const o = { id: 'o', order_number: 'PW-9', order_items: [item('a')] };
  const line = (name: any) => buildRearLabels([o], null, rates, { petNames: new Map([['a', name]]) }).labels[0].petLine;
  eq(line('Uploaded Pet'), undefined, 'a label with the placeholder has no pet line');
  eq(line('Biscuit'), 'Made for Biscuit', 'a label with a real name has the line');
  eq(buildRearLabels([o], null, rates).labels[0].petLine, undefined, 'no pet map: no line');
  ok(buildRearLabels([o], null, rates).labels.every((l: any) => l.kicker === undefined && l.brand === true), 'rear labels use the brand mark, no kicker');
}

// the design's name
{
  const o = { id: 'o', order_number: 'PW-9', order_items: [item('a'), item('b')] };
  const t = buildRearLabels([o], null, rates, { titles: new Map([['a', 'Midnight Sonata']]) }).labels;
  eq([t[0].title, t[2].title], ['Midnight Sonata', 'Game Day Glory'], 'a custom line takes its design name; a catalogue line keeps its own title');
  eq(designTitle({ description: '**Spaniel Game Day** a spaniel in a scarf', breedName: 'Cocker Spaniel', themeName: 'Sporty' }), 'Sporty', 'title names the breed: the theme name');
  eq(designTitle({ description: '**Spaniel Sunday**', breedName: 'Cocker Spaniel', themeName: null }), 'Your Pawtrait', 'no theme: Your Pawtrait');
  eq(designTitle({ description: '**Lord of the Manor**', breedName: 'Cocker Spaniel', themeName: 'Regal' }), 'Lord of the Manor', 'title without the breed is used as is');
  eq(designTitle({ description: '**Cocker Capers**', breedName: 'Cocker Spaniel', themeName: 'Regal' }), 'Regal', 'any breed word counts');
  eq(designTitle({ description: '**The Gundog Gala**', breedName: 'Labrador Retriever', alternativeNames: ['Gundog', 'Lab'], themeName: 'Garden Party' }), 'Garden Party', 'an alternative name counts');
  eq(designTitle({ description: '**Spaniels in Space**', breedName: 'Cocker Spaniel', themeName: 'Cosmic' }), 'Cosmic', 'plural counts');
  eq(designTitle({ description: '', breedName: 'Pug', themeName: 'Cosmic' }), 'Cosmic', 'no description: theme');
  eq(designTitle({ description: null, breedName: null }), 'Your Pawtrait', 'nothing known');
  eq(designTitle({ description: 'Just a plain first line. More text.', breedName: 'Pug' }), 'Just a plain first line.', 'no ** markers: first sentence');
  eq(breedWords('Cocker Spaniel', ['Spaniel (Cocker)']), ['cocker', 'spaniel', 'spaniel (cocker)'], 'breed words');
  ok(!namesBreed('Pugnacious Pirate', []), 'no words: no match');
}

// size code and text
{
  eq(sizeCodeOf('FOAM-PRINT-M'), 'M', 'M');
  eq(sizeCodeOf('ART-PAPER-XL'), 'XL', 'XL');
  eq(sizeCodeOf('FOAM-PRINT-S'), 'S', 'S');
  eq(sizeCodeOf('MUG-11OZ'), '', 'unknown');
  eq(sizeCodeOf(null), '', 'null product id');
  // Real order lines: product_id is the product's uuid, product_data is the products row
  eq(sizeCodeOf({ product_id: '6f1c2a3b-0000-4000-8000-000000000000', product_data: { size_code: 'm', sku: 'FOAM-PRINT-M' } }), 'M', 'size_code from product_data');
  eq(sizeCodeOf({ product_id: '6f1c2a3b-0000-4000-8000-000000000000', product_data: JSON.stringify({ sku: 'ART-PAPER-XL' }) }), 'XL', 'sku from JSON-string product_data');
  eq(sizeCodeOf({ product_id: '6f1c2a3b-0000-4000-8000-000000000000', product_data: { sku: 'MUG-11OZ' } }), '', 'uuid product, no size');
  eq(sizeTextOf(item('a')), '20×30 cm', 'object product_data');
  eq(sizeTextOf(item('a', { product_data: JSON.stringify({ width_cm: 30, height_cm: 40 }) })), '30×40 cm', 'JSON string product_data');
  const bare = item('a', { product_data: { product_type: 'physical_print', medium: { name: 'Foamex' }, size_name: 'Medium' } });
  eq(sizeTextOf(bare), describeOrderItem(bare), 'missing dims fall back');
  eq(sizeTextOf(item('a', { product_data: '{not json' })), 'Print', 'bad JSON falls back');
}

// referral
{
  const o = { id: 'o', order_number: 'PW-9', order_items: [item('a')] };
  const withRef = buildRearLabels([o], new Map([['o', { code: 'BISCUIT1', shareUrl: 'https://pawtraits.pics/c/BISCUIT1' }]]), rates).labels[0];
  eq(withRef.qrUrl, 'https://pawtraits.pics/c/BISCUIT1', 'QR is the share link');
  ok(withRef.cta.includes('BISCUIT1') && withRef.cta.includes('Give 15%, get 5%'), 'CTA has the code and custom rates');
  eq(withRef.ctaCode, 'BISCUIT1', 'the code is passed whole for bold printing');
  eq(withRef.cta, `${referralCtaPrefix(rates)} BISCUIT1`, 'the CTA is the prefix and the code');
  eq(buildRearLabels([o], new Map(), rates).labels[0].ctaCode, undefined, 'no referral: no code');
  const none = buildRearLabels([o], new Map(), rates).labels[0];
  eq(none.qrUrl, SITE_URL, 'fallback QR');
  eq(none.cta, 'Scan to put your own pet in a Pawtrait', 'fallback CTA');
}

// breed
{
  const o = { id: 'o', order_number: 'PW-9', order_items: [item('a'), item('b')] };
  const r = buildRearLabels([o], null, rates, { breeds: new Map([['a', 'Cocker Spaniel']]) }).labels;
  eq(r[0].breed, null, 'rear labels no longer show the breed: the bold line is the print\'s name');
  eq(r[1].breed, null, 'breed stays empty (the label then shows the title)');
  eq(r[1].title, 'Game Day Glory', 'title is the main line');
  eq(r[0].brand, true, 'rear labels carry the brand mark');
  eq(buildRearLabels([o], null, rates).labels[0].breed, null, 'no breed map');
  eq(r[0].ctaMaxLines, 2, 'rear labels may wrap to two lines');
}

// sheet
{
  eq([CL2163.labelWidthMm, CL2163.labelHeightMm, CL2163.marginTopMm, CL2163.marginLeftMm, CL2163.gapXMm, CL2163.gapYMm, CL2163.cornerRadiusMm, CL2163.columns, CL2163.rows],
    [63.5, 38.1, 15.15, 7.75, 2, 0, 1.5, 3, 7], 'CL2163 measurements');
}

// thumbnails
{
  const o = { id: 'o', order_number: 'PW-9', order_items: [item('a'), item('b')] };
  const r = buildRearLabels([o], null, rates, { publicIds: new Map([['a', 'pub/1'], ['b', 'pub/1']]) });
  eq(Array.from(r.thumbKeys.entries()), [['pub/1', 'pub/1']], 'distinct thumbnail keys');
  eq(r.labels[0].thumbnailKey, 'pub/1', 'thumbnail key set');
}

// call to action: the code always prints in full
{
  // a fake measure: 1 pt per character (bold 1.1), so widths are easy to reason about
  const measure = (t: string, size: number, bold: boolean) => t.length * size * 0.5 * (bold ? 1.1 : 1);
  const text = (l: any) => l.lines.map((ln: any) => ln.map((x: any) => x.text).join('')).join('\n');
  const prefix = referralCtaPrefix({ friendPct: 10, referrerPct: 10 });
  for (const code of ['SIRW3K9ZP2QA', 'STEVK8M2PQ7X', 'A', 'AVERYLONGREFERRALCODE0123456789']) {
    for (const width of [400, 300, 200, 120]) {
      const l = layoutCta(prefix, code, width, measure);
      ok(l.lines.some((ln: any) => ln.some((x: any) => x.bold && x.text === code)), `code ${code} printed whole in bold at width ${width}`);
      ok(l.lines.every((ln: any) => ln.reduce((n: number, x: any) => n + measure(x.text, l.size, x.bold), 0) <= width + 0.01), `every line fits at width ${width}`);
      ok(text(l).replace(/\n/g, ' ').includes(prefix.split(' ')[0]), 'the words are kept');
    }
  }
  const wide = layoutCta(prefix, 'ABC123', 5000, measure);
  eq(wide.lines.length, 1, 'plenty of room: one line');
  eq(wide.size, 7.6, 'plenty of room: the largest size');
  const two = layoutCta(prefix, 'ABC123', 160, measure);
  ok(two.lines.length <= 2 && two.size >= 6.5, 'two lines before shrinking below 6.5 pt');
  const none = layoutCta('Scan to put your own pet in a Pawtrait', undefined, 160, measure);
  ok(none.lines.every((ln: any) => ln.every((x: any) => !x.bold)), 'no code: nothing bold');
}

// PDF smoke tests
(async () => {
  const rear = [
    { title: 'Game Day Glory', brand: true, petLine: 'Made for Biscuit', sizeCode: 'M', sizeText: '20×30 cm', qrUrl: 'https://pawtraits.pics/c/BISCUIT1', cta: 'Give 10%, get 10%. Scan to share, or give a friend code BISCUIT1', ctaCode: 'BISCUIT1', ctaMaxLines: 2 },
    { title: 'Sir Barksalot of the Royal Garden Party', brand: true, sizeCode: '', sizeText: 'Foamex · Medium', qrUrl: 'https://pawtraits.pics', cta: 'Scan to put your own pet in a Pawtrait', ctaMaxLines: 2 },
  ];
  const a = await generatePrintLabels(rear);
  ok(a.length > 1000 && Buffer.from(a.slice(0, 5)).toString() === '%PDF-', 'rear labels PDF');
  const stall = await generatePrintLabels([{ title: 'Game Day Glory', sizeCode: 'M', sizeText: '20×30 cm', qrUrl: 'https://pawtraits.pics/S/1M' }]);
  ok(stall.length > 1000, 'stall-style label PDF');
  const noBreed = await generatePrintLabels([{ title: 'Game Day Glory', breed: '', sizeCode: '', sizeText: '20×30 cm', qrUrl: 'https://pawtraits.pics/S/1M' }]);
  ok(noBreed.length > 1000, 'no breed and no size code still draws');
  const withBreed = await generatePrintLabels([{ title: 'T', breed: 'Cavalier King Charles Spaniel', kicker: 'MADE FOR SIR WIGGLESWORTH', sizeCode: 'XL', sizeText: '40×60 cm', qrUrl: 'https://pawtraits.pics/S/1', cta: 'Scan to purchase, or Pawsonalise with your own pet' }], { showGuides: true });
  ok(withBreed.length > 1000, 'long breed, long kicker, XL, guides');
  const empty = await generatePrintLabels([]);
  ok(empty.length > 500, 'empty sheet');

  // Stall labels are unchanged by the brand mark work: the same bytes as before it (dates frozen)
  {
    const RealDate = Date;
    const FIXED = new RealDate('2026-01-01T00:00:00Z').getTime();
    (global as any).Date = class extends RealDate { constructor(...args: any[]) { if (args.length) super(...(args as [any])); else super(FIXED); } static now() { return FIXED; } } as any;
    try {
      const bytes = await generatePrintLabels([
        { title: 'x', breed: 'Labrador Retriever', kicker: 'PAWTRAITS', sizeCode: 'M', sizeText: '20×30 cm', qrUrl: 'https://pawtraits.pics/S/1123M/CAMDEN' },
        { title: 'x', breed: 'Cavalier King Charles Spaniel', sizeCode: 'XL', sizeText: '40×60 cm', qrUrl: 'https://pawtraits.pics/S/1187' },
        { title: 'Game Day Glory', breed: '', sizeCode: '', sizeText: '20×30 cm', qrUrl: 'https://pawtraits.pics/S/1M' },
      ], { showGuides: true });
      eq(crypto.createHash('sha256').update(bytes).digest('hex'), 'ef04c6e92516b966a34466bc77d03aa8fe1faa0e10c50fb0886bff3a9b1ab6c6', 'stall labels: byte-identical to before the brand mark');
    } finally { (global as any).Date = RealDate; }
  }

  if (process.argv.includes('--sample')) {
    const sharp = require('sharp');
    const jpg = async (r: number, g: number, b: number) => new Uint8Array(await sharp({ create: { width: 300, height: 400, channels: 3, background: { r, g, b } } }).jpeg().toBuffer());
    const thumbnails = new Map<string, Uint8Array>([['t0', await jpg(230, 120, 60)], ['t1', await jpg(60, 140, 200)], ['t2', await jpg(90, 180, 110)]]);
    const mk = (title: string, petName: string | null, code: string | null, sizeCode: string, dims: string, thumb: string | null) => {
      const o: any = { id: 'o' + title, order_number: 'PW-1796234543574-8HFnPw', order_items: [item('x', { image_title: title, product_data: { product_type: 'physical_print', width_cm: parseInt(dims.split('×')[0]), height_cm: parseInt(dims.split('×')[1]), size_code: sizeCode } })] };
      const refs = code ? new Map([[o.id, { code, shareUrl: 'https://pawtraits.pics/c/' + code }]]) : null;
      return buildRearLabels([o], refs, { friendPct: 10, referrerPct: 10 }, { petNames: new Map([['x', petName]]), publicIds: new Map([['x', thumb]]) }).labels[0];
    };
    const stallLabel = { title: 'x', breed: 'Labrador Retriever', kicker: 'PAWTRAITS', sizeCode: 'M', sizeText: '20×30 cm', qrUrl: 'https://pawtraits.pics/S/1123M/CAMDEN', thumbnailKey: 't0' };
    const sample = [
      mk('Game Day Glory', 'Uploaded Pet', 'STEVK8M2PQ7X', 'M', '20×30 cm', 't0'),
      mk('Midnight Sonata', 'Biscuit', 'STEVEQUILTERK8M2PQ7XZ', 'M', '20×30 cm', 't1'),
      mk(designTitle({ description: '**Spaniel Sunday Roast**', breedName: 'Cocker Spaniel', themeName: 'Sunday Best' }), 'Biscuit', 'SIRW3K9ZP2QA', 'L', '30×40 cm', 't2'),
      mk('Sir Barksalot of the Royal Garden Party', 'Sir Wigglesworth', null, 'XL', '40×60 cm', 't0'),
      mk('Game Day Glory', 'Mochi', 'MOCH1X', 'S', '15×20 cm', null),
      mk('Moonlight Serenade', 'Bartholomew Maximilian Fitzgerald the Third', 'A1B2C3D4E5F6G7H8J9K0', 'M', '20×30 cm', 't1'),
      stallLabel,
    ];
    fs.writeFileSync('/tmp/labels-brand-sample.pdf', await generatePrintLabels(sample, { showGuides: true, thumbnails }));
  }
  console.log(`rear-labels: ${passed} passed`);
})().catch(e => { console.error(e); process.exit(1); });
