/** Compound designs editor: undo and redo state around the pure history model. The page owns this and passes it to the editor. */
import { useCallback, useState } from 'react';
import type { EditDoc } from '@/lib/compound/edit';
import { canRedo, canUndo, pushHistory, redo as redoH, startHistory, undo as undoH, type History } from '@/lib/compound/history';

export function useEditHistory() {
  const [h, setH] = useState<History<EditDoc> | null>(null);
  const apply = useCallback((next: EditDoc, key?: string) => {
    setH(cur => (cur ? pushHistory(cur, next, { key, at: Date.now() }) : startHistory(next)));
  }, []);
  const undo = useCallback(() => setH(cur => (cur ? undoH(cur) : cur)), []);
  const redo = useCallback(() => setH(cur => (cur ? redoH(cur) : cur)), []);
  const reset = useCallback((doc: EditDoc | null) => setH(doc ? startHistory(doc) : null), []);
  return {
    doc: h ? h.present : null,
    canUndo: h ? canUndo(h) : false,
    canRedo: h ? canRedo(h) : false,
    apply, undo, redo, reset,
  };
}
