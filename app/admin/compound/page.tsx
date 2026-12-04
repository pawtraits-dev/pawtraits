'use client';

/**
 * Admin → Compound designs: the customer switch, designs, templates and choice lists.
 * Data: /api/admin/compound (and its sub-routes); the switch uses /api/admin/settings/app.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { MIGRATION_MESSAGE, callApi, errorLines, jsonInit } from '@/components/admin/compound/shared';

interface TemplateRow { id: string; key: string; name: string; status: string; version: number; designs: number }
interface ListRow { key: string; label: string; options: string[]; maxLength: number }
interface DesignRow { id: string; title: string; templateId: string; templateName: string; isPublic: boolean; thumbUrl: string | null }
interface Overview { enabled: boolean; templates: TemplateRow[]; choiceLists: ListRow[]; designs: DesignRow[] }

const STATUS: Record<string, string> = { draft: 'Draft', live: 'Live', retired: 'Retired' };

function ListCard({ list, isNew, onSaved }: { list: ListRow; isNew?: boolean; onSaved: () => void }) {
  const { toast } = useToast();
  const [key, setKey] = useState(list.key);
  const [label, setLabel] = useState(list.label);
  const [max, setMax] = useState(String(list.maxLength));
  const [text, setText] = useState(list.options.join('\n'));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const save = async () => {
    setBusy(true); setErrors([]);
    const options = text.split('\n').map(s => s.trim()).filter(Boolean);
    const r = await callApi('/api/admin/compound/choice-lists', jsonInit('PUT', { key: key.trim(), label: label.trim(), options, maxLength: Number(max) }));
    setBusy(false);
    if (r.unavailable) { setErrors([MIGRATION_MESSAGE]); return; }
    if (!r.ok) { setErrors(errorLines(r.data)); return; }
    toast({ title: `Saved ${label.trim() || key.trim()}` });
    if (isNew) { setKey(''); setLabel(''); setMax('30'); setText(''); }
    onSaved();
  };
  return (
    <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-xs text-gray-700">Name
          <input value={label} onChange={e => setLabel(e.target.value)} className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm text-gray-900" />
        </label>
        <label className="block text-xs text-gray-700">Key{isNew ? ' (letters, numbers and underscores)' : ''}
          <input value={key} readOnly={!isNew} onChange={e => setKey(e.target.value)}
            className={`mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm text-gray-900 ${isNew ? '' : 'bg-gray-50'}`} />
        </label>
        <label className="block text-xs text-gray-700">Longest option (letters)
          <input type="number" min={1} value={max} onChange={e => setMax(e.target.value)} className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm text-gray-900" />
        </label>
      </div>
      <label className="block text-xs text-gray-700">Options, one per line
        <textarea value={text} onChange={e => setText(e.target.value)} rows={Math.min(12, Math.max(4, text.split('\n').length + 1))}
          className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm text-gray-900" />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy || !key.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
      </div>
      {errors.length > 0 && <ul role="alert" className="list-disc pl-4 text-xs text-red-700">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
    </div>
  );
}

export default function CompoundAdminPage() {
  const { toast } = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await callApi<any>('/api/admin/compound');
    if (r.unavailable) { setUnavailable(true); return; }
    if (!r.ok) { setError(errorLines(r.data).join(' ')); return; }
    setUnavailable(false); setError(null); setData(r.data);
  }, []);
  useEffect(() => { load(); }, [load]);

  const setSwitch = async (value: boolean) => {
    setBusy('switch');
    const r = await callApi('/api/admin/settings/app', jsonInit('PATCH', { key: 'compound_designs_enabled', value }));
    setBusy(null);
    if (!r.ok) { toast({ title: 'Could not change the switch', description: errorLines(r.data).join(' '), variant: 'destructive' }); return; }
    setData(d => (d ? { ...d, enabled: value } : d));
    toast({ title: value ? 'Compound designs are on for customers' : 'Compound designs are off for customers' });
  };

  const addStarters = async () => {
    setBusy('starters');
    const r = await callApi('/api/admin/compound/templates', jsonInit('POST', { starter: true }));
    setBusy(null);
    if (r.unavailable) { setUnavailable(true); return; }
    if (!r.ok) { toast({ title: 'Could not add the starter templates', description: errorLines(r.data).join(' '), variant: 'destructive' }); return; }
    const added: string[] = r.data.added ?? [];
    toast({ title: added.length ? `Added: ${added.join(', ')}` : 'All starter templates are already here.' });
    load();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Compound designs</h1>
        <p className="text-sm text-gray-600">Pictures that combine a painting of the customer&apos;s pet with words they choose (Mugshot, Wanted poster).</p>
      </div>

      {unavailable && <p role="alert" className="text-sm text-red-700">{MIGRATION_MESSAGE}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!data && !unavailable && !error && <p className="flex items-center gap-2 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}

      {data && !unavailable && (
        <>
          <div className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-3">
            <Switch checked={data.enabled} disabled={busy === 'switch'} onCheckedChange={setSwitch} aria-label="Customers can make compound designs" />
            <div>
              <div className="text-sm font-medium text-gray-900">Customers can make compound designs</div>
              <div className="text-xs text-gray-600">Off: customers can&apos;t make these pictures. You can still build and preview designs here.</div>
            </div>
          </div>

          <Tabs defaultValue="designs">
            <TabsList>
              <TabsTrigger value="designs">Designs</TabsTrigger>
              <TabsTrigger value="templates">Templates</TabsTrigger>
              <TabsTrigger value="lists">Choice lists</TabsTrigger>
            </TabsList>

            <TabsContent value="designs" className="space-y-3">
              <div className="flex justify-end"><Button asChild size="sm"><Link href="/admin/compound/designs/new">New design</Link></Button></div>
              {data.designs.length === 0 ? <p className="text-sm text-gray-600">No designs yet. Press New design to make the first one.</p> : (
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-gray-500"><tr><th className="py-1">Picture</th><th>Title</th><th>Template</th><th>In the shop</th><th /></tr></thead>
                  <tbody>
                    {data.designs.map(d => (
                      <tr key={d.id} className="border-t border-gray-100">
                        <td className="py-1">{d.thumbUrl
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={d.thumbUrl} alt={d.title} className="h-16 w-11 rounded border border-gray-200 object-cover" />
                          : <div className="h-16 w-11 rounded bg-gray-100" />}</td>
                        <td>{d.title}</td><td>{d.templateName}</td><td>{d.isPublic ? 'Yes' : 'No'}</td>
                        <td><Link className="text-purple-700 underline" href={`/admin/compound/designs/${d.id}`}>Edit</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-xs text-gray-600">Show or hide a design in Image Catalog.</p>
            </TabsContent>

            <TabsContent value="templates" className="space-y-3">
              <div className="flex justify-end"><Button size="sm" disabled={busy === 'starters'} onClick={addStarters}>{busy === 'starters' ? 'Adding…' : 'Add starter templates'}</Button></div>
              {data.templates.length === 0 ? <p className="text-sm text-gray-600">No templates yet. Press Add starter templates to begin.</p> : (
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-gray-500"><tr><th className="py-1">Name</th><th>Key</th><th>Status</th><th>Version</th><th>Designs</th><th /></tr></thead>
                  <tbody>
                    {data.templates.map(t => (
                      <tr key={t.id} className="border-t border-gray-100">
                        <td className="py-1">{t.name}</td><td className="font-mono text-xs">{t.key}</td><td>{STATUS[t.status] ?? t.status}</td><td>{t.version}</td><td>{t.designs}</td>
                        <td><Link className="text-purple-700 underline" href={`/admin/compound/templates/${t.id}`}>Edit</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </TabsContent>

            <TabsContent value="lists" className="space-y-3">
              {data.choiceLists.map(l => <ListCard key={l.key} list={l} onSaved={load} />)}
              <ListCard key="new" isNew list={{ key: '', label: '', options: [], maxLength: 30 }} onSaved={load} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
