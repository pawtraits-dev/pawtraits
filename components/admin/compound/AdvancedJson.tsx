'use client';

/** Compound designs admin: the folded-away "Advanced" box that shows the document as JSON for changes the editor cannot make yet. */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { parseJson } from './json-edit';

interface Props {
  /** The current value of the document part (the definition, or the design's overrides). */
  value: unknown;
  /** True when the value must be a plain object (overrides). */
  requireObject?: boolean;
  onUse: (value: unknown) => void;
  ariaLabel: string;
}

export default function AdvancedJson({ value, requireObject, onUse, ariaLabel }: Props) {
  const pretty = JSON.stringify(value, null, 2);
  const [text, setText] = useState(pretty);
  const [error, setError] = useState<string | null>(null);
  const edited = useRef(false);

  // follow the document whenever it changes and nothing has been typed here
  useEffect(() => { if (!edited.current) setText(pretty); }, [pretty]);

  const use = () => {
    const r = parseJson(text);
    if (!r.ok) { setError(r.error); return; }
    if (requireObject && (!r.value || typeof r.value !== 'object' || Array.isArray(r.value))) { setError("That isn't an object. It needs to start with { and end with }."); return; }
    setError(null); edited.current = false;
    onUse(r.value);
  };
  const putBack = () => { edited.current = false; setError(null); setText(pretty); };

  return (
    <details className="rounded border border-gray-200 p-3">
      <summary className="cursor-pointer text-sm font-semibold text-gray-900">Advanced: edit as JSON</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs text-gray-500">For changes the editor cannot make yet. Use this JSON adds one step to Undo.</p>
        <textarea value={text} onChange={e => { edited.current = true; setText(e.target.value); }} rows={18} spellCheck={false} aria-label={ariaLabel}
          className="w-full rounded border border-gray-300 px-2 py-1 font-mono text-xs text-gray-900" />
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={use}>Use this JSON</Button>
          <Button size="sm" variant="outline" onClick={putBack}>Put back</Button>
        </div>
      </div>
    </details>
  );
}
