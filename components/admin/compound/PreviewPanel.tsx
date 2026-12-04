'use client';

/** Compound designs admin: side-by-side previews of a design in each print shape. Redraws 700 ms after the last change. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MIGRATION_MESSAGE, callApi, errorLines, jsonInit } from './shared';

type Shape = '2:3' | '3:4';
interface Props {
  templateId: string;
  definition?: unknown;
  slotSources: string[];
  overrides?: unknown;
  values: Record<string, string>;
  shapes: Shape[];
}
interface ShapeState { image: string | null; problems: string[]; errors: string[]; busy: boolean; ms?: number }

export default function PreviewPanel({ templateId, definition, slotSources, overrides, values, shapes }: Props) {
  const [state, setState] = useState<Record<string, ShapeState>>({});
  const [unavailable, setUnavailable] = useState(false);
  const aborts = useRef<Record<string, AbortController>>({});
  const key = JSON.stringify({ templateId, definition, slotSources, overrides, values, shapes });
  const latest = useRef({ templateId, definition, slotSources, overrides, values, shapes });
  latest.current = { templateId, definition, slotSources, overrides, values, shapes };

  const draw = useCallback(async () => {
    const cur = latest.current;
    if (!cur.templateId) return;
    for (const shape of cur.shapes) {
      aborts.current[shape]?.abort();
      const ac = new AbortController();
      aborts.current[shape] = ac;
      setState(s => ({ ...s, [shape]: { image: s[shape]?.image ?? null, problems: s[shape]?.problems ?? [], errors: [], busy: true } }));
      const body: Record<string, unknown> = { templateId: cur.templateId, slotSources: cur.slotSources, values: cur.values, shape, longPx: 900 };
      if (cur.definition !== undefined) body.definition = cur.definition;
      if (cur.overrides !== undefined) body.overrides = cur.overrides;
      const r = await callApi('/api/admin/compound/preview', { ...jsonInit('POST', body), signal: ac.signal });
      if (ac.signal.aborted) continue;
      if (r.unavailable) { setUnavailable(true); setState(s => ({ ...s, [shape]: { image: null, problems: [], errors: [], busy: false } })); continue; }
      setUnavailable(false);
      if (!r.ok) {
        setState(s => ({ ...s, [shape]: { image: s[shape]?.image ?? null, problems: [], errors: errorLines(r.data), busy: false } }));
        continue;
      }
      setState(s => ({
        ...s,
        [shape]: { image: r.data.image ?? null, problems: (r.data.problems ?? []).map((p: any) => (typeof p === 'string' ? p : p.message)), errors: [], busy: false, ms: r.data.ms },
      }));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(draw, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => { Object.values(aborts.current).forEach(a => a.abort()); }, []);

  if (unavailable) return <p className="text-sm text-red-700" role="alert">{MIGRATION_MESSAGE}</p>;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={draw}>Preview now</Button>
        <span className="text-xs text-gray-500">The preview redraws a moment after you stop typing.</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {shapes.map(shape => {
          const s = state[shape];
          return (
            <div key={shape} className="space-y-1">
              <div className="text-xs font-medium text-gray-700">Shape {shape}</div>
              <div className="relative">
                {s?.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.image} alt={`Preview, shape ${shape}`} className="w-full rounded border border-gray-200" />
                ) : (
                  <div className="flex aspect-[2/3] items-center justify-center rounded bg-gray-100 text-xs text-gray-500">{s?.busy ? 'Drawing…' : 'No preview yet'}</div>
                )}
                {s?.busy && <Loader2 role="status" aria-label="Drawing" className="absolute right-2 top-2 h-4 w-4 animate-spin text-purple-700" />}
              </div>
              {s?.errors?.length ? (
                <ul role="alert" className="list-disc pl-4 text-xs text-red-700">{s.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
              ) : s && s.image ? (
                s.problems.length === 0
                  ? <p className="text-xs text-green-700">Fits: no problems.</p>
                  : <ul className="list-disc pl-4 text-xs text-amber-800">{s.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
