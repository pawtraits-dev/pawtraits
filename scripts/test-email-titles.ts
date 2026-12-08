/**
 * Design names in order emails: npm run test:email-titles
 * emailItems / heroImage with and without a title map, "made for" only for real pet names, breed-named designs,
 * and a failing or slow lookup falling back to the stored titles. No network, no database.
 */
import assert from 'assert';
import { emailItems, heroImage, petPossessive } from '../lib/messaging/order-email';
import { emailDisplayTitle, buildEmailTitles, loadEmailTitles } from '../lib/messaging/email-titles';

let n = 0;
const ok = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log(`  ✓ ${name}`); });

const id = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`;
const line = (itemId: string, over: any = {}) => ({ id: itemId, image_id: id(1), image_title: 'Custom Pawtrait of Biscuit · Sunday Best', image_url: 'https://res.cloudinary.com/x/a.jpg', quantity: 1, unit_price: 3500, product_data: { product_type: 'physical_print', size_name: 'Medium', width_cm: 30, height_cm: 45 }, ...over });
const catalogue = line('cat', { image_id: id(99), image_title: 'The Royal Highness' });

// A tiny Supabase stand-in: just the four tables the lookup reads
function fakeDb(tables: Record<string, any[]>) {
  return { from: (t: string) => { let f: (r: any) => boolean = () => true; const api: any = { select: () => api, in: (c: string, v: any[]) => { f = r => v.includes(r[c]); return api; }, then: (res: any, rej: any) => Promise.resolve({ data: (tables[t] ?? []).filter(f), error: null }).then(res, rej) }; return api; } };
}

(async () => {
  console.log('emailItems and heroImage');
  await ok('without a map the stored titles are used, as before', () => {
    assert.equal(emailItems([line('a')], false)[0].title, 'Custom Pawtrait of Biscuit · Sunday Best');
    assert.equal(emailItems([line('a')], false, new Map())[0].title, 'Custom Pawtrait of Biscuit · Sunday Best');
    assert.equal(emailItems([line('a')], false, null)[0].title, 'Custom Pawtrait of Biscuit · Sunday Best');
    assert.equal(heroImage([line('a')]).alt, 'Custom Pawtrait of Biscuit · Sunday Best');
    assert.equal(emailItems([line('a', { image_title: '' })], false)[0].title, 'Pawtrait');
  });
  await ok('with a map, customised lines take the design name; catalogue lines are unchanged', () => {
    const titles = new Map([['a', 'Game Day Glory · made for Biscuit']]);
    const items = emailItems([line('a'), catalogue], false, titles);
    assert.equal(items[0].title, 'Game Day Glory · made for Biscuit');
    assert.equal(items[1].title, 'The Royal Highness');
    assert.equal(items[0].description, 'Medium print · 30 × 45 cm');
    assert.equal(heroImage([line('a'), catalogue], titles).alt, 'Game Day Glory · made for Biscuit');
    assert.equal(heroImage([catalogue], titles).alt, 'The Royal Highness');
    assert.equal(heroImage([], titles).alt, 'Your Pawtrait');
  });
  await ok('the possessive still comes from the stored title', () => {
    assert.equal(petPossessive(heroImage([line('a')]).alt), 'Biscuit’s');
  });

  console.log('made for');
  await ok('only for real pet names', () => {
    assert.equal(emailDisplayTitle('Game Day Glory', 'Biscuit'), 'Game Day Glory · made for Biscuit');
    assert.equal(emailDisplayTitle('Game Day Glory', '  Biscuit   Jr '), 'Game Day Glory · made for Biscuit Jr');
    for (const bad of ['Uploaded Pet', 'uploaded pet', '', '   ', null, undefined, '12345', 'x'.repeat(80)]) assert.equal(emailDisplayTitle('Game Day Glory', bad as any), 'Game Day Glory', String(bad));
  });
  await ok('buildEmailTitles leaves out lines with no design name', () => {
    const m = buildEmailTitles([line('a'), line('b')], new Map([['a', 'Game Day Glory']]), new Map([['a', 'Biscuit'], ['b', 'Luna']]));
    assert.equal(m.get('a'), 'Game Day Glory · made for Biscuit');
    assert.equal(m.has('b'), false);
  });

  console.log('loadEmailTitles');
  await ok('through the real loader: a breed-named design gives the theme, else "Your Pawtrait"; catalogue lines are left out', async () => {
    const db = fakeDb({
      customer_custom_images: [
        { id: id(1), catalog_image_id: id(11), pet_name: 'Biscuit' },
        { id: id(2), catalog_image_id: id(12), pet_name: 'Uploaded Pet' },
        { id: id(3), catalog_image_id: id(13), pet_name: 'Luna' },
      ],
      image_catalog: [
        { id: id(11), description: '**Spaniel Sunday Roast** a dog', breed_id: id(21), theme_id: id(31) },
        { id: id(12), description: '**Game Day Glory** cheers', breed_id: id(21), theme_id: id(31) },
        { id: id(13), description: '**Cocker Capers** a dog', breed_id: id(21), theme_id: null },
      ],
      breeds: [{ id: id(21), name: 'Cocker Spaniel', alternative_names: ['Cocker'] }],
      themes: [{ id: id(31), name: 'Sunday Best' }],
    });
    const items = [line('a', { image_id: id(1) }), line('b', { image_id: id(2) }), line('c', { image_id: id(3) }), catalogue];
    const m = await loadEmailTitles(db, items);
    assert.equal(m.get('a'), 'Sunday Best · made for Biscuit');
    assert.equal(m.get('b'), 'Game Day Glory');
    assert.equal(m.get('c'), 'Your Pawtrait · made for Luna');
    assert.equal(m.has('cat'), false);
    assert.equal(emailItems(items, false, m)[3].title, 'The Royal Highness');
  });
  await ok('a failing loader gives an empty map (the fallback), and never throws', async () => {
    const boom = { designTitles: async () => { throw new Error('db down'); }, petNames: async () => new Map<string, string | null>() };
    assert.equal((await loadEmailTitles({}, [line('a')], { loaders: boom })).size, 0);
    assert.equal((await loadEmailTitles({ from: () => { throw new Error('no db'); } }, [line('a')])).size, 0);
    assert.equal(emailItems([line('a')], false, await loadEmailTitles({}, [line('a')], { loaders: boom }))[0].title, 'Custom Pawtrait of Biscuit · Sunday Best');
  });
  await ok('failing pet names still give the design names', async () => {
    const loaders = { designTitles: async () => new Map([['a', 'Game Day Glory']]), petNames: async () => { throw new Error('nope'); } };
    assert.equal((await loadEmailTitles({}, [line('a')], { loaders })).get('a'), 'Game Day Glory');
  });
  await ok('a slow loader is given up on after the timeout', async () => {
    const slow = { designTitles: () => new Promise<Map<string, string>>(r => setTimeout(() => r(new Map([['a', 'Late']])), 500)), petNames: async () => new Map<string, string | null>() };
    const t0 = Date.now();
    const m = await loadEmailTitles({}, [line('a')], { loaders: slow, timeoutMs: 40 });
    assert.equal(m.size, 0);
    assert.ok(Date.now() - t0 < 300, 'returned well before the slow loader');
  });
  await ok('no customised lines: no lookup at all', async () => {
    let called = 0;
    const loaders = { designTitles: async () => { called++; return new Map<string, string>(); }, petNames: async () => new Map<string, string | null>() };
    assert.equal((await loadEmailTitles({}, [{ ...catalogue, image_id: null }], { loaders })).size, 0);
    assert.equal(called, 0);
  });

  console.log(`email-titles: ${n} passed`);
})().catch(e => { console.error('✗ FAILED:', e); process.exit(1); });
