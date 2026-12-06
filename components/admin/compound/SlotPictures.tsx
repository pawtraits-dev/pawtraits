'use client';

/** Admin → Compound designs: one tile per pet slot showing its picture, with "Choose picture". */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import PicturePicker from '@/components/admin/compound/PicturePicker';
import { callApi } from '@/components/admin/compound/shared';
import type { PictureCard } from '@/lib/compound/picture-types';

interface Props { slots: { id: string; label: string; pets?: string[] }[]; sources: string[]; onChange: (sources: string[]) => void }

export default function SlotPictures({ slots, sources, onChange }: Props) {
  const [cards, setCards] = useState<Record<string, PictureCard | null>>({});
  const [picking, setPicking] = useState<number | null>(null);
  const asked = useRef<Set<string>>(new Set());

  const wanted = slots.map((_, i) => (sources[i] ?? '').trim());
  const key = wanted.filter(Boolean).join(',');
  useEffect(() => {
    const missing = Array.from(new Set(key.split(',').filter(Boolean))).filter(id => !(id in cards) && !asked.current.has(id));
    if (missing.length === 0) return;
    missing.forEach(id => asked.current.add(id));
    let live = true;
    (async () => {
      const r = await callApi<any>(`/api/admin/compound/pictures?ids=${missing.map(encodeURIComponent).join(',')}`);
      if (!live) return;
      if (!r.ok) { missing.forEach(id => asked.current.delete(id)); return; }
      const got: Array<PictureCard | null> = r.data.pictures ?? [];
      setCards(prev => { const n = { ...prev }; missing.forEach((id, j) => { n[id] = got[j] ?? null; }); return n; });
    })();
    return () => { live = false; missing.forEach(id => asked.current.delete(id)); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (i: number, card: PictureCard) => {
    setCards(prev => ({ ...prev, [card.id]: card }));
    onChange(slots.map((_, j) => (j === i ? card.id : sources[j] ?? '')));
  };

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {slots.map((s, i) => {
          const id = wanted[i];
          const known = id in cards;
          const card = known ? cards[id] : null;
          const m = Array.isArray(s.pets) && s.pets.length > 1 ? s.pets.length : 1;
          const n = card?.pets;
          return (
            <div key={s.id} className="space-y-1.5 rounded border border-gray-200 p-2">
              <h3 className="text-sm font-medium text-gray-900">{s.label}</h3>
              {m > 1 && <p className="text-xs text-gray-500">Holds: {(s.pets ?? []).join(', ')}</p>}
              <div className="flex h-32 w-32 items-center justify-center overflow-hidden rounded bg-gray-100 text-xs text-gray-500">
                {card?.thumbUrl ? <img src={card.thumbUrl} alt={card.title} className="h-full w-full object-cover" /> : !id ? 'No picture yet' : known ? '' : 'Loading…'}
              </div>
              {card && <p className="text-xs text-gray-700">{card.title}{card.breed ? ` · ${card.breed}` : ''}</p>}
              {card && typeof n === 'number' && n !== m && (
                <p role="status" className="text-xs text-amber-700">{`This picture has ${n} ${n === 1 ? 'pet' : 'pets'}, but this slot needs ${m}. Choose a picture with ${m} ${m === 1 ? 'pet' : 'pets'}.`}</p>
              )}
              {id && known && !card && <p role="alert" className="text-xs text-red-700">This picture was not found. Choose another.</p>}
              <Button type="button" size="sm" variant="outline" onClick={() => setPicking(i)}>Choose picture</Button>
            </div>
          );
        })}
      </div>
      <PicturePicker open={picking !== null} title={`Choose the picture for "${picking !== null ? slots[picking]?.label ?? '' : ''}"`}
        onClose={() => setPicking(null)} onChoose={card => { if (picking !== null) choose(picking, card); }} />
    </>
  );
}
