// Run: npx tsx scripts/test-compound-pictures.ts   (no network, no database)
import { cleanSearch, isPickable, readAdded, readAnimal, readPage, readShow, thumbBase, thumbFor, toCard } from '../lib/compound/pictures';

let pass = 0, fail = 0;
const eq = (name: string, a: unknown, b: unknown) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log('FAIL', name, JSON.stringify(a), '!==', JSON.stringify(b)); } };

// cleanSearch
eq('collapses spaces', cleanSearch('Cocker  Spaniel'), 'Cocker Spaniel');
eq('removes filter characters', cleanSearch('a,b.(c)%_*'), 'abc');
eq('keeps apostrophe and hyphen', cleanSearch("Saint-Bernard's"), "Saint-Bernard's");
eq('keeps accented letters', cleanSearch('Ünal'), 'Ünal');
eq('cuts to 60', cleanSearch('x'.repeat(100)).length, 60);
eq('undefined', cleanSearch(undefined), '');
eq('number', cleanSearch(5), '');
eq('null', cleanSearch(null), '');
eq('trims', cleanSearch('  pug  '), 'pug');

// readShow / readAdded / readAnimal / readPage
eq('show default', readShow(undefined), 'all');
eq('show unknown', readShow('x'), 'all');
eq('show hidden', readShow('hidden'), 'hidden');
eq('show shown', readShow('shown'), 'shown');
eq('show all', readShow('all'), 'all');
eq('added default', readAdded(null), 'any');
eq('added unknown', readAdded('90'), 'any');
eq('added 7', readAdded('7'), '7');
eq('added 30', readAdded('30'), '30');
eq('animal default', readAnimal('bird'), '');
eq('animal dog', readAnimal('dog'), 'dog');
eq('animal cat', readAnimal('cat'), 'cat');
eq('page default', readPage(undefined), 0);
eq('page junk', readPage('abc'), 0);
eq('page -1', readPage('-1'), 0);
eq('page 9999', readPage('9999'), 200);
eq('page 2.5', readPage('2.5'), 2);
eq('page 3', readPage('3'), 3);

// thumbFor / thumbBase
eq('thumbFor exact', thumbFor('a/b', 'demo'), 'https://res.cloudinary.com/demo/image/upload/c_limit,w_320,h_320/f_jpg,q_80/a/b');
eq('thumbFor empty id', thumbFor('', 'demo'), '');
eq('thumbFor empty cloud', thumbFor('a', ''), '');
eq('thumbBase + id', thumbBase('demo') + 'a/b', thumbFor('a/b', 'demo'));
eq('thumbBase empty', thumbBase(''), '');

// toCard
const row = { id: 'i1', description: 'Rex the Pug\nmore words', is_public: false, created_at: '2026-12-01T00:00:00Z', cloudinary_public_id: 'p/1', breeds: { name: 'Pug' }, subject_count: 2 };
eq('card', toCard(row, 'demo'), { id: 'i1', title: 'Rex the Pug', breed: 'Pug', isPublic: false, createdAt: '2026-12-01T00:00:00Z', thumbUrl: thumbFor('p/1', 'demo'), pets: 2 });
eq('card untitled', toCard({ ...row, description: '' }, 'demo').title, 'Untitled');
eq('card null description', toCard({ ...row, description: null }, 'demo').title, 'Untitled');
eq('card no breed', toCard({ ...row, breeds: null }, 'demo').breed, null);
eq('card undefined breed', toCard({ ...row, breeds: undefined }, 'demo').breed, null);
eq('card is_public null', toCard({ ...row, is_public: null }, 'demo').isPublic, false);
eq('card is_public true', toCard({ ...row, is_public: true }, 'demo').isPublic, true);
eq('card pets default', toCard({ ...row, subject_count: undefined }, 'demo').pets, 1);
eq('card no public id', toCard({ ...row, cloudinary_public_id: null }, 'demo').thumbUrl, '');

// isPickable
eq('compound tag', isPickable({ tags: ['x', 'compound-design'] }), false);
eq('null tags', isPickable({ tags: null }), true);
eq('other tags', isPickable({ tags: ['cute'] }), true);
eq('no tags', isPickable({}), true);

console.log(`compound pictures: ${pass} passed`);
if (fail) { console.log(`${fail} failed`); process.exit(1); }
