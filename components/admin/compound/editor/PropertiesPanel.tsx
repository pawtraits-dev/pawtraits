'use client';

/** Compound designs editor: normal controls for the selected piece (words, font, colour, size, alignment). */
import { useEffect, useRef, useState } from 'react';
import { setChange, variableTokens, type Block, type Change, type Scope } from '@/lib/compound/edit';
import { FONT_FILES } from '@/lib/compound/fonts';
import { FONT_KEYS, isDerivedShape, masterShapeFor, type Shape, type TemplateDefinition } from '@/lib/compound/types';
import {
  LETTER_SIZE_SPEC, PHOTO_SHAPES, RULE_LENGTH_SPEC, SPACE_BELOW_SPEC, TEXT_WIDTH_SPEC, THICKNESS_SPEC, colourHex, currentPhotoShape, displayValue, insertAt, storedValue, type NumberSpec,
} from './ui-logic';

interface Props {
  mode: 'template' | 'design'; shape: Shape; scope: Scope; block: Block | null; item: Record<string, unknown> | null; drawn: boolean;
  definition: TemplateDefinition; onChanges(changes: Change[], key?: string): void; onResize(bigger: boolean): void;
  onFocusSide(side: 'top' | 'bottom' | 'left' | 'right'): void; onSelectParent(): void; onReset(): void; canReset: boolean;
  /** the row holding the selected piece (null when it is not in a row) and that row's Space below as stored */
  rowId: string | null; rowGap: unknown;
  /** a picture drawn narrower than asked because the height ran out */
  heightLimited: boolean;
}

const BTN = 'inline-flex h-9 items-center justify-center rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40';
const LABEL = 'block text-xs font-medium text-gray-700';
const HELP = 'text-xs text-gray-500';
const SPACE_HELP = 'Less space between lines leaves more room for the photo.';

/** A number in friendly units; applies as you type when the value is a number, clamping to the range */
function NumberField({ label, help, spec, step, stored, onCommit }: { label: string; help?: string; spec: NumberSpec; step: number; stored: unknown; onCommit(v: number): void }) {
  const shown = typeof stored === 'number' && Number.isFinite(stored) ? String(displayValue(stored, spec)) : '';
  const [text, setText] = useState(shown);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(shown); }, [shown]);
  return (
    <label className="block space-y-1">
      <span className={LABEL}>{label}</span>
      <input
        type="number" inputMode="decimal" min={spec.lo} max={spec.hi} step={step} value={text}
        onFocus={() => { focused.current = true; }}
        onBlur={() => { focused.current = false; setText(shown); }}
        onChange={e => {
          setText(e.target.value);
          const v = storedValue(e.target.value, spec);
          if (v !== null) onCommit(v);
        }}
        className="h-9 w-28 rounded-md border border-gray-300 px-2 text-sm"
      />
      {help && <span className={`${HELP} block`}>{help}</span>}
    </label>
  );
}

function Colours({ item, definition, onPick }: { item: Record<string, unknown>; definition: TemplateDefinition; onPick(v: string): void }) {
  const current = item.colour;
  const hex = colourHex(current, definition.colours) ?? '#000000';
  return (
    <div className="space-y-1">
      <span className={LABEL}>Colour</span>
      <div className="flex flex-wrap items-center gap-2">
        {Object.entries(definition.colours).map(([name, value]) => (
          <button
            key={name} type="button" title={`${name} ${value}`} aria-label={`${name} ${value}`} aria-pressed={current === name}
            onClick={() => onPick(name)} style={{ backgroundColor: value }}
            className={`h-9 w-9 rounded-full border ${current === name ? 'ring-2 ring-purple-600 ring-offset-1' : 'border-gray-300'}`}
          />
        ))}
        <label className="flex items-center gap-2 text-xs text-gray-700">
          Other colour
          <input type="color" value={hex} onChange={e => onPick(e.target.value.toLowerCase())} className="h-9 w-12 cursor-pointer rounded border border-gray-300 bg-white p-0.5" />
        </label>
      </div>
    </div>
  );
}

export default function PropertiesPanel({
  mode, shape, scope, block, item, drawn, definition, onChanges, onResize, onFocusSide, onSelectParent, onReset, canReset, rowId, rowGap, heightLimited,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  if (!block || !item) {
    return <p className="text-sm text-gray-600">Click or tap a piece of the picture to change it, or choose it from the list.</p>;
  }
  const id = block.id;
  const set = (path: Parameters<typeof setChange>[1], value: unknown, key?: string) => onChanges(setChange(id, path, value), key);
  const content = typeof item.content === 'string' ? item.content : '';

  const insert = (token: string) => {
    const el = input.current;
    const r = insertAt(content, token, el ? el.selectionStart : null, el ? el.selectionEnd : null);
    set(['content'], r.text, `content:${id}`);
    setTimeout(() => { el?.focus(); el?.setSelectionRange(r.cursor, r.cursor); }, 0);
  };

  const resizeButtons = (
    <div className="flex gap-2">
      <button type="button" className={BTN} onClick={() => onResize(true)}>Bigger</button>
      <button type="button" className={BTN} onClick={() => onResize(false)}>Smaller</button>
    </div>
  );

  const resetLabel = mode === 'design' ? `Reset to the template${scope === 'shape' ? ' for this shape' : ''}` : `Match the ${masterShapeFor(shape)} shape`;
  const showReset = mode === 'design' || isDerivedShape(shape);
  const align = item.align === 'left' || item.align === 'right' ? item.align : 'center';
  const sizeMax = (item.size as { max?: unknown } | undefined)?.max;
  const fillsDesign = block.kind === 'picture' && !block.movable;

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-gray-900">{block.label}</h3>
        {!drawn && <p className="text-xs text-amber-800">Not drawn with these example words.</p>}
        {block.parentId && <button type="button" className="text-xs text-purple-700 underline" onClick={onSelectParent}>Select the whole group</button>}
      </div>

      {block.kind === 'text' && (
        <>
          <div className="space-y-1">
            <label className="block space-y-1">
              <span className={LABEL}>Words</span>
              <input
                ref={input} type="text" value={content} onChange={e => set(['content'], e.target.value, `content:${id}`)}
                className="h-9 w-full rounded-md border border-gray-300 px-2 text-sm"
              />
            </label>
            {definition.variables.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className={HELP}>Insert:</span>
                {variableTokens(definition).map(t => (
                  <button key={t.token} type="button" className="h-7 rounded border border-gray-300 bg-white px-2 text-xs text-gray-800 hover:bg-gray-50" onClick={() => insert(t.token)}>{t.label}</button>
                ))}
              </div>
            )}
          </div>
          <label className="block space-y-1">
            <span className={LABEL}>Font</span>
            <select value={typeof item.font === 'string' ? item.font : ''} onChange={e => set(['font'], e.target.value)} className="h-9 rounded-md border border-gray-300 bg-white px-2 text-sm">
              {FONT_KEYS.map(k => <option key={k} value={k}>{FONT_FILES[k].label}</option>)}
            </select>
          </label>
          <Colours item={item} definition={definition} onPick={v => set(['colour'], v)} />
          <NumberField label="Letter size" help="Largest size, as a share of the picture height. Long words shrink to fit." spec={LETTER_SIZE_SPEC} step={0.1} stored={sizeMax} onCommit={v => set(['size', 'max'], v, `field:${id}:size`)} />
          <NumberField label="Width" help="Share of the group's width the words may use." spec={TEXT_WIDTH_SPEC} step={1} stored={item.width} onCommit={v => set(['width'], v, `field:${id}:width`)} />
          {!rowId && <NumberField label="Space below" help={SPACE_HELP} spec={SPACE_BELOW_SPEC} step={0.5} stored={item.gapAfter ?? 0} onCommit={v => set(['gapAfter'], v, `field:${id}:gapAfter`)} />}
          <label className="flex items-center gap-2 text-sm text-gray-800">
            <input type="checkbox" checked={item.case === 'upper'} onChange={e => set(['case'], e.target.checked ? 'upper' : 'none')} className="h-4 w-4" />
            Capital letters
          </label>
          <div className="space-y-1">
            <span className={LABEL}>Alignment</span>
            <div className="flex gap-2">
              {([['left', 'Left'], ['center', 'Centre'], ['right', 'Right']] as const).map(([v, l]) => (
                <button key={v} type="button" aria-pressed={align === v} className={`${BTN} ${align === v ? 'border-purple-600 bg-purple-50' : ''}`} onClick={() => set(['align'], v)}>{l}</button>
              ))}
            </div>
          </div>
          {resizeButtons}
        </>
      )}

      {block.kind === 'rule' && (
        <>
          <Colours item={item} definition={definition} onPick={v => set(['colour'], v)} />
          <NumberField label="Length" spec={RULE_LENGTH_SPEC} step={1} stored={item.width} onCommit={v => set(['width'], v, `field:${id}:width`)} />
          <NumberField label="Thickness" help="In tenths of a percent of the height." spec={THICKNESS_SPEC} step={0.1} stored={item.thickness} onCommit={v => set(['thickness'], v, `field:${id}:thickness`)} />
          <NumberField label="Space below" help={SPACE_HELP} spec={SPACE_BELOW_SPEC} step={0.5} stored={item.gapAfter ?? 0} onCommit={v => set(['gapAfter'], v, `field:${id}:gapAfter`)} />
          {resizeButtons}
        </>
      )}

      {(block.kind === 'picture' || block.kind === 'cell-picture') && (
        <>
          <div className="space-y-1">
            <span className={LABEL}>Show more of:</span>
            <div className="flex flex-wrap gap-2">
              {([['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']] as const).map(([v, l]) => (
                <button key={v} type="button" className={BTN} onClick={() => onFocusSide(v)}>{l}</button>
              ))}
            </div>
          </div>
          {fillsDesign && <p className={HELP}>This picture fills the whole design, so it does not move. Use Show more of… to choose which part shows.</p>}
          {block.kind === 'cell-picture' && (
            <>
              <NumberField label="Width" spec={TEXT_WIDTH_SPEC} step={1} stored={item.width} onCommit={v => set(['width'], v, `field:${id}:width`)} />
              <div className="space-y-1" role="group" aria-label="Photo shape">
                <span className={LABEL}>Photo shape</span>
                <div className="flex flex-wrap gap-2">
                  {PHOTO_SHAPES.map(sh => {
                    const on = currentPhotoShape(item.aspect) === sh.aspect;
                    return (
                      <button key={sh.aspect} type="button" aria-pressed={on} className={`${BTN} ${on ? 'border-purple-600 bg-purple-50' : ''}`} onClick={() => set(['aspect'], sh.aspect)}>{sh.label}</button>
                    );
                  })}
                </div>
                <span className={`${HELP} block`}>A squarer photo can be wider in the same height.</span>
              </div>
              {rowId && (
                <NumberField label="Space below the photos" help={SPACE_HELP} spec={SPACE_BELOW_SPEC} step={0.5} stored={rowGap ?? 0}
                  onCommit={v => onChanges(setChange(rowId, ['gapAfter'], v), `field:${rowId}:gapAfter`)} />
              )}
              {heightLimited && (
                <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                  This photo is as big as the space allows. To make it bigger: make the words smaller, reduce Space below, choose a squarer Photo shape, or select the whole poster (Select the group) and press Bigger.
                </p>
              )}
              {resizeButtons}
            </>
          )}
          {block.kind === 'picture' && block.resizable && resizeButtons}
        </>
      )}

      {block.kind === 'stack' && (
        <>
          <p className={HELP}>A group moves and resizes everything inside it together.</p>
          {resizeButtons}
        </>
      )}

      {showReset && (
        <button type="button" className={BTN} disabled={!canReset} onClick={onReset}>{resetLabel}</button>
      )}
    </div>
  );
}
