'use client';

/**
 * Admin → Compound designs: choose one catalogue picture from a searchable grid of thumbnails.
 * Modelled on the "Run a batch" picker (components/admin/VariationRunDialog.tsx), but a single choice.
 */
import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { callApi, errorLines } from '@/components/admin/compound/shared';
import type { Animal, PictureCard, Show } from '@/lib/compound/picture-types';

export default function PicturePicker({ open, title, onClose, onChoose }: { open: boolean; title: string; onClose: () => void; onChoose: (card: PictureCard) => void }) {
  const [q, setQ] = useState('');
  const [animal, setAnimal] = useState<Animal>('');
  const [show, setShow] = useState<Show>('all');
  const [results, setResults] = useState<PictureCard[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string[]>([]);
  const ticket = useRef(0);

  const fetchPage = async (p: number): Promise<void> => {
    const mine = ++ticket.current;
    const r = await callApi<any>(`/api/admin/compound/pictures?q=${encodeURIComponent(q)}&show=${show}&animal=${animal}&page=${p}`);
    if (mine !== ticket.current) return;
    if (!r.ok) { setError(errorLines(r.data)); if (p === 0) { setResults([]); setTotal(0); } return; }
    setError([]);
    const rows: PictureCard[] = r.data.pictures ?? [];
    setTotal(r.data.total ?? rows.length);
    setPage(p);
    setResults(prev => (p === 0 ? rows : [...prev, ...rows.filter(x => !prev.some(y => y.id === x.id))]));
  };

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      setLoading(true);
      try { await fetchPage(0); } finally { setLoading(false); }
    }, 250);
    return () => clearTimeout(t);
  }, [open, q, show, animal]); // eslint-disable-line react-hooks/exhaustive-deps

  const more = async () => { setLoading(true); try { await fetchPage(page + 1); } finally { setLoading(false); } };
  const remaining = Math.max(0, total - results.length);

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search designs by title, breed or prompt" className="pl-10 text-sm" />
          </div>
          <select value={animal} onChange={e => setAnimal(e.target.value as Animal)} aria-label="Dogs or cats" className="rounded-md border border-gray-300 px-2 py-2 text-sm">
            <option value="">Dogs and cats</option>
            <option value="dog">Dogs only</option>
            <option value="cat">Cats only</option>
          </select>
          <select value={show} onChange={e => setShow(e.target.value as Show)} aria-label="Hidden designs" className="rounded-md border border-gray-300 px-2 py-2 text-sm">
            <option value="all">Include hidden</option>
            <option value="shown">Exclude hidden</option>
            <option value="hidden">Hidden only</option>
          </select>
          <span className="text-xs tabular-nums text-gray-500">{results.length} of {total}</span>
        </div>
        {error.length > 0 && <ul role="alert" className="list-disc pl-4 text-xs text-red-700">{error.map((e, i) => <li key={i}>{e}</li>)}</ul>}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
          {loading && results.length === 0 && <p className="col-span-full text-sm italic text-gray-500">Loading…</p>}
          {results.map(r => (
            <button key={r.id} type="button" title={r.title} onClick={() => { onChoose(r); onClose(); }}
              className="relative overflow-hidden rounded-lg border-2 border-transparent text-left hover:border-purple-400">
              <div className="aspect-square bg-gray-100">{r.thumbUrl && <img src={r.thumbUrl} alt="" className="h-full w-full object-cover" />}</div>
              <p className="line-clamp-2 p-1 text-[11px] leading-tight">{r.title}</p>
              {r.pets > 1 && <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">{r.pets} pets</span>}
              {!r.isPublic && <span className="absolute right-1 top-1 rounded bg-amber-500 px-1 text-[10px] text-white">Hidden</span>}
            </button>
          ))}
          {remaining > 0 && results.length > 0 && (
            <button type="button" onClick={more} disabled={loading} className="col-span-full rounded-lg border border-gray-300 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
              {loading ? 'Loading…' : `Load more (${remaining} more)`}
            </button>
          )}
          {!loading && results.length === 0 && error.length === 0 && <p className="col-span-full text-sm text-gray-500">No designs found.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
