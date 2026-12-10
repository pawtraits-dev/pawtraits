/**
 * Blind judging for the admin Consistency Test: the set-ups of one test are shown in a shuffled
 * order and lettered "A", "B", "C"… so the owner can judge likeness without knowing which model
 * made which picture. The shuffle is seeded from the test id, so it is the same every time the
 * test is shown (re-render, reload, history). Pure: no randomness, no clock.
 */

/** FNV-1a, 32 bit */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** mulberry32: a small seeded random number generator, 0 <= n < 1 */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "A" … "Z", then "AA", "AB"… (a test has at most 15 paintings, so letters never run out in practice) */
export function letterFor(index: number): string {
  let n = index, out = '';
  do { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return out;
}

/**
 * The keys in a shuffled order, each with its letter in display order. The order depends only on
 * `testId` and the set of keys (not on the order they are passed in: a fresh run and the same test
 * reopened from history list them differently).
 */
export function blindOrder(testId: string, keys: string[]): Array<{ key: string; letter: string }> {
  const order = keys.slice().sort();
  const rand = seeded(hash(testId));
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order.map((key, i) => ({ key, letter: letterFor(i) }));
}
