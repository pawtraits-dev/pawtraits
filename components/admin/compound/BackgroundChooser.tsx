'use client';

/** Admin → Compound designs → a template: shows the background, lets Steve choose or upload one, and re-find the paper edges. */
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { callApi, errorLines } from '@/components/admin/compound/shared';
import { fileForSaving } from '@/lib/catalog/upload-files';
import type { BackgroundCard } from '@/lib/compound/picture-types';

interface Bg { publicId: string; width: number; height: number }
interface Props { publicId: string | null; onChoose: (bg: Bg) => void; onFindEdges: () => void; busy?: string | null }

export default function BackgroundChooser({ publicId, onChoose, onFindEdges, busy }: Props) {
  const [thumbBase, setThumbBase] = useState('');
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<BackgroundCard[] | null>(null);
  const [listError, setListError] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const loadList = async () => {
    const r = await callApi<any>('/api/admin/compound/backgrounds');
    if (!r.ok) { setListError(errorLines(r.data)); setList([]); return; }
    setListError([]); setList(r.data.backgrounds ?? []); setThumbBase(r.data.thumbBase ?? '');
  };
  // Load once on show so the current background has a thumbnail; reload each time the grid opens
  useEffect(() => { if (publicId && !thumbBase) loadList(); }, [publicId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) { setList(null); loadList(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true); setUploadError(null);
    try {
      const small = await fileForSaving(file);
      const fd = new FormData(); fd.append('file', small);
      const r = await callApi<any>('/api/admin/compound/assets', { method: 'POST', body: fd });
      if (!r.ok) { setUploadError(errorLines(r.data).join(' ')); return; }
      onChoose({ publicId: r.data.publicId, width: r.data.width, height: r.data.height });
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : 'Could not upload the picture');
    } finally { setUploading(false); }
  };

  return (
    <div className="space-y-2">
      <div className="flex h-40 w-40 items-center justify-center overflow-hidden rounded bg-gray-100 text-xs text-gray-500">
        {publicId && thumbBase ? <img src={thumbBase + publicId} alt="Current background" className="h-full w-full object-cover" /> : publicId ? 'Loading…' : 'No background picture yet'}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Choose background</Button>
        <label className="inline-flex cursor-pointer items-center rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50">
          Upload a new background
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; upload(f); }} />
        </label>
        <Button type="button" size="sm" variant="outline" disabled={!publicId || busy === 'edges'} onClick={onFindEdges}>{busy === 'edges' ? 'Looking…' : 'Find the paper edges'}</Button>
        {(uploading || busy === 'edges') && <Loader2 className="h-4 w-4 animate-spin" />}
      </div>
      {uploadError && <p role="alert" className="text-xs text-red-700">{uploadError}</p>}

      <Dialog open={open} onOpenChange={o => { if (!o) setOpen(false); }}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Choose a background</DialogTitle></DialogHeader>
          {listError.length > 0 && <ul role="alert" className="list-disc pl-4 text-xs text-red-700">{listError.map((e, i) => <li key={i}>{e}</li>)}</ul>}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {list === null && <p className="col-span-full text-sm italic text-gray-500">Loading…</p>}
            {list !== null && list.length === 0 && listError.length === 0 && <p className="col-span-full text-sm text-gray-500">No backgrounds uploaded yet.</p>}
            {(list ?? []).map(b => (
              <button key={b.publicId} type="button" title={`${b.width} × ${b.height} pixels`}
                onClick={() => { setOpen(false); onChoose({ publicId: b.publicId, width: b.width, height: b.height }); }}
                className={`overflow-hidden rounded-lg border-2 text-left hover:border-purple-400 ${b.publicId === publicId ? 'border-purple-600' : 'border-transparent'}`}>
                <div className="aspect-square bg-gray-100">{b.thumbUrl && <img src={b.thumbUrl} alt="" className="h-full w-full object-cover" />}</div>
                <p className="p-1 text-[11px] text-gray-600">{b.width} × {b.height} pixels</p>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
