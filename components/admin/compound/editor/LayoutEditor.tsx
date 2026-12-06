'use client';

/** Compound designs editor: the visual editor mounted on the template and design pages. All editing rules live in
 *  lib/compound/edit.ts; this file wires the preview, the keyboard, the arrow buttons and the panel to them. */
import { useEffect, useRef, useState } from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import {
  applyChanges, blocksOf, checkDoc, descendantIds, findItem, focusChanges, hasOwnChanges, moveChanges, parentOf, parentRowOf, resetItem, resizeChanges, resolved,
  type Change, type EditDoc, type Scope,
} from '@/lib/compound/edit';
import { planMove, replay, type Dir, type GeoOp } from '@/lib/compound/edit-geometry';
import { SHAPE_ASPECT, type Shape } from '@/lib/compound/types';
import { photoIsHeightLimited } from './ui-logic';
import { MIGRATION_MESSAGE } from '../shared';
import ArrowPad from './ArrowPad';
import EditorCanvas from './EditorCanvas';
import PropertiesPanel from './PropertiesPanel';
import type { useEditHistory } from './useEditHistory';
import { useLivePreview } from './useLivePreview';

interface Props {
  mode: 'template' | 'design'; templateId: string; history: ReturnType<typeof useEditHistory>;
  slotSources: string[]; values: Record<string, string>; choiceListKeys: string[];
}

const FIXED_MSG = 'This picture fills the whole design, so it does not move.';
const STEP = 1.08;
const BTN = 'inline-flex h-9 items-center gap-1 rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40';

export default function LayoutEditor({ mode, templateId, history, slotSources, values, choiceListKeys }: Props) {
  const doc = history.doc;
  const shapes: Shape[] = doc ? doc.definition.shapes : ['2:3'];
  const [shapeState, setShapeState] = useState<Shape | null>(null);
  const shape: Shape = shapeState && shapes.includes(shapeState) ? shapeState : shapes[0];
  const [scope, setScope] = useState<Scope>('both');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  const [version, setVersion] = useState(0);
  const versionRef = useRef(0);
  const [geoOps, setGeoOps] = useState<Array<{ version: number; op: GeoOp }>>([]);
  const [focusKey, setFocusKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const errors = doc ? checkDoc(doc, choiceListKeys) : [];
  const two = shapes.length === 2;
  const other: Shape | null = two ? (shapes.find(s => s !== shape) ?? null) : null;
  const common = { templateId, slotSources, values, version, definition: undefined as EditDoc['definition'] | undefined, overrides: undefined as unknown };
  const sendDef = doc && mode === 'template' ? doc.definition : undefined;
  const sendOv = doc && mode === 'design' ? doc.overrides : undefined;

  const main = useLivePreview({ ...common, enabled: !!doc && errors.length === 0, definition: sendDef, overrides: sendOv, shape, longPx: 1000, delayMs: 500 });
  const side = useLivePreview({ ...common, enabled: !!doc && !!other && errors.length === 0, definition: sendDef, overrides: sendOv, shape: other ?? shape, longPx: 480, delayMs: 1500 });

  // drop outline moves the server picture already contains
  useEffect(() => { setGeoOps(ops => (ops.some(o => o.version <= main.renderedVersion) ? ops.filter(o => o.version > main.renderedVersion) : ops)); }, [main.renderedVersion]);

  if (!doc) return null;
  if (main.unavailable) return <p className="text-sm text-red-700" role="alert">{MIGRATION_MESSAGE}</p>;

  const layouts = resolved(doc);
  const layout = layouts[shape];
  const blocks = layout ? blocksOf(layout, doc.definition) : [];
  const block = blocks.find(b => b.id === selectedId) ?? null;
  const item = layout && block ? findItem(layout, block.id) : null;
  const sameShape = main.renderedShape === shape;
  const image = sameShape ? main.image : null;
  const baseGeometry = sameShape ? main.geometry : null;
  const geometry = baseGeometry ? replay(baseGeometry, geoOps, main.renderedVersion) : null;
  const place = block && geometry ? geometry.places[block.id] : undefined;
  const rowId = layout && block ? parentRowOf(layout, block.id) : null;
  const rowItem = layout && rowId ? findItem(layout, rowId) : null;
  // the notice is judged on the server's own picture, and only once it matches the settings shown
  const stackId = layout && block ? parentOf(layout, block.id) : null;
  const drawnPic = baseGeometry && main.renderedVersion === version && block ? baseGeometry.places[block.id] : undefined;
  const drawnStack = baseGeometry && stackId ? baseGeometry.places[stackId] : undefined;
  const heightLimited = block?.kind === 'cell-picture' && !!item && !!drawnPic && !!drawnStack && typeof item.width === 'number'
    && photoIsHeightLimited(drawnPic.rect.w, drawnStack.rect.w, item.width);
  const hasPaper = layout?.background?.kind === 'image' && !!layout.background.contentBox;
  const problemIds = main.problems.map(p => p.itemId).filter((x): x is string => !!x);

  const select = (id: string | null) => { setNotice(null); setSelectedId(id); setFocusKey(k => k + 1); };

  const apply = (next: EditDoc, key?: string, op?: GeoOp) => {
    if (JSON.stringify(next) === JSON.stringify(doc)) return;
    versionRef.current += 1;
    const v = versionRef.current;
    setVersion(v);
    history.apply(next, key);
    if (op) setGeoOps(ops => [...ops, { version: v, op }]);
  };
  const applyField = (changes: Change[], key?: string) => { setNotice(null); apply(applyChanges(doc, shape, scope, changes), key); };

  const move = (dir: Dir, shift = false) => {
    setNotice(null);
    if (!block) { setNotice('Select a piece first.'); return; }
    if (!block.movable) { setNotice(FIXED_MSG); return; }
    if (!geometry || !place || !layout) { setNotice('This piece is not drawn with these example words.'); return; }
    const plan = planMove(geometry, block.id, dir, big || shift);
    if (!plan || (plan.dx === 0 && plan.dy === 0)) { setNotice('It is already at the edge.'); return; }
    const ids = block.kind === 'stack' ? [block.id, ...descendantIds(layout, block.id)] : [block.id];
    apply(applyChanges(doc, shape, scope, moveChanges(block, plan.dx, plan.dy)), `move:${block.id}:${shape}:${scope}`, { type: 'shift', ids, dx: plan.dxPx, dy: plan.dyPx });
  };

  const resize = (bigger: boolean) => {
    setNotice(null);
    if (!block) { setNotice('Select a piece first.'); return; }
    if (!block.resizable) { setNotice(FIXED_MSG); return; }
    if (!layout) return;
    const f = bigger ? STEP : 1 / STEP;
    const ids = block.kind === 'stack' ? [block.id, ...descendantIds(layout, block.id)] : [block.id];
    const op: GeoOp | undefined = place
      ? { type: 'scale', ids, cx: place.rect.x + place.rect.w / 2, cy: place.rect.y + place.rect.h / 2, f }
      : undefined;
    apply(applyChanges(doc, shape, scope, resizeChanges(block, layout, f)), `size:${block.id}:${shape}:${scope}`, op);
  };

  const focusSide = (side: 'top' | 'bottom' | 'left' | 'right') => {
    if (!block) return;
    setNotice(null);
    apply(applyChanges(doc, shape, scope, focusChanges(block, side)), `focus:${block.id}`);
  };

  const reset = () => { if (block) { setNotice(null); apply(resetItem(doc, block.id, shape, scope)); } };
  const undo = () => { setNotice(null); history.undo(); versionRef.current += 1; setVersion(versionRef.current); setGeoOps([]); };
  const redo = () => { setNotice(null); history.redo(); versionRef.current += 1; setVersion(versionRef.current); setGeoOps([]); };
  const selectParent = () => { if (block?.parentId) select(block.parentId); };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    const arrows: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    if (arrows[k] && !mod) { e.preventDefault(); move(arrows[k], e.shiftKey); return; }
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod) return;
    if (k === '+' || k === '=') { e.preventDefault(); resize(true); return; }
    if (k === '-' || k === '_') { e.preventDefault(); resize(false); return; }
    if (k === 'Escape') { e.preventDefault(); if (block?.parentId) select(block.parentId); else select(null); }
  };

  const canReset = !!block && (mode === 'design' && scope === 'both'
    ? shapes.some(s => hasOwnChanges(doc, block.id, s))
    : !!block && hasOwnChanges(doc, block.id, shape));

  const problemList = (problems: typeof main.problems, onPick?: (id: string) => void) => (
    <ul className="list-disc space-y-1 pl-4 text-sm text-amber-800">
      {problems.map((p, i) => (
        <li key={i}>
          {p.itemId && onPick
            ? <button type="button" className="text-left underline" onClick={() => onPick(p.itemId!)}>{p.message}</button>
            : p.message}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-2" role="group" aria-label="Shape">
          {shapes.map(s => (
            <button key={s} type="button" aria-pressed={s === shape} onClick={() => { setShapeState(s); setNotice(null); }}
              className={`${BTN} ${s === shape ? 'border-purple-600 bg-purple-50 font-medium' : ''}`}>Shape {s}</button>
          ))}
        </div>
        {two && (
          <fieldset className="flex items-center gap-3 text-sm text-gray-800">
            <legend className="sr-only">Changes apply to:</legend>
            <span>Changes apply to:</span>
            <label className="flex items-center gap-1"><input type="radio" name="compound-scope" checked={scope === 'both'} onChange={() => setScope('both')} />Both shapes</label>
            <label className="flex items-center gap-1"><input type="radio" name="compound-scope" checked={scope === 'shape'} onChange={() => setScope('shape')} />This shape only ({shape})</label>
          </fieldset>
        )}
        <div className="flex gap-2">
          <button type="button" className={BTN} disabled={!history.canUndo} onClick={undo}><Undo2 className="h-4 w-4" />Undo</button>
          <button type="button" className={BTN} disabled={!history.canRedo} onClick={redo}><Redo2 className="h-4 w-4" />Redo</button>
        </div>
        <span className="text-xs text-gray-500" role="status">{main.busy ? 'Redrawing…' : ''}</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-start gap-4">
            <EditorCanvas
              image={image} geometry={geometry} selectedId={block ? block.id : null} problemIds={problemIds} showPaper={hasPaper}
              busy={main.busy} onSelect={select} onKeyDown={onKeyDown} focusKey={focusKey} aspect={SHAPE_ASPECT[shape]}
            />
            {other && (
              <button type="button" onClick={() => setShapeState(other)} className="w-28 space-y-1 text-left" aria-label={`Show shape ${other}`}>
                <span className="block text-xs font-medium text-gray-700">Shape {other}</span>
                {side.image
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={side.image} alt={`Preview, shape ${other}`} className="w-full rounded border border-gray-200" />
                  : <span style={{ aspectRatio: String(SHAPE_ASPECT[other]) }} className="flex items-center justify-center rounded bg-gray-100 text-xs text-gray-500">Drawing…</span>}
                {side.image && (side.problems.length === 0
                  ? <span className="block text-xs text-green-700">Fits: no problems.</span>
                  : <span className="block text-xs text-amber-800">{side.problems.length} to check</span>)}
              </button>
            )}
          </div>

          <ArrowPad
            disabled={!block} big={big} onBigChange={setBig} onMove={d => move(d)} onResize={resize}
            onUndo={undo} onRedo={redo} canUndo={history.canUndo} canRedo={history.canRedo}
          />
          {notice && <p className="text-sm text-gray-600" role="status">{notice}</p>}

          <p className="text-xs text-gray-600">
            Dashed blue line: the safe area, keep words inside it.{hasPaper ? ' Dotted green line: the paper.' : ''}
          </p>

          {errors.length > 0 ? (
            <div role="alert" className="space-y-1 text-sm text-red-700">
              <p>The layout has a problem the preview cannot draw:</p>
              <ul className="list-disc pl-4">{errors.map((m, i) => <li key={i}>{m}</li>)}</ul>
            </div>
          ) : main.errors.length > 0 ? (
            <ul role="alert" className="list-disc pl-4 text-sm text-red-700">{main.errors.map((m, i) => <li key={i}>{m}</li>)}</ul>
          ) : sameShape && main.image ? (
            main.problems.length === 0 ? <p className="text-sm text-green-700">Fits: no problems.</p> : problemList(main.problems, select)
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-gray-900">Pieces</h3>
            <ul className="space-y-1">
              {blocks.map(b => (
                <li key={b.id} className={b.parentId ? 'pl-4' : ''}>
                  <button type="button" onClick={() => select(b.id)} aria-pressed={block?.id === b.id}
                    className={`w-full rounded-md border px-2 py-1.5 text-left text-sm ${block?.id === b.id ? 'border-purple-600 bg-purple-50 font-medium text-purple-900' : 'border-gray-200 bg-white text-gray-800 hover:bg-gray-50'}`}>
                    {b.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <PropertiesPanel
            mode={mode} shape={shape} scope={scope} block={block} item={item} drawn={!!place || !geometry || !block}
            definition={doc.definition} onChanges={applyField} onResize={resize} onFocusSide={focusSide}
            onSelectParent={selectParent} onReset={reset} canReset={canReset}
            rowId={rowId} rowGap={rowItem ? rowItem.gapAfter : undefined} heightLimited={heightLimited}
          />
        </div>
      </div>
    </div>
  );
}
