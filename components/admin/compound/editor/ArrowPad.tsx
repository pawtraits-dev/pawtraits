'use client';

/** Compound designs editor: on-screen arrow buttons for phone and tablet (each tap is one step). */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Minus, Plus, Redo2, Undo2 } from 'lucide-react';
import type { Dir } from '@/lib/compound/edit-geometry';

interface Props {
  disabled: boolean; big: boolean; onBigChange(v: boolean): void; onMove(dir: Dir): void; onResize(bigger: boolean): void;
  onUndo(): void; onRedo(): void; canUndo: boolean; canRedo: boolean;
}

const BTN = 'inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40';

export default function ArrowPad({ disabled, big, onBigChange, onMove, onResize, onUndo, onRedo, canUndo, canRedo }: Props) {
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="grid grid-cols-3 gap-1" role="group" aria-label="Move the selected piece">
        <span />
        <button type="button" className={BTN} disabled={disabled} aria-label="Move up" onClick={() => onMove('up')}><ArrowUp className="h-5 w-5" /></button>
        <span />
        <button type="button" className={BTN} disabled={disabled} aria-label="Move left" onClick={() => onMove('left')}><ArrowLeft className="h-5 w-5" /></button>
        <button type="button" className={BTN} disabled={disabled} aria-label="Move down" onClick={() => onMove('down')}><ArrowDown className="h-5 w-5" /></button>
        <button type="button" className={BTN} disabled={disabled} aria-label="Move right" onClick={() => onMove('right')}><ArrowRight className="h-5 w-5" /></button>
      </div>
      <div className="space-y-2">
        <div className="flex gap-1">
          <button type="button" className={BTN} disabled={disabled} aria-label="Bigger" onClick={() => onResize(true)}><Plus className="h-5 w-5" /></button>
          <button type="button" className={BTN} disabled={disabled} aria-label="Smaller" onClick={() => onResize(false)}><Minus className="h-5 w-5" /></button>
        </div>
        <div className="flex gap-1">
          <button type="button" className={BTN} disabled={!canUndo} aria-label="Undo" onClick={onUndo}><Undo2 className="h-5 w-5" /></button>
          <button type="button" className={BTN} disabled={!canRedo} aria-label="Redo" onClick={onRedo}><Redo2 className="h-5 w-5" /></button>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={big} onChange={e => onBigChange(e.target.checked)} className="h-4 w-4" />
          Big steps
        </label>
      </div>
    </div>
  );
}
