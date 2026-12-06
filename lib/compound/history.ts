/** Compound designs editor: undo and redo. Pure and client-safe. */
export interface History<T> { past: T[]; present: T; future: T[]; lastKey: string | null; lastAt: number }
export const HISTORY_LIMIT = 100;
export const COALESCE_MS = 1000;

export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [], lastKey: null, lastAt: 0 });

/** Same key within COALESCE_MS replaces the present only (one undo step for a burst of arrow presses or typing) */
export function pushHistory<T>(h: History<T>, next: T, opts?: { key?: string; at?: number }): History<T> {
  const at = opts?.at ?? Date.now();
  const key = opts?.key ?? null;
  if (key !== null && key === h.lastKey && at - h.lastAt < COALESCE_MS) return { ...h, present: next, future: [], lastKey: key, lastAt: at };
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [], lastKey: key, lastAt: at };
}
export const canUndo = <T>(h: History<T>): boolean => h.past.length > 0;
export const canRedo = <T>(h: History<T>): boolean => h.future.length > 0;
export function undo<T>(h: History<T>): History<T> {
  if (!canUndo(h)) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], lastKey: null, lastAt: 0 };
}
export function redo<T>(h: History<T>): History<T> {
  if (!canRedo(h)) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), lastKey: null, lastAt: 0 };
}
