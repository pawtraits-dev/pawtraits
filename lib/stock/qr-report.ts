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
