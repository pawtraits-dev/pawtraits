'use client';

/**
 * Print crop editor (pure display, no network): the picture once per size (Small, Medium, Large) with the
 * cut-off part shaded, a slider to move the crop and a Centre reset. Used on the catalogue upload page and
 * in Image Details (PrintCropPanel). Maths: lib/print/print-geometry.ts and lib/print/print-crop.ts.
 */
import { DPI_OK, planPrint, positionAlong, type CropPosition } from '@/lib/print/print-geometry';
import { PREVIEW_SIZES, normalisePosition, shadeBands, trimmedAxes } from '@/lib/print/print-crop';

const QUALITY_TEXT = { good: 'text-green-700', ok: 'text-amber-700', low: 'text-red-700' } as const;

export default function PrintCropEditor({ src, source, value, onChange, showDpi, disabled }: {
  src: string;
  source: { width: number; height: number };
  value: CropPosition | null;
  onChange: (next: CropPosition | null) => void;
  showDpi?: boolean;
  disabled?: boolean;
}) {
  const axes = trimmedAxes(source);
  const isCentre = normalisePosition(value?.x) === null && normalisePosition(value?.y) === null;

  const move = (axis: 'x' | 'y', n: number) => {
    const next = axis === 'y'
      ? { x: value?.x ?? null, y: normalisePosition(n / 100) }
      : { x: normalisePosition(n / 100), y: value?.y ?? null };
    onChange(next.x === null && next.y === null ? null : next);
  };

  const slider = (axis: 'x' | 'y') => {
    const label = axis === 'y' ? 'Move the crop up or down' : 'Move the crop left or right';
    const [lo, hi] = axis === 'y' ? ['Keep the top', 'Keep the bottom'] : ['Keep the left', 'Keep the right'];
    return (
      <div key={axis}>
        <label className="block text-xs font-medium text-gray-800">{label}
          <input type="range" min={0} max={100} step={1} aria-label={label} disabled={disabled}
            value={Math.round(positionAlong(value?.[axis]) * 100)}
            onChange={e => move(axis, Number(e.target.value))}
            className="mt-1 block w-full" />
        </label>
        <div className="flex justify-between text-[11px] text-gray-500"><span>{lo}</span><span>{hi}</span></div>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-700">Each size is a slightly different shape, so part of the picture may be cut off. Shaded parts are not printed.</p>
      <div className="flex flex-wrap gap-3">
        {PREVIEW_SIZES.map(s => {
          const plan = planPrint(source, s.widthCm, s.heightCm, { position: value });
          const b = shadeBands(source, plan.crop);
          const cut = Math.round((1 - plan.crop.kept) * 100);
          const note = plan.crop.kept >= 0.995 ? 'Whole picture' : plan.crop.trims === 'top_bottom' ? `${cut}% cut top and bottom` : `${cut}% cut at the sides`;
          return (
            <figure key={s.code} className="w-28">
              <div className="relative w-full overflow-hidden rounded border border-gray-300" style={{ aspectRatio: `${source.width} / ${source.height}` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={`${s.name} print`} className="absolute inset-0 h-full w-full object-fill" />
                <div className="absolute inset-x-0 top-0 bg-black/55" style={{ height: `${b.top}%` }} />
                <div className="absolute inset-x-0 bottom-0 bg-black/55" style={{ height: `${b.bottom}%` }} />
                <div className="absolute bg-black/55" style={{ top: `${b.top}%`, bottom: `${b.bottom}%`, left: 0, width: `${b.left}%` }} />
                <div className="absolute bg-black/55" style={{ top: `${b.top}%`, bottom: `${b.bottom}%`, right: 0, width: `${b.right}%` }} />
                <div className="pointer-events-none absolute ring-1 ring-white" style={{ top: `${b.top}%`, bottom: `${b.bottom}%`, left: `${b.left}%`, right: `${b.right}%` }} />
              </div>
              <figcaption className="mt-0.5 text-center text-[11px] text-gray-600">
                <span className="block font-medium">{s.name} {plan.size.widthMm / 10}×{plan.size.heightMm / 10} cm</span>
                <span className="block">{note}</span>
                {showDpi && <span className={`block ${QUALITY_TEXT[plan.quality]}`}>{plan.effectiveDpi} dpi</span>}
              </figcaption>
            </figure>
          );
        })}
      </div>
      <p className="text-xs text-gray-500">Extra large is the same shape as Medium.</p>
      {showDpi && <p className="text-xs text-gray-500">dpi is how sharp each size will be from this picture: {DPI_OK} or more is sharp. Below that, the print file is enlarged by AI.</p>}
      {axes.x || axes.y ? (
        <div className="space-y-2">
          {axes.y && slider('y')}
          {axes.x && slider('x')}
        </div>
      ) : (
        <p className="text-xs text-gray-700">Small, Medium and Large all print the whole picture. Nothing to move.</p>
      )}
      <button type="button" disabled={disabled || isCentre} onClick={() => onChange(null)}
        className="rounded border border-gray-300 px-3 py-1 text-xs disabled:opacity-40">Centre</button>
    </div>
  );
}
