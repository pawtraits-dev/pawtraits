// Run: npx tsx scripts/test-customer-pets.ts
import assert from 'node:assert/strict';
import {
  buildEmailRows, buildOfferRows, buildPreviewRows, buildQuizViews, emailIsOneOf, inferPets, likePattern, lowerEmail, newestQueueRows, petNameKey, resolveIdentity, sourceLabels,
  type CustomisationRow, type PetInput, type QuizRow, type SavedPetRow,
} from '../lib/admin/customer-pets';

let passed = 0, failed = 0;
const t = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e: any) { failed++; console.log('FAIL', name, '\n    ', e.message); } };

const breeds = { lab: { name: 'Labrador', animal: 'dog' }, pug: { name: 'Pug', animal: 'dog' }, tabby: { name: 'Tabby', animal: 'cat' } };
const saved = (o: Partial<SavedPetRow> & { id: string }): SavedPetRow => ({ name: 'Rex', animal_type: 'dog', breed_id: null, coat_id: null, primary_photo_url: null, photo_urls: null, created_at: '2026-01-01', ...o });
const cust = (o: Partial<CustomisationRow> & { id: string }): CustomisationRow => ({ pet_id: null, pet_name: 'Rex', pet_breed_id: null, pet_coat_id: null, pet_image_url: null, generated_image_url: null, created_at: '2026-02-01', status: 'complete', rating: null, share_count: 0, ...o });
const quiz = (o: Partial<QuizRow> & { id: string }): QuizRow => ({ share_code: `code${o.id}xxxx`, quiz_type: 'pawsonality', pet_id: null, pet_name: 'Rex', breed_id: null, animal_type: 'dog', result_type: 'ESFB', completed_at: '2026-03-01', typeName: 'The Sunbeam', imageUrl: null, ...o });
const input = (o: Partial<PetInput>): PetInput => ({ saved: [], customisations: [], quizResults: [], bought: [], breeds, coats: { c1: 'Golden' }, ...o });

// --- email matching
t('lowerEmail trims and lowers', () => { assert.equal(lowerEmail('  Steve@Example.COM '), 'steve@example.com'); assert.equal(lowerEmail('  '), null); assert.equal(lowerEmail(null), null); });
t('likePattern escapes % _ and backslash', () => { assert.equal(likePattern('a_b%c\\d@x.com'), 'a\\_b\\%c\\\\d@x.com'); assert.equal(likePattern(' x@y.com '), 'x@y.com'); });
t('emailIsOneOf ignores case and rejects look-alikes', () => {
  assert.equal(emailIsOneOf('Jo@X.com', ['jo@x.com']), true);
  assert.equal(emailIsOneOf('jo@x.com.au', ['jo@x.com']), false);
  assert.equal(emailIsOneOf(null, ['jo@x.com']), false);
});
t('resolveIdentity merges profile and customers', () => {
  const w = resolveIdentity({ id: 'p1', user_id: 'u1', email: 'A@x.com', customer_id: 'c1' }, [{ id: 'c1', user_id: 'u1', email: 'a@x.com' }, { id: 'c2', user_id: null, email: 'b@x.com' }]);
  assert.deepEqual(w.userIds, ['u1']); assert.deepEqual(w.customerIds, ['c1', 'c2']); assert.deepEqual(w.emails, ['a@x.com', 'b@x.com']); assert.equal(w.profileId, 'p1');
});
t('resolveIdentity with nothing linked', () => {
  const w = resolveIdentity({ id: 'p1', user_id: null, email: null, customer_id: null }, []);
  assert.deepEqual(w.userIds, []); assert.deepEqual(w.customerIds, []); assert.deepEqual(w.emails, []);
});

// --- names
t('petNameKey', () => {
  assert.equal(petNameKey('  REX '), 'rex'); assert.equal(petNameKey('Biscuit the Brave'), 'biscuit');
  assert.equal(petNameKey('Uploaded Pet'), null); assert.equal(petNameKey('uploaded  pet'), null); assert.equal(petNameKey(''), null); assert.equal(petNameKey(null), null);
});

// --- inferPets
t('same pet_id is one pet even with different names', () => {
  const p = inferPets(input({ saved: [saved({ id: 'p1', name: 'Rex' })], customisations: [cust({ id: 'c1', pet_id: 'p1', pet_name: 'Rexy' })], quizResults: [quiz({ id: 'q1', pet_id: 'p1', pet_name: 'Rex Junior' })] }));
  assert.equal(p.length, 1); assert.equal(p[0].saved, true); assert.equal(p[0].counts.customisations, 1); assert.equal(p[0].counts.quizResults, 1);
});
t('pet_id without a saved row still groups', () => {
  const p = inferPets(input({ customisations: [cust({ id: 'c1', pet_id: 'gone', pet_name: 'Ziggy' }), cust({ id: 'c2', pet_id: 'gone', pet_name: 'Zig' })] }));
  assert.equal(p.length, 1); assert.equal(p[0].saved, false); assert.equal(p[0].name, 'Ziggy');
});
t('same name, different capitalisation, is one pet', () => {
  const p = inferPets(input({ customisations: [cust({ id: 'c1', pet_name: 'rex' }), cust({ id: 'c2', pet_name: 'REX ' })], quizResults: [quiz({ id: 'q1', pet_name: 'Rex' })] }));
  assert.equal(p.length, 1); assert.equal(p[0].counts.customisations, 2); assert.equal(p[0].counts.quizResults, 1); assert.equal(p[0].saved, false);
});
t('placeholders are skipped', () => {
  const p = inferPets(input({ customisations: [cust({ id: 'c1', pet_name: 'Uploaded Pet' }), cust({ id: 'c2', pet_name: null }), cust({ id: 'c3', pet_name: 'Rex' })] }));
  assert.equal(p.length, 1); assert.equal(p[0].name, 'Rex'); assert.equal(p[0].counts.customisations, 1);
});
t('a placeholder name with a pet_id is kept under the pet', () => {
  const p = inferPets(input({ saved: [saved({ id: 'p1', name: 'Rex' })], customisations: [cust({ id: 'c1', pet_id: 'p1', pet_name: 'Uploaded Pet' })] }));
  assert.equal(p.length, 1); assert.equal(p[0].counts.customisations, 1);
});
t('same name, different known breeds, is two pets', () => {
  const p = inferPets(input({ customisations: [cust({ id: 'c1', pet_breed_id: 'lab' }), cust({ id: 'c2', pet_breed_id: 'pug' })] }));
  assert.equal(p.length, 2); assert.deepEqual(p.map(x => x.breed?.name).sort(), ['Labrador', 'Pug']);
});
t('an unknown breed merges, whatever the order', () => {
  const rows = [cust({ id: 'c0', pet_breed_id: null, created_at: '2026-01-01' }), cust({ id: 'c1', pet_breed_id: 'lab' }), cust({ id: 'c2', pet_breed_id: null })];
  for (const list of [rows, [...rows].reverse()]) {
    const p = inferPets(input({ customisations: list }));
    assert.equal(p.length, 1); assert.equal(p[0].breed?.name, 'Labrador'); assert.equal(p[0].counts.customisations, 3);
  }
});
t('an unknown breed with a quiz result of a known breed merges', () => {
  const p = inferPets(input({ customisations: [cust({ id: 'c1' })], quizResults: [quiz({ id: 'q1', breed_id: 'pug' })] }));
  assert.equal(p.length, 1); assert.equal(p[0].breed?.name, 'Pug');
});
t('a cat and a dog with the same name are two pets', () => {
  const p = inferPets(input({ quizResults: [quiz({ id: 'q1', animal_type: 'dog' }), quiz({ id: 'q2', animal_type: 'cat' })] }));
  assert.equal(p.length, 2); assert.deepEqual(p.map(x => x.animal).sort(), ['cat', 'dog']);
});
t('a cat breed on a customisation splits it from a dog of the same name', () => {
  const p = inferPets(input({ customisations: [cust({ id: 'c1', pet_breed_id: 'tabby' })], quizResults: [quiz({ id: 'q1', animal_type: 'dog' })] }));
  assert.equal(p.length, 2);
});
t('a saved pet takes inferred rows of the same name and compatible breed', () => {
  const p = inferPets(input({ saved: [saved({ id: 'p1', name: 'Rex', breed_id: 'lab' })], customisations: [cust({ id: 'c1', pet_breed_id: 'lab' }), cust({ id: 'c2', pet_breed_id: 'pug' })] }));
  assert.equal(p.length, 2); const s = p.find(x => x.saved)!; assert.equal(s.counts.customisations, 1); assert.equal(s.breed?.name, 'Labrador');
});
t('photos: own first, then Pawtraits, capped at 4, no repeats', () => {
  const p = inferPets(input({
    saved: [saved({ id: 'p1', primary_photo_url: 'own-saved', photo_urls: ['own-saved', 'own-2'] })],
    customisations: [
      cust({ id: 'c1', pet_id: 'p1', pet_image_url: 'own-2', generated_image_url: 'gen-1', created_at: '2026-02-01' }),
      cust({ id: 'c2', pet_id: 'p1', pet_image_url: 'own-3', generated_image_url: 'gen-2', created_at: '2026-03-01' }),
      cust({ id: 'c3', pet_id: 'p1', pet_image_url: 'own-4', generated_image_url: 'gen-3', created_at: '2026-04-01' }),
    ],
    quizResults: [quiz({ id: 'q1', pet_id: 'p1', imageUrl: 'quiz-1' })],
  }));
  assert.deepEqual(p[0].photos.map(x => x.url), ['own-saved', 'own-2', 'own-4', 'own-3']);
  assert.ok(p[0].photos.every(x => x.kind === 'own'));
});
t('photos: Pawtraits follow the own photos and failed pictures are left out', () => {
  const p = inferPets(input({
    customisations: [cust({ id: 'c1', pet_image_url: 'own-1', generated_image_url: 'gen-old', created_at: '2026-02-01' }), cust({ id: 'c2', pet_image_url: 'own-1', generated_image_url: 'gen-new', created_at: '2026-03-01' }), cust({ id: 'c3', status: 'failed', generated_image_url: 'gen-bad', created_at: '2026-04-01' })],
    quizResults: [quiz({ id: 'q1', imageUrl: 'quiz-1' })],
  }));
  assert.deepEqual(p[0].photos, [{ url: 'own-1', kind: 'own' }, { url: 'gen-new', kind: 'pawtrait' }, { url: 'gen-old', kind: 'pawtrait' }, { url: 'quiz-1', kind: 'pawtrait' }]);
});
t('source counts and labels', () => {
  const p = inferPets(input({
    saved: [saved({ id: 'p1' })],
    customisations: [cust({ id: 'c1', pet_id: 'p1' }), cust({ id: 'c2', pet_id: 'p1' }), cust({ id: 'c3', pet_id: 'p1' })],
    quizResults: [quiz({ id: 'q1', pet_id: 'p1' })], bought: ['c2', 'c3', 'other'],
  }));
  assert.deepEqual(p[0].counts, { saved: 1, customisations: 3, quizResults: 1, bought: 2 });
  assert.deepEqual(p[0].sources, ['Saved pet', '3 customisations', '1 quiz result', '2 bought']);
  assert.deepEqual(sourceLabels({ saved: 0, customisations: 1, quizResults: 0, bought: 0 }), ['1 customisation']);
});
t('the latest Pawsonality type is attached with its link', () => {
  const p = inferPets(input({ quizResults: [quiz({ id: 'q1', result_type: 'ISTC', typeName: 'Old', completed_at: '2026-01-01' }), quiz({ id: 'q2', result_type: 'ENFB', typeName: 'The Star', completed_at: '2026-05-01', share_code: 'abcd1234' })] }));
  assert.deepEqual(p[0].pawsonality, { code: 'ENFB', name: 'The Star', shareCode: 'abcd1234', link: '/quiz/pawsonality/r/abcd1234' });
});
t('a non-Pawsonality quiz gives no type', () => {
  const p = inferPets(input({ quizResults: [quiz({ id: 'q1', quiz_type: 'zodiac', result_type: 'leo' })] }));
  assert.equal(p[0].pawsonality, null);
});
t('first and last seen, saved flag, and order (saved first)', () => {
  const p = inferPets(input({ saved: [saved({ id: 'p1', name: 'Max', created_at: '2026-01-10' })], customisations: [cust({ id: 'c1', pet_id: 'p1', pet_name: 'Max', created_at: '2026-06-01' }), cust({ id: 'c2', pet_name: 'Zoe', created_at: '2026-09-01' })] }));
  assert.deepEqual(p.map(x => x.name), ['Max', 'Zoe']); assert.equal(p[0].firstSeen, '2026-01-10'); assert.equal(p[0].lastSeen, '2026-06-01'); assert.equal(p[1].saved, false);
});
t('breed name, animal from breed, and coat name', () => {
  const p = inferPets(input({ customisations: [cust({ id: 'c1', pet_breed_id: 'tabby', pet_coat_id: 'c1' })] }));
  assert.equal(p[0].animal, 'cat'); assert.equal(p[0].breed?.name, 'Tabby'); assert.equal(p[0].coat, 'Golden');
});
t('nothing in, nothing out', () => { assert.deepEqual(inferPets(input({})), []); });

// --- quiz views
t('quiz views: newest first, shared and converted, link only for Pawsonality', () => {
  const v = buildQuizViews([
    { id: 'a', quiz_type: 'pawsonality', share_code: 'aaaa1111', pet_name: 'Rex', animal_type: 'dog', breed_id: 'lab', result_type: 'ESFB', completed_at: '2026-01-01', shared_at: null, share_platform: null, converted_to_purchase: false, typeName: 'The Sunbeam' },
    { id: 'b', quiz_type: 'pawsonality', share_code: 'bbbb2222', pet_name: ' ', animal_type: 'cat', breed_id: null, result_type: 'ENTC', completed_at: '2026-02-01', shared_at: '2026-02-02', share_platform: 'whatsapp', converted_to_purchase: true },
    { id: 'c', quiz_type: 'zodiac', share_code: 'cccc3333', pet_name: 'Zed', animal_type: 'dog', breed_id: null, result_type: 'leo', completed_at: '2025-12-01', shared_at: null, share_platform: null, converted_to_purchase: null },
  ], breeds);
  assert.deepEqual(v.map(x => x.id), ['b', 'a', 'c']);
  assert.equal(v[0].petName, 'Unnamed pet'); assert.equal(v[0].shared, true); assert.equal(v[0].platform, 'whatsapp'); assert.equal(v[0].converted, true); assert.equal(v[0].link, '/quiz/pawsonality/r/bbbb2222');
  assert.equal(v[1].breed, 'Labrador'); assert.equal(v[1].typeName, 'The Sunbeam'); assert.equal(v[2].link, null); assert.equal(v[2].converted, false);
});

// --- sent messages
const q = (id: string, o: any = {}) => ({ id, template_key: 'order-confirmation', subject: 'Your order', status: 'sent', scheduled_for: '2026-05-01', sent_at: '2026-05-01', failed_at: null, error_message: null, created_at: '2026-05-01', ...o });
t('email rows: template name, fallback to key, no body', () => {
  const rows = buildEmailRows([q('1'), q('2', { template_key: 'mystery' })], [{ template_key: 'order-confirmation', name: 'Order confirmation', category: 'transactional' }], []);
  assert.equal(rows.find(r => r.id === '1')!.templateName, 'Order confirmation'); assert.equal(rows.find(r => r.id === '1')!.category, 'transactional');
  assert.equal(rows.find(r => r.id === '2')!.templateName, 'mystery');
  assert.ok(rows.every(r => !('body' in r)));
});
t('email rows: opened and clicked from events, earliest time', () => {
  const rows = buildEmailRows([q('1'), q('2'), q('3')], [], [
    { message_queue_id: '1', event_type: 'opened', event_timestamp: '2026-05-02T10:00:00Z' },
    { message_queue_id: '1', event_type: 'opened', event_timestamp: '2026-05-01T10:00:00Z' },
    { message_queue_id: '1', event_type: 'clicked', event_timestamp: '2026-05-03T10:00:00Z' },
    { message_queue_id: '2', event_type: 'delivered', event_timestamp: '2026-05-01T10:00:00Z' },
    { message_queue_id: '3', event_type: 'clicked', event_timestamp: '2026-05-04T10:00:00Z' },
    { message_queue_id: null, event_type: 'opened', event_timestamp: null },
  ]);
  const by = (id: string) => rows.find(r => r.id === id)!;
  assert.equal(by('1').opened, true); assert.equal(by('1').openedAt, '2026-05-01T10:00:00Z'); assert.equal(by('1').clicked, true);
  assert.equal(by('2').opened, false); assert.equal(by('2').clicked, false);
  assert.equal(by('3').opened, false); assert.equal(by('3').clicked, true);
});
t('email rows: failed shows its error and failed time; newest first; capped at 200; duplicates once', () => {
  const rows = buildEmailRows([q('old', { sent_at: '2026-01-01' }), q('bad', { status: 'failed', sent_at: null, failed_at: '2026-06-01', error_message: 'Mailbox full' }), q('old', { sent_at: '2026-01-01' })], [], []);
  assert.deepEqual(rows.map(r => r.id), ['bad', 'old']); assert.equal(rows[0].error, 'Mailbox full'); assert.equal(rows[0].date, '2026-06-01');
  const many = Array.from({ length: 250 }, (_, i) => q(`m${i}`, { sent_at: `2026-01-${String((i % 28) + 1).padStart(2, '0')}` }));
  assert.equal(buildEmailRows(many, [], []).length, 200); assert.equal(newestQueueRows(many, 5).length, 5);
});

// --- offers and previews
t('offer rows: round labels, campaign name, reason only when skipped or failed', () => {
  const v = buildOfferRows([
    { id: '1', status: 'sent', round: '1', campaign_id: null, sent_at: '2026-05-01', opened_at: '2026-05-02', clicked_at: null, error: null, created_at: '2026-04-30' },
    { id: '2', status: 'skipped', round: '2', campaign_id: null, sent_at: null, opened_at: null, clicked_at: null, error: 'Unsubscribed', created_at: '2026-06-01' },
    { id: '3', status: 'sent', round: 'campaign:abc', campaign_id: 'abc', sent_at: '2026-07-01', opened_at: null, clicked_at: '2026-07-02', error: 'ignored', created_at: '2026-06-30' },
  ], { abc: 'Christmas' });
  assert.deepEqual(v.map(x => x.id), ['3', '2', '1']);
  assert.equal(v[0].campaign, 'Christmas'); assert.equal(v[0].reason, null); assert.equal(v[1].reason, 'Unsubscribed'); assert.equal(v[2].label, 'First offer'); assert.equal(v[2].openedAt, '2026-05-02');
});
t('preview rows: picture, counts and tick', () => {
  const v = buildPreviewRows([{ id: 'r1', custom_image_id: 'i1', send_count: 2, last_sent_at: '2026-05-01', open_count: 1, opened_at: '2026-05-02', marketing_ticked: true, created_at: '2026-04-01' }, { id: 'r2', custom_image_id: 'gone', send_count: null, last_sent_at: null, open_count: null, opened_at: null, marketing_ticked: null, created_at: '2026-03-01' }], { i1: { url: 'pic', petName: 'Rex' } });
  assert.equal(v[0].pictureUrl, 'pic'); assert.equal(v[0].petName, 'Rex'); assert.equal(v[0].sendCount, 2); assert.equal(v[0].marketingTicked, true);
  assert.equal(v[1].pictureUrl, null); assert.equal(v[1].sendCount, 0); assert.equal(v[1].marketingTicked, false);
});

console.log(failed ? `customer-pets: ${failed} FAILED, ${passed} passed` : `customer-pets: ${passed} passed`);
process.exit(failed ? 1 : 0);
