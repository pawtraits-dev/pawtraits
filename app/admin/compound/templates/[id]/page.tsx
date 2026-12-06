'use client';

/**
 * Admin → Compound designs → a template: name, status, the layout as JSON with a live preview,
 * background tools, version history, and "Redraw all designs". Data: /api/admin/compound/templates/<id>.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import PreviewPanel from '@/components/admin/compound/PreviewPanel';
import ValuesForm from '@/components/admin/compound/ValuesForm';
import SlotPictures from '@/components/admin/compound/SlotPictures';
import BackgroundChooser from '@/components/admin/compound/BackgroundChooser';
import { exampleValues, parseJson, withBackground, withContentBox } from '@/components/admin/compound/json-edit';
import { MIGRATION_MESSAGE, callApi, errorLines, jsonInit } from '@/components/admin/compound/shared';
import type { ChoiceList, TemplateDefinition } from '@/lib/compound/types';

interface Loaded {
  template: { id: string; key: string; name: string; status: string; currentVersionId: string | null };
  definition: TemplateDefinition;
  version: number;
  versions: { id: string; version: number; notes: string | null; createdAt: string; createdBy: string | null }[];
  designs: { id: string; title: string }[];
}

const when = (s: string) => { const d = new Date(s); return isNaN(d.getTime()) ? s : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); };

export default function TemplatePage() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [lists, setLists] = useState<ChoiceList[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [status, setStatus] = useState('draft');
  const [text, setText] = useState('');
  const [notes, setNotes] = useState('');
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [sources, setSources] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [toolMsg, setToolMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [toolBusy, setToolBusy] = useState<string | null>(null);
  const [redraw, setRedraw] = useState<{ busy: boolean; text: string; ok: boolean } | null>(null);
  const valuesSet = useRef(false);

  const load = useCallback(async () => {
    const [t, o] = await Promise.all([callApi<any>(`/api/admin/compound/templates/${id}`), callApi<any>('/api/admin/compound')]);
    if (t.unavailable || o.unavailable) { setUnavailable(true); return; }
    if (!t.ok) { setLoadError(errorLines(t.data).join(' ')); return; }
    const l: Loaded = t.data;
    const cl: ChoiceList[] = o.ok ? (o.data.choiceLists ?? []) : [];
    setLoaded(l); setLists(cl);
    setName(l.template.name); setStatus(l.template.status);
    setText(JSON.stringify(l.definition, null, 2));
    if (!valuesSet.current) { valuesSet.current = true; setValues(exampleValues(l.definition, cl)); }
    // Slot pictures: borrow them from the first design that uses this template
    if (l.designs.length > 0) {
      const d = await callApi<any>(`/api/admin/compound/designs/${l.designs[0].id}`);
      if (d.ok && Array.isArray(d.data?.compound?.slotSources)) setSources(d.data.compound.slotSources);
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const parsed = useMemo(() => parseJson(text), [text]);
  const def = parsed.ok ? (parsed.value as TemplateDefinition) : (loaded?.definition ?? null);
  const slots = def && Array.isArray(def.slots) ? def.slots : [];
  const shapes = (def && Array.isArray(def.shapes) && def.shapes.length ? def.shapes : ['2:3']) as ('2:3' | '3:4')[];
  const slotSources = slots.map((_, i) => sources[i] ?? '');
  const bgNow = parsed.ok ? (parsed.value as any)?.layouts?.['2:3']?.background : null;
  const bgPublicId: string | null = bgNow && bgNow.kind === 'image' && typeof bgNow.publicId === 'string' && bgNow.publicId ? bgNow.publicId : null;
  const ready = slotSources.length > 0 && slotSources.every(s => s.trim() !== '');

  const save = async () => {
    if (!parsed.ok) return;
    setSaving(true); setServerErrors([]);
    const r = await callApi(`/api/admin/compound/templates/${id}`, jsonInit('PUT', { name: name.trim(), status, definition: parsed.value, notes: notes.trim() || undefined }));
    setSaving(false);
    if (r.unavailable) { setUnavailable(true); return; }
    if (!r.ok) { setServerErrors(errorLines(r.data)); return; }
    toast({ title: `Saved as version ${r.data.version}` });
    setNotes('');
    load();
  };

  /** Finds the paper edges of a background and writes them into the given definition text. */
  const findEdges = async (definitionText: string, publicId: string, okText = 'Paper edges found. Check the preview, then save.') => {
    setToolBusy('edges'); setToolMsg(null);
    const r = await callApi<any>('/api/admin/compound/detect-box', jsonInit('POST', { publicId }));
    setToolBusy(null);
    if (r.unavailable) { setUnavailable(true); return; }
    if (!r.ok || !r.data.box) { setToolMsg({ ok: false, text: errorLines(r.data).join(' ') }); return; }
    try { setText(withContentBox(definitionText, r.data.box)); setToolMsg({ ok: true, text: okText }); }
    catch (e) { setToolMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not set the paper edges' }); }
  };
  const chooseBackground = async (bg: { publicId: string; width: number; height: number }) => {
    let next: string;
    try { next = withBackground(text, bg); }
    catch (e) { setToolMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not set the background' }); return; }
    setText(next);
    await findEdges(next, bg.publicId, 'Background set and paper edges found. Check the preview, then save.');
  };
  const findEdgesNow = () => {
    const bg = parsed.ok ? (parsed.value as any)?.layouts?.['2:3']?.background : null;
    if (!bg || bg.kind !== 'image' || !bg.publicId) { setToolMsg({ ok: false, text: 'Use a background picture first.' }); return; }
    findEdges(text, bg.publicId);
  };

  const redrawAll = async () => {
    if (!loaded) return;
    const list = loaded.designs;
    if (!confirm(`Redraw ${list.length} design${list.length === 1 ? '' : 's'} with the saved version of this template?`)) return;
    setRedraw({ busy: true, text: `Redrawn 0 of ${list.length}`, ok: true });
    let n = 0;
    for (const d of list) {
      const g = await callApi<any>(`/api/admin/compound/designs/${d.id}`);
      if (!g.ok) { setRedraw({ busy: false, ok: false, text: `Redrawn ${n} of ${list.length}. Stopped at "${d.title}": ${errorLines(g.data).join(' ')}` }); return; }
      const c = g.data.compound;
      const body = { title: g.data.title ?? d.title, templateId: c.templateId, slotSources: c.slotSources, overrides: c.overrides, example: c.example };
      const p = await callApi<any>(`/api/admin/compound/designs/${d.id}`, jsonInit('PUT', body));
      if (!p.ok) { setRedraw({ busy: false, ok: false, text: `Redrawn ${n} of ${list.length}. Stopped at "${d.title}": ${errorLines(p.data).join(' ')}` }); return; }
      n++;
      setRedraw({ busy: true, ok: true, text: `Redrawn ${n} of ${list.length}` });
    }
    setRedraw({ busy: false, ok: true, text: `Redrawn ${n} of ${list.length}` });
  };

  if (unavailable) return <p role="alert" className="p-4 text-sm text-red-700">{MIGRATION_MESSAGE}</p>;
  if (loadError) return <div className="p-4"><p role="alert" className="text-sm text-red-700">{loadError}</p><Link className="text-sm text-purple-700 underline" href="/admin/compound">Back to Compound designs</Link></div>;
  if (!loaded || !def) return <p className="flex items-center gap-2 p-4 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4">
      <div>
        <Link className="text-xs text-purple-700 underline" href="/admin/compound">Compound designs</Link>
        <h1 className="text-2xl font-bold text-gray-900">Template: {loaded.template.name}</h1>
        <p className="text-xs text-gray-500">Key {loaded.template.key} · version {loaded.version}</p>
      </div>

      <section className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-gray-700">Name
          <input value={name} onChange={e => setName(e.target.value)} className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm text-gray-900" />
        </label>
        <label className="block text-xs text-gray-700">Status
          <select value={status} onChange={e => setStatus(e.target.value)} className="mt-0.5 w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900">
            <option value="draft">Draft</option><option value="live">Live</option><option value="retired">Retired</option>
          </select>
          <span className="mt-0.5 block text-xs text-gray-500">Live: customers can make it once the switch is on.</span>
        </label>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Layout</h2>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={22} spellCheck={false} aria-label="Template definition (JSON)"
          className="w-full rounded border border-gray-300 px-2 py-1 font-mono text-xs text-gray-900" />
        {!parsed.ok && <p role="alert" className="text-xs text-red-700">{parsed.error}</p>}
        {serverErrors.length > 0 && <ul role="alert" className="list-disc pl-4 text-xs text-red-700">{serverErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
        <div className="flex flex-wrap items-end gap-2">
          <label className="block text-xs text-gray-700">Notes
            <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="What changed" className="mt-0.5 w-72 rounded border border-gray-300 px-2 py-1 text-sm text-gray-900" />
          </label>
          <Button size="sm" disabled={saving || !parsed.ok} onClick={save}>{saving ? 'Saving…' : 'Save as new version'}</Button>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Background tools</h2>
        <BackgroundChooser publicId={bgPublicId} onChoose={chooseBackground} onFindEdges={findEdgesNow} busy={toolBusy} />
        {toolMsg && <p role={toolMsg.ok ? 'status' : 'alert'} className={`text-xs ${toolMsg.ok ? 'text-green-700' : 'text-red-700'}`}>{toolMsg.text}</p>}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-gray-900">Preview</h2>
        <p className="text-xs text-gray-500">Pictures used for the preview (borrowed from the first design that uses this template; choose others to try).</p>
        <SlotPictures slots={slots} sources={sources} onChange={setSources} />
        <ValuesForm definition={def} lists={lists} values={values} onChange={setValues} />
        {ready
          ? <PreviewPanel templateId={id} definition={parsed.ok ? parsed.value : undefined} slotSources={slotSources} values={values} shapes={shapes} />
          : <p className="text-xs text-gray-600">Choose a picture for every pet to see a preview.</p>}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Version history</h2>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-gray-500"><tr><th className="py-1">Version</th><th>Date</th><th>By</th><th>Notes</th></tr></thead>
          <tbody>{loaded.versions.map(v => <tr key={v.id} className="border-t border-gray-100"><td className="py-1">{v.version}</td><td>{when(v.createdAt)}</td><td>{v.createdBy ?? ''}</td><td>{v.notes ?? ''}</td></tr>)}</tbody>
        </table>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Designs using this template</h2>
        {loaded.designs.length === 0 ? <p className="text-sm text-gray-600">None yet.</p> : (
          <>
            <ul className="list-disc pl-5 text-sm">{loaded.designs.map(d => <li key={d.id}><Link className="text-purple-700 underline" href={`/admin/compound/designs/${d.id}`}>{d.title}</Link></li>)}</ul>
            <Button size="sm" variant="outline" disabled={redraw?.busy} onClick={redrawAll}>Redraw all designs</Button>
            {redraw && <p role={redraw.ok ? 'status' : 'alert'} className={`text-xs ${redraw.ok ? 'text-gray-700' : 'text-red-700'}`}>{redraw.text}</p>}
          </>
        )}
      </section>
    </div>
  );
}
