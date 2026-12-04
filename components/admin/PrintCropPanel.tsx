'use client';

/**
 * Admin → Catalogue → a design → Print crop: where Small, Medium and Large are cut from the picture.
 * Data: /api/admin/catalog/[id]/print-crop. Maths and wording: lib/print/print-crop.ts, PrintCropEditor.
 */
import { useCallback, useEffect, useState } from 'react';
import { Crop } from 'lucide-react';
import { AdminSupabaseService } from '@/lib/admin-supabase';
import { normalisePosition } from '@/lib/print/print-crop';
import type { CropPosition } from '@/lib/print/print-geometry';
import PrintCropEditor from '@/components/admin/PrintCropEditor';

interface Info {
  ready: boolean; message?: string;
  position?: { x: number | null; y: number | null };
  source?: { width: number; height: number } | null;
  previewUrl?: string | null;
  infoUrl?: string | null;
  framed?: boolean;
  versions?: number;
}

const same = (a: CropPosition | null, b: CropPosition | null) =>
  normalisePosition(a?.x) === normalisePosition(b?.x) && normalisePosition(a?.y) === normalisePosition(b?.y);

export default function PrintCropPanel({ imageId }: { imageId: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [saved, setSaved] = useState<CropPosition | null>(null);
  const [value, setValue] = useState<CropPosition | null>(null);
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
  const [withVersions, setWithVersions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await new AdminSupabaseService().getPrintCrop(imageId);
    if (!r.ok) { setLoadError(r.error); return; }
    const d = r.data as Info;
    setInfo(d);
    const p = d.position && (d.position.x !== null || d.position.y !== null) ? d.position : null;
    setSaved(p); setValue(p);
  }, [imageId]);
  useEffect(() => { setInfo(null); setMsg(null); setLoadError(null); setMeasured(null); setWithVersions(false); load(); }, [load]);

  // No size from Cloudinary: read it from the preview picture instead
  const previewUrl = info?.previewUrl ?? null;
  const needsMeasure = !!info?.ready && !info.source && !!previewUrl;
  const infoUrl = info?.infoUrl ?? null;
  useEffect(() => {
    if (!needsMeasure || !previewUrl) return;
    let cancelled = false;
    const fromPreview = () => {
      const img = new window.Image();
      img.onload = () => { if (!cancelled) setMeasured({ width: img.naturalWidth, height: img.naturalHeight }); };
      img.src = previewUrl;
    };
    // The full-size picture's pixels (for the dpi), from Cloudinary's delivery info; the preview's shape if that fails
    if (infoUrl) {
      fetch(infoUrl).then(r => r.json()).then((j: any) => {
        const w = Number(j?.input?.width), h = Number(j?.input?.height);
        if (cancelled) return;
        if (w > 0 && h > 0) setMeasured({ width: w, height: h }); else fromPreview();
      }).catch(() => { if (!cancelled) fromPreview(); });
    } else fromPreview();
    return () => { cancelled = true; };
  }, [needsMeasure, previewUrl, infoUrl]);

  const save = async () => {
    setBusy(true); setMsg(null);
    const r = await new AdminSupabaseService().savePrintCrop(imageId, { x: normalisePosition(value?.x), y: normalisePosition(value?.y) }, withVersions && (info?.versions ?? 0) > 0);
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    const n = r.data?.versionsUpdated ?? 0;
    const p = r.data?.position;
    const now = p && (p.x !== null || p.y !== null) ? p : null;
    setSaved(now); setValue(now);
    setMsg({ ok: true, text: `${n > 0 ? `Saved on this design and ${n} version${n === 1 ? '' : 's'}.` : 'Saved.'} New print files use this position. Orders already placed keep their files: open one in Orders and choose Rebuild print files to update it.` });
  };

  const heading = <div className="flex items-center gap-2 font-semibold text-gray-900"><Crop className="h-4 w-4 text-gray-600" /> Print crop</div>;
  const shell = (body: React.ReactNode) => (
    <section aria-label="Print crop" className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">{heading}<div className="mt-2">{body}</div></section>
  );

  if (loadError) return shell(<p role="alert" className="text-xs text-red-700">{loadError}</p>);
  if (!info) return null;
  if (!info.ready) return shell(<p className="text-xs text-amber-700">{info.message}</p>);
  if (!info.previewUrl) return shell(<p className="text-xs text-gray-700">This design has no stored picture to preview.</p>);
  const size = info.source ?? measured;
  if (!size) return shell(<p className="text-xs text-gray-500">Loading the picture…</p>);
  const versions = info.versions ?? 0;

  return shell(
    <div className="space-y-2">
      {info.framed && <p className="text-xs text-gray-700">Framed card: this shows the picture without its frame. The frame is drawn inside each print.</p>}
      <PrintCropEditor src={info.previewUrl} source={size} value={value} onChange={setValue} showDpi={!!info.source} disabled={busy} />
      {versions > 0 && (
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={withVersions} disabled={busy} onChange={e => setWithVersions(e.target.checked)} />
          Use this position on its {versions} breed version{versions === 1 ? '' : 's'} too
        </label>
      )}
      <button type="button" disabled={busy || same(value, saved)} onClick={save}
        className="rounded bg-purple-600 px-3 py-1 text-xs font-semibold text-white hover:bg-purple-700 disabled:opacity-40">
        {busy ? 'Saving…' : 'Save position'}
      </button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}
    </div>,
  );
}
