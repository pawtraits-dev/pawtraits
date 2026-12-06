/** Compound designs editor: step sizes, clamping, hit testing and outline updates on the geometry the server returns.
 *  Pure and client-safe. */
import type { EditorGeometry, Place, PlaceKind, Rect } from './layout';

/** of the picture (trim) height */
export const SMALL_STEP = 0.005;
export const BIG_STEP = 0.025;
export type Dir = 'up' | 'down' | 'left' | 'right';
export type GeoOp =
  | { type: 'shift'; ids: string[]; dx: number; dy: number }
  | { type: 'scale'; ids: string[]; cx: number; cy: number; f: number };

export const stepPx = (geom: EditorGeometry, big: boolean): number => (big ? BIG_STEP : SMALL_STEP) * geom.trim.h;

/** Limits a move so the rect stays inside the bounds; a rect already partly outside may move back in but not further out */
export function clampDelta(rect: Rect, bounds: Rect, dx: number, dy: number): { dx: number; dy: number } {
  const lim = (d: number, lo: number, hi: number, blo: number, bhi: number) =>
    d > 0 ? Math.min(d, Math.max(0, bhi - hi)) : d < 0 ? Math.max(d, -Math.max(0, lo - blo)) : 0;
  return {
    dx: lim(dx, rect.x, rect.x + rect.w, bounds.x, bounds.x + bounds.w),
    dy: lim(dy, rect.y, rect.y + rect.h, bounds.y, bounds.y + bounds.h),
  };
}

export function planMove(geom: EditorGeometry, id: string, dir: Dir, big: boolean): { dxPx: number; dyPx: number; dx: number; dy: number } | null {
  const place = geom.places[id];
  if (!place) return null;
  const s = stepPx(geom, big);
  const wantX = dir === 'left' ? -s : dir === 'right' ? s : 0;
  const wantY = dir === 'up' ? -s : dir === 'down' ? s : 0;
  const c = clampDelta(place.rect, geom.trim, wantX, wantY);
  const dxPx = c.dx || 0, dyPx = c.dy || 0;
  return {
    dxPx, dyPx,
    dx: place.frame.w > 0 ? dxPx / place.frame.w : 0,
    dy: place.frame.h > 0 ? dyPx / place.frame.h : 0,
  };
}

const RANK: Record<PlaceKind, number> = { text: 0, rule: 0, 'cell-picture': 0, stack: 1, picture: 2 };

/** The id under the point (canvas pixels), or null. Rects are grown a little so thin lines can be hit. */
export function hitTest(geom: EditorGeometry, x: number, y: number): string | null {
  const m = Math.max(4, 0.006 * geom.canvas.height);
  let best: { id: string; rank: number; area: number } | null = null;
  for (const id of Object.keys(geom.places)) {
    const p: Place = geom.places[id];
    const r = p.rect;
    if (x < r.x - m || x > r.x + r.w + m || y < r.y - m || y > r.y + r.h + m) continue;
    const cand = { id, rank: RANK[p.kind], area: r.w * r.h };
    if (!best || cand.rank < best.rank || (cand.rank === best.rank && cand.area <= best.area)) best = cand;
  }
  return best ? best.id : null;
}

export function applyGeoOp(geom: EditorGeometry, op: GeoOp): EditorGeometry {
  const out: EditorGeometry = JSON.parse(JSON.stringify(geom));
  for (const id of op.ids) {
    const p = out.places[id];
    if (!p) continue;
    const r = p.rect;
    if (op.type === 'shift') { r.x += op.dx; r.y += op.dy; }
    else {
      r.x = op.cx + (r.x - op.cx) * op.f; r.y = op.cy + (r.y - op.cy) * op.f;
      r.w *= op.f; r.h *= op.f;
    }
  }
  return out;
}

/** Applies, in order, the ops newer than `since` (keeps the outline moving until the server's new picture arrives) */
export function replay(geom: EditorGeometry, ops: Array<{ version: number; op: GeoOp }>, since: number): EditorGeometry {
  let g = geom;
  for (const o of ops) if (o.version > since) g = applyGeoOp(g, o.op);
  return g;
}
