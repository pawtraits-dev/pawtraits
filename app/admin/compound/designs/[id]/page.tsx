'use client';

/**
 * Admin → Compound designs → a design (or "new"): template, slot pictures, example words, per-picture
 * adjustments, previews in both print shapes, and "Save and draw catalogue picture".
 * Data: /api/admin/compound/designs/<id>.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import PreviewPanel from '@/components/admin/compound/PreviewPanel';
import ValuesForm from '@/components/admin/compound/ValuesForm';
import { exampleValues, parseJson } from '@/components/admin/compound/json-edit';
import { MIGRATION_MESSAGE, callApi, errorLines, jsonInit } from '@/components/admin/compound/shared';
import type { ChoiceList, TemplateDefinition } from '@/lib/compound/types';

interface TemplateRow { id: string; name: string; status: string }

export default function DesignPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const isNew = id === 'new';
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [lists, setLists] = useState<ChoiceList[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [title, setTitle] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [definition, setDefinition] = useState<TemplateDefinition | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [overridesText, setOverridesText] = useState('{}');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [check, setCheck] = useState<{ busy: boolean; lines: string[] | null; error?: string[] }>({ busy: false, lines: null });
  const listsRef = useRef<ChoiceList[]>([]);
  const keepValues = useRef<Record<string, string> | null>(null);

  // Overview (templates, lists), then the design itself
  useEffect(() => {
    (async () => {
      const o = await callApi<any>('/api/admin/compound');
      if (o.unavailable) { setUnavailable(true); return; }
      if (!o.ok) { setLoadError(errorLines(o.data).join(' ')); return; }
      setTemplates(o.data.templates ?? []); setLists(o.data.choiceLists ?? []); listsRef.current = o.data.choiceLists ?? [];
      if (!isNew) {
        const d = await callApi<any>(`/api/admin/compound/designs/${id}`);
        if (d.unavailable) { setUnavailable(true); return; }
        if (!d.ok) { setLoadError(errorLines(d.data).join(' ')); return; }
        const c = d.data.compound ?? {};
        setTitle(d.data.title ?? ''); setTemplateId(c.templateId ?? ''); setSources(c.slotSources ?? []);
        keepValues.current = c.example ?? {};
        setValues(c.example ?? {});
        setOverridesText(c.overrides && Object.keys(c.overrides).length ? JSON.stringify(c.overrides, null, 2) : '{}');
      }
      setReady(true);
    })();
  }, [id, isNew]);

  // Load the chosen template's definition for slots and words
  useEffect(() => {
    if (!templateId) { setDefinition(null); return; }
    let live = true;
    (async () => {
      const t = await callApi<any>(`/api/admin/compound/templates/${templateId}`);
      if (!live) return;
      if (t.unavailable) { setUnavailable(true); return; }
      if (!t.ok) { setErrors(errorLines(t.data)); return; }
      const def: TemplateDefinition = t.data.definition;
      setDefinition(def);
      if (keepValues.current) keepValues.current = null; // saved example words stay as loaded
      else setValues(exampleValues(def, listsRef.current));
    })();
    return () => { live = false; };
  }, [templateId]);

  const slots = definition?.slots ?? [];
  const slotSources = slots.map((_, i) => (sources[i] ?? '').trim());
  const overrides = useMemo(() => parseJson(overridesText), [overridesText]);
  const complete = !!definition && slotSources.length > 0 && slotSources.every(Boolean) && overrides.ok;
  const shapes = (definition?.shapes?.length ? definition.shapes : ['2:3']) as ('2:3' | '3:4')[];

  const body = () => ({ title: title.trim(), templateId, slotSources, overrides: overrides.ok ? overrides.value : undefined, example: values });

  const save = async () => {
    setSaving(true); setErrors([]); setSaved(false);
    const r = await callApi<any>(isNew ? '/api/admin/compound/designs' : `/api/admin/compound/designs/${id}`, jsonInit(isNew ? 'POST' : 'PUT', body()));
    setSaving(false);
    if (r.unavailable) { setUnavailable(true); return; }
    if (!r.ok) { setErrors(errorLines(r.data)); return; }
    if (isNew) { router.push(`/admin/compound/designs/${r.data.id}?saved=1`); return; }
    setSaved(true);
  };
  useEffect(() => { if (!isNew && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('saved')) setSaved(true); }, [isNew]);

  const checkOptions = async () => {
    setCheck({ busy: true, lines: null });
    const r = await callApi<any>('/api/admin/compound/check-options', jsonInit('POST', { templateId, definition: undefined, slotSources, overrides: overrides.ok ? overrides.value : undefined, values }));
    if (r.unavailable) { setUnavailable(true); return; }
    if (!r.ok) { setCheck({ busy: false, lines: null, error: errorLines(r.data) }); return; }
    const lines: string[] = [];
    for (const f of r.data.failures ?? []) for (const p of f.problems ?? []) lines.push(`${f.variable}: ${f.option} — ${typeof p === 'string' ? p : p.message}`);
    setCheck({ busy: false, lines });
  };

  if (unavailable) return <p role="alert" className="p-4 text-sm text-red-700">{MIGRATION_MESSAGE}</p>;
  if (loadError) return <div className="p-4"><p role="alert" className="text-sm text-red-700">{loadError}</p><Link className="text-sm text-purple-700 underline" href="/admin/compound">Back to Compound designs</Link></div>;
  if (!ready) return <p className="flex items-center gap-2 p-4 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4">
      <div>
        <Link className="text-xs text-purple-700 underline" href="/admin/compound">Compound designs</Link>
        <h1 className="text-2xl font-bold text-gray-900">{isNew ? 'New design' : `Design: ${title}`}</h1>
      </div>

      <section className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-gray-700">Title
          <input value={title} onChange={e => setTitle(e.target.value)} className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm text-gray-900" />
        </label>
        <label className="block text-xs text-gray-700">Template
          <select value={templateId} onChange={e => { setTemplateId(e.target.value); setSources([]); }} className="mt-0.5 w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900">
            <option value="">Choose a template</option>
            {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      </section>

      {definition && (
        <>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-gray-900">Pictures</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {slots.map((s, i) => (
                <label key={s.id} className="block text-xs text-gray-700">{s.label}
                  <input value={sources[i] ?? ''} onChange={e => setSources(prev => { const n = slots.map((_, j) => prev[j] ?? ''); n[i] = e.target.value; return n; })}
                    className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 font-mono text-xs text-gray-900" />
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-500">Paste the id of a hidden catalogue design (Image Catalog &gt; Image Details).</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-gray-900">Example words</h2>
            <ValuesForm definition={definition} lists={lists} values={values} onChange={setValues} />
          </section>

          <section className="space-y-1">
            <h2 className="text-lg font-semibold text-gray-900">Adjust this picture only</h2>
            <textarea value={overridesText} onChange={e => setOverridesText(e.target.value)} rows={5} spellCheck={false} aria-label="Adjustments for this picture (JSON)"
              className="w-full rounded border border-gray-300 px-2 py-1 font-mono text-xs text-gray-900" />
            {!overrides.ok && <p role="alert" className="text-xs text-red-700">{overrides.error}</p>}
            <p className="text-xs text-gray-500">For example {'{"all": {"items": {"board": {"box": {"y": 0.70}}}}}'} moves the mugshot words down the board.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-gray-900">Preview</h2>
            {complete
              ? <PreviewPanel templateId={templateId} slotSources={slotSources} overrides={overrides.ok ? overrides.value : undefined} values={values} shapes={shapes} />
              : <p className="text-xs text-gray-600">Add a picture id for every slot to see a preview.</p>}
            <div className="space-y-1">
              <Button size="sm" variant="outline" disabled={!complete || check.busy} onClick={checkOptions}>{check.busy ? 'Checking…' : 'Check every option'}</Button>
              {check.error && <ul role="alert" className="list-disc pl-4 text-xs text-red-700">{check.error.map((e, i) => <li key={i}>{e}</li>)}</ul>}
              {check.lines && (check.lines.length === 0
                ? <p role="status" className="text-xs text-green-700">Every option fits.</p>
                : <ul className="list-disc pl-4 text-xs text-amber-800">{check.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>)}
            </div>
          </section>

          <section className="space-y-2">
            <Button disabled={saving || !complete || !title.trim()} onClick={save}>{saving ? 'Drawing…' : 'Save and draw catalogue picture'}</Button>
            {saved && <p role="status" className="text-sm text-green-700">Saved. It is hidden from the shop: show it in Image Catalog when you are happy.</p>}
            {errors.length > 0 && <ul role="alert" className="list-disc pl-4 text-xs text-red-700">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
          </section>
        </>
      )}
    </div>
  );
}
