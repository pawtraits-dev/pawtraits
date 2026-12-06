/** Compound designs editor: the server-drawn preview of one shape, redrawn a moment after the last change. */
import { useEffect, useRef, useState } from 'react';
import type { EditorGeometry } from '@/lib/compound/layout';
import type { Problem, Shape, TemplateDefinition } from '@/lib/compound/types';
import { callApi, errorLines, jsonInit } from '../shared';

export interface LivePreviewInput {
  enabled: boolean; templateId: string; definition?: TemplateDefinition; overrides?: unknown;
  slotSources: string[]; values: Record<string, string>; shape: Shape; longPx: number; delayMs: number; version: number;
}
export interface LivePreview {
  image: string | null; geometry: EditorGeometry | null; problems: Problem[]; errors: string[];
  busy: boolean; unavailable: boolean; renderedVersion: number;
  /** the shape the image and geometry were drawn for */
  renderedShape: Shape | null;
}

export function useLivePreview(input: LivePreviewInput): LivePreview {
  const [state, setState] = useState<LivePreview>({
    image: null, geometry: null, problems: [], errors: [], busy: false, unavailable: false, renderedVersion: 0, renderedShape: null,
  });
  const ac = useRef<AbortController | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const key = JSON.stringify([input.enabled, input.templateId, input.definition, input.overrides, input.slotSources, input.values, input.shape, input.longPx, input.version]);

  useEffect(() => {
    const cur = latest.current;
    if (!cur.enabled || !cur.templateId) {
      ac.current?.abort();
      setState(s => (s.busy ? { ...s, busy: false } : s));
      return;
    }
    setState(s => (s.busy ? s : { ...s, busy: true }));
    const timer = setTimeout(async () => {
      const c = latest.current;
      ac.current?.abort();
      const ctl = new AbortController();
      ac.current = ctl;
      const sent = c.version;
      const body: Record<string, unknown> = { templateId: c.templateId, slotSources: c.slotSources, values: c.values, shape: c.shape, longPx: c.longPx };
      if (c.definition !== undefined) body.definition = c.definition;
      if (c.overrides !== undefined) body.overrides = c.overrides;
      const r = await callApi('/api/admin/compound/preview', { ...jsonInit('POST', body), signal: ctl.signal });
      if (ctl.signal.aborted) return;
      if (r.unavailable) { setState(s => ({ ...s, busy: false, unavailable: true })); return; }
      if (!r.ok) { setState(s => ({ ...s, busy: false, unavailable: false, errors: errorLines(r.data) })); return; }
      setState({
        image: r.data.image ?? null, geometry: r.data.geometry ?? null,
        problems: (r.data.problems ?? []).map((p: any) => (typeof p === 'string' ? { code: 'bad_definition', message: p } : p)),
        errors: [], busy: false, unavailable: false, renderedVersion: sent, renderedShape: c.shape,
      });
    }, cur.delayMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => () => { ac.current?.abort(); }, []);
  return state;
}
