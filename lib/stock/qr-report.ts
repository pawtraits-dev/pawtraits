/**
 * QR report roll-ups (pure: no database). Scans are grouped by design (stock ref) and by breed.
 * Design details (title, thumbnail, breed, dog/cat) come from designInfo in lib/stock/trade-prints.ts.
 */

export interface ScanRow { stock_ref: number; image_id: string | null; order_id: string | null }
export interface DesignDetails { title: string; thumb: string | null; breed: string | null; animal: string | null }

export interface QrImageRow {
  stock_ref: number;
  image_id: string | null;
  scans: number;
  orders: number;
  title: string | null;
  thumb: string | null;
  breed: string | null;
  animal: string | null;
}

export interface QrBreedRow {
  breed: string;          // "No breed set" / "Design missing" when there isn't one
  animal: string | null;
  designs: number;        // distinct designs scanned
  scans: number;
  orders: number;
  /** Scans of the QR on the breed divider card (default 0) */
  card_scans?: number;
  /** Distinct people who scanned the divider card */
  card_visitors?: number;
}

export const NO_BREED = 'No breed set';
export const MISSING_DESIGN = 'Design missing';

/** Scans and orders per design, with its details; most scanned first */
export function rollUpImages(scans: ScanRow[], info: Map<string, DesignDetails>): QrImageRow[] {
  const byRef = new Map<number, QrImageRow>();
  for (const s of scans) {
    let row = byRef.get(s.stock_ref);
    if (!row) {
      const d = s.image_id ? info.get(s.image_id) : undefined;
      row = { stock_ref: s.stock_ref, image_id: s.image_id, scans: 0, orders: 0, title: d?.title ?? null, thumb: d?.thumb ?? null, breed: d?.breed ?? null, animal: d?.animal ?? null };
      byRef.set(s.stock_ref, row);
    }
    row.scans++;
    if (s.order_id) row.orders++;
  }
  return Array.from(byRef.values()).sort((a, b) => b.scans - a.scans || b.orders - a.orders || a.stock_ref - b.stock_ref);
}

/** Totals by breed across every scanned design; most scanned first */
export function rollUpBreeds(images: QrImageRow[]): QrBreedRow[] {
  const byBreed = new Map<string, QrBreedRow>();
  for (const r of images) {
    const breed = !r.image_id || !r.title ? MISSING_DESIGN : r.breed || NO_BREED;
    const key = `${breed}|${r.animal ?? ''}`;
    const row = byBreed.get(key) ?? { breed, animal: r.animal, designs: 0, scans: 0, orders: 0 };
    row.designs++;
    row.scans += r.scans;
    row.orders += r.orders;
    byBreed.set(key, row);
  }
  return Array.from(byBreed.values()).sort((a, b) => b.scans - a.scans || a.breed.localeCompare(b.breed));
}

/**
 * Adds breed divider card scans to the by-breed rows. Rows are matched on breed name and dog/cat (breed
 * names are unique in the breeds table). Breeds with only card scans get their own row. Sorted by sticker
 * scans plus card scans, most first.
 */
export function mergeCardScans(
  breeds: QrBreedRow[],
  card: Array<{ breed_id: string | null; scans: number; visitors: number }>,
  names: Map<string, { name: string; animal: string | null }>,
): QrBreedRow[] {
  const rows = new Map<string, QrBreedRow>();
  for (const r of breeds) rows.set(`${r.breed}|${r.animal ?? ''}`, { ...r, card_scans: r.card_scans ?? 0, card_visitors: r.card_visitors ?? 0 });
  for (const c of card) {
    const n = c.breed_id ? names.get(c.breed_id) : undefined;
    const breed = n?.name ?? NO_BREED;
    const animal = n?.animal ?? null;
    const key = `${breed}|${animal ?? ''}`;
    const row = rows.get(key) ?? { breed, animal, designs: 0, scans: 0, orders: 0, card_scans: 0, card_visitors: 0 };
    row.card_scans = (row.card_scans ?? 0) + c.scans;
    // The same person may be counted under two rows only if two breed ids share a name, which cannot happen
    row.card_visitors = (row.card_visitors ?? 0) + c.visitors;
    rows.set(key, row);
  }
  return Array.from(rows.values()).sort((a, b) =>
    (b.scans + (b.card_scans ?? 0)) - (a.scans + (a.card_scans ?? 0)) || a.breed.localeCompare(b.breed));
}
