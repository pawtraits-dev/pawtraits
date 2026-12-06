'use client';

/**
 * Admin → Compound designs → a design (or "new"): template, slot pictures, example words, the visual layout
 * editor for this design's own adjustments, and "Save and draw catalogue picture".
 * Data: /api/admin/compound/designs/<id>.
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { canShowInShop } from '@/lib/compound/admin-rules';
import LayoutEditor from '@/components/admin/compound/editor/LayoutEditor';
import { useEditHistory } from '@/components/admin/compound/editor/useEditHistory';
import AdvancedJson from '@/components/admin/compound/AdvancedJson';
import ValuesForm from '@/components/admin/compound/ValuesForm';
import SlotPictures from '@/components/admin/compound/SlotPictures';
import { exampleValues } from '@/components/admin/compound/json-edit';
import { MIGRATION_MESSAGE, callApi, errorLines, jsonInit } from '@/components/admin/compound/shared';
import type { Overrides } from '@/lib/compound/edit';
import type { ChoiceList, TemplateDefinition } from '@/lib/compound/types';

interface TemplateRow { id: string; name: string; status: string }
interface Saved { title: string; templateId: string; sources: string; values: string; overrides: string }

export default function DesignPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useToast();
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
  const ed = useEditHistory();
  const [savedOverrides, setSavedOverrides] = useState('{}');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [baked, setBaked] = useState(false);
  const [savedAs, setSavedAs] = useState<Saved | null>(null);
  const [toggling, setToggling] = useState(false);
  const [showError, setShowError] = useState<string | null>(null);
  const [check, setCheck] = useState<{ busy: boolean; lines: string[] | null; error?: string[] }>({ busy: false, lines: null });
  const listsRef = useRef<ChoiceList[]>([]);
  const keepValues = useRef<Record<string, string> | null>(null);
  const keepOverrides = useRef<Overrides | null>(null);

  // Overview (templates, lists), then the design itself
  useEffect(() => {
    (async () => {
      const o = await callApi<any>('/api/admin/compound');
      if (o.unavailable) { setUnavailable(true); return; }
      if (!o.ok) { setLoadError(errorLines(o.data).join(' ')); return; }
      setEnabled(o.data.enabled === true);
      setTemplates(o.data.templates ?? []); setLists(o.data.choiceLists ?? []); listsRef.current = o.data.choiceLists ?? [];
      if (!isNew) {
        const d = await callApi<any>(`/api/admin/compound/designs/${id}`);
        if (d.unavailable) { setUnavailable(true); return; }
        if (!d.ok) { setLoadError(errorLines(d.data).join(' ')); return; }
        const c = d.data.compound ?? {};
        setTitle(d.data.title ?? ''); setTemplateId(c.templateId ?? ''); setSources(c.slotSources ?? []);
        keepValues.current = c.example ?? {};
        setValues(c.example ?? {});
        setIsPublic(d.data.isPublic === true);
        setBaked(!!c.baked && Object.values(c.baked.renders ?? {}).some(Boolean));
        setSavedAs({ title: (d.data.title ?? '').trim(), templateId: c.templateId ?? '', sources: JSON.stringify(c.slotSources ?? []), values: JSON.stringify(c.example ?? {}), overrides: '' });
        keepOverrides.current = (c.overrides && typeof c.overrides === 'object' ? c.overrides : {}) as Overrides;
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
      const ov: Overrides = keepOverrides.current ?? {};
      keepOverrides.current = null; // a saved design's adjustments load once; a template change starts clean
      ed.reset({ mode: 'design', definition: def, overrides: ov });
      setSavedOverrides(JSON.stringify(ov));
      if (keepValues.current) keepValues.current = null; // saved example words stay as loaded
      else setValues(exampleValues(def, listsRef.current));
    })();
    return () => { live = false; };
  }, [templateId, ed.reset]);

  const slots = definition?.slots ?? [];
  const slotSources = slots.map((_, i) => (sources[i] ?? '').trim());
  const doc = ed.doc;
  const overrides = doc?.overrides ?? {};
  const complete = !!definition && !!doc && slotSources.length > 0 && slotSources.every(Boolean);
  const unsaved = !!doc && JSON.stringify(doc.overrides) !== savedOverrides;

  // Anything differing from what was last saved (the saved overrides are tracked by savedOverrides)
  const edited = !!savedAs && (title.trim() !== savedAs.title || templateId !== savedAs.templateId
    || JSON.stringify(slotSources) !== savedAs.sources || JSON.stringify(values) !== savedAs.values);
  const templateStatus = templates.find(t => t.id === templateId)?.status;
  const verdict = canShowInShop({ shown: true, enabled, templateStatus, baked });
  const dirty = unsaved || edited;
  const showReason = isNew ? 'Save first.' : dirty ? 'Save first.' : !isPublic && !verdict.ok ? verdict.message : null;

  const setShown = async (shown: boolean) => {
    setToggling(true); setShowError(null);
    const r = await callApi<any>(`/api/admin/compound/designs/${id}/visibility`, jsonInit('PUT', { shown }));
    setToggling(false);
    if (r.unavailable) { setUnavailable(true); return; }
    if (!r.ok) { setShowError(errorLines(r.data).join(' ')); return; }
    setIsPublic(shown);
    toast({ title: shown ? 'Shown in the shop.' : 'Hidden from the shop.' });
  };

  const body = () => ({ title: title.trim(), templateId, slotSources, overrides, example: values });

  const save = async () => {
    setSaving(true); setErrors([]); setSaved(false);
    const r = await callApi<any>(isNew ? '/api/admin/compound/designs' : `/api/admin/compound/designs/${id}`, jsonInit(isNew ? 'POST' : 'PUT', body()));
    setSaving(false);
    if (r.unavailable) { setUnavailable(true); return; }
    if (!r.ok) { setErrors(errorLines(r.data)); return; }
    if (isNew) { router.push(`/admin/compound/designs/${r.data.id}?saved=1`); return; }
    setSaved(true); setSavedOverrides(JSON.stringify(overrides)); setBaked(true);
    setSavedAs({ title: title.trim(), templateId, sources: JSON.stringify(slotSources), values: JSON.stringify(values), overrides: '' });
  };
  useEffect(() => { if (!isNew && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('saved')) setSaved(true); }, [isNew]);

  const checkOptions = async () => {
    setCheck({ busy: true, lines: null });
    const r = await callApi<any>('/api/admin/compound/check-options', jsonInit('POST', { templateId, definition: undefined, slotSources, overrides, values }));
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
            <SlotPictures slots={slots} sources={sources} onChange={setSources} />
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-gray-900">Example words</h2>
            <ValuesForm definition={definition} lists={lists} values={values} onChange={setValues} />
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-gray-900">Layout for this design</h2>
            <p className="text-xs text-gray-500">Select a piece and use the arrow keys or the arrow buttons to move it. Changes here apply to this design only. To change every design, edit the template.</p>
            {complete
              ? <LayoutEditor mode="design" templateId={templateId} history={ed} slotSources={slotSources} values={values} choiceListKeys={lists.map(l => l.key)} />
              : <p className="text-xs text-gray-600">Choose a picture for every pet to see the preview and edit the layout.</p>}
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
            {unsaved && <p role="status" className="text-xs text-amber-700">Changes not saved yet</p>}
            {saved && <p role="status" className="text-sm text-green-700">Saved.{!isPublic && ' Turn on Show in shop when you are happy.'}</p>}
            {(
              <div className="space-y-1 pt-1">
                <label className="flex items-center gap-2 text-sm text-gray-900">
                  <Switch checked={isPublic} disabled={toggling || isNew || dirty || (!isPublic && !verdict.ok)} onCheckedChange={setShown} aria-label="Show in shop" />
                  Show in shop
                </label>
                {showReason && <p className="text-xs text-gray-500">{showReason}</p>}
                {showError && <p role="alert" className="text-xs text-red-700">{showError}</p>}
              </div>
            )}
            {errors.length > 0 && <ul role="alert" className="list-disc pl-4 text-xs text-red-700">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
          </section>
          {doc && <AdvancedJson value={doc.overrides} requireObject ariaLabel="Adjustments for this design (JSON)" onUse={v => ed.apply({ ...doc, overrides: v as Overrides })} />}
        </>
      )}
    </div>
  );
}
