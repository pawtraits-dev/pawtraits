'use client';

/** Compound designs editor: the big preview with an outline round every piece. Click or tap selects; no dragging. */
import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { hitTest } from '@/lib/compound/edit-geometry';
import type { EditorGeometry } from '@/lib/compound/layout';
import { pointerToCanvas } from './ui-logic';

interface Props {
  image: string | null; geometry: EditorGeometry | null; selectedId: string | null; problemIds: string[]; showPaper: boolean; busy: boolean;
  onSelect(id: string | null): void; onKeyDown(e: React.KeyboardEvent<HTMLDivElement>): void; focusKey: number;
  /** width ÷ height of the picture being edited (default 2/3) */
  aspect?: number;
}

export default function EditorCanvas({ image, geometry, selectedId, problemIds, showPaper, busy, onSelect, onKeyDown, focusKey, aspect = 2 / 3 }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focusKey > 0) wrap.current?.focus({ preventScroll: true }); }, [focusKey]);

  const rect = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x, y: r.y, width: r.w, height: r.h });
  const ids = geometry ? Object.keys(geometry.places) : [];
  const covers = (id: string) => {
    const p = geometry!.places[id];
    return p.kind === 'picture' && p.rect.x <= 1 && p.rect.y <= 1 && p.rect.w >= geometry!.canvas.width - 2 && p.rect.h >= geometry!.canvas.height - 2;
  };
  const drawn = ids.filter(id => id !== selectedId && !problemIds.includes(id) && !covers(id));
  const flagged = ids.filter(id => id !== selectedId && problemIds.includes(id) && !covers(id));

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!geometry) return;
    const b = e.currentTarget.getBoundingClientRect();
    const pt = pointerToCanvas(e.clientX, e.clientY, b, geometry.canvas);
    onSelect(pt ? hitTest(geometry, pt.x, pt.y) : null);
  };

  return (
    <div
      ref={wrap} tabIndex={0} role="application"
      aria-label="Layout preview. Select a piece, then use the arrow keys to move it."
      onKeyDown={onKeyDown}
      className="relative inline-block max-w-full rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-600 focus-visible:ring-offset-2"
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="Preview" draggable={false} className="block max-h-[75vh] w-auto max-w-full select-none rounded border border-gray-200" />
      ) : (
        <div style={{ aspectRatio: String(aspect) }} className={`flex ${aspect > 1 ? 'w-full max-w-3xl' : 'h-[60vh]'} max-h-[75vh] items-center justify-center rounded bg-gray-100 text-sm text-gray-500`}>Drawing…</div>
      )}
      {busy && <Loader2 role="status" aria-label="Drawing" className="absolute right-2 top-2 h-5 w-5 animate-spin text-purple-700" />}
      {geometry && image && (
        <svg
          className="absolute inset-0 h-full w-full touch-manipulation" viewBox={`0 0 ${geometry.canvas.width} ${geometry.canvas.height}`}
          preserveAspectRatio="none" onPointerDown={onPointerDown} aria-hidden="true"
        >
          <rect {...rect(geometry.safe)} fill="none" stroke="#2563eb" strokeWidth={1.5} strokeDasharray="8 6" vectorEffect="non-scaling-stroke" />
          {showPaper && <rect {...rect(geometry.content)} fill="none" stroke="#16a34a" strokeWidth={1.5} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />}
          {drawn.map(id => (
            <rect key={id} {...rect(geometry.places[id].rect)} fill="none" stroke="#6b7280" strokeWidth={1} strokeDasharray="4 4" opacity={0.8} vectorEffect="non-scaling-stroke" />
          ))}
          {flagged.map(id => (
            <rect key={id} {...rect(geometry.places[id].rect)} fill="none" stroke="#d97706" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          ))}
          {selectedId && geometry.places[selectedId] && (
            <rect {...rect(geometry.places[selectedId].rect)} fill="none" stroke="#7c3aed" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          )}
        </svg>
      )}
    </div>
  );
}
