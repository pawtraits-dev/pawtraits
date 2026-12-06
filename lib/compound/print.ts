/**
 * Compound designs: print files for an order line (server side; the planners are pure).
 *
 * 1. At order time (compoundInterimFiles, called first thing by buildPrintFiles): an interim file, the stored render
 *    of the line's SHAPE (3:4 for Small and Large, 2:3 for Medium and Extra large; 4:3 and 3:2 for a landscape design) through the ordinary crop and upscale path.
 * 2. After the payment webhook has answered (renderCompoundPrintFiles, called by finishPrintFiles): the picture is
 *    rendered again at the exact print size, so text is always sharp. Pet paintings that would print below 200 dpi
 *    are re-rendered at 4K first (customised pictures only, once per slot, stored and reused).
 *
 * The meta never carries a `print_master` key, so the 4K re-render of whole pictures never runs for these lines.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TextMeasurer, LayoutResult, RenderTarget } from './layout';
import { layoutSpec } from './layout';
import { specHash } from './spec';
import type { RenderSpec, Shape, SlotPicture } from './types';
import { compoundShapeForSize } from './print-shape';
import { specMasterShape, specOrientation } from './types';
import {
  DPI_MIN, DPI_OK, PRINT_DPI, PRINT_MASTER_BELOW_DPI, SELF_PRINT_BLEED_MM, mmToPx, planPrint, planUpscale, printSizeFor,
  type PrintPlan, type UpscaleStep,
} from '@/lib/print/print-geometry';
import type { PrintFiles, ResolvedOrderImage } from '@/lib/orders/order-image';

type Compound = NonNullable<ResolvedOrderImage['compound']>;
type Dims = { width: number; height: number };

/** Which of the two shapes a product prints in (portrait: 2:3 or 3:4; landscape: 3:2 or 4:3): null for missing sizes, square and wide products */
export function compoundShapeFor(productData: any, orientation: 'portrait' | 'landscape' = 'portrait'): Shape | null {
  const w = Number(productData?.width_cm), h = Number(productData?.height_cm);
  if (!(w > 0 && h > 0)) return null;
  return compoundShapeForSize(printSizeFor(w, h, orientation));
}

/** A stored render is a bare Cloudinary public id (lib/compound/generate.ts and bake.ts store `publicId`) */
export function renderPublicId(v: string | undefined | null): string | null {
  return v ? v : null;
}

export interface CompoundInterimPlan {
  sourceId: string;
  shape: Shape;
  plan: PrintPlan;
  bleedPlan: PrintPlan;
  upscale: UpscaleStep | null;
  bleedUpscale: UpscaleStep | null;
  meta: Record<string, any>;
}

export function planCompoundInterim(compound: Compound, productData: any, dims: (publicId: string) => Dims | null): CompoundInterimPlan | null {
  const widthCm = Number(productData?.width_cm), heightCm = Number(productData?.height_cm);
  if (!(widthCm > 0 && heightCm > 0)) return null;
  const orientation = specOrientation(compound.spec), master = specMasterShape(compound.spec);
  const derived = master === '3:2' ? '4:3' : '3:4';
  const shape = compoundShapeFor(productData, orientation);
  const sourceId = renderPublicId((shape && compound.renders[shape]) || compound.renders[master]);
  if (!sourceId) return null;
  const source = dims(sourceId);
  if (!source) return null;
  const maxMp = Number(process.env.CLOUDINARY_MAX_TRANSFORM_MP) || 25;
  const plan = planPrint(source, widthCm, heightCm, { position: null });
  const bleedPlan = planPrint(source, widthCm, heightCm, { bleedMm: SELF_PRINT_BLEED_MM, position: null });
  const upscale = planUpscale(plan, maxMp);
  const bleedUpscale = planUpscale(bleedPlan, maxMp);
  const finalDpi = upscale
    ? Math.min(PRINT_DPI, Math.round(Math.min(upscale.upscaled.width / (plan.size.widthMm / 25.4), upscale.upscaled.height / (plan.size.heightMm / 25.4))))
    : Math.min(PRINT_DPI, plan.effectiveDpi);
  const inLayouts = !!shape && !!compound.spec.layouts[shape];
  const state = shape && inLayouts ? 'pending' : 'skipped';
  return {
    sourceId, shape: shape ?? master, plan, bleedPlan, upscale, bleedUpscale,
    meta: {
      version: 3,
      source: 'compound',
      source_px: [source.width, source.height],
      print_mm: [plan.size.widthMm, plan.size.heightMm],
      orientation: plan.size.orientation,
      output_px: [plan.outputPx.width, plan.outputPx.height],
      bleed_mm: SELF_PRINT_BLEED_MM,
      crop: plan.crop,
      effective_dpi: plan.effectiveDpi,
      ai_upscaled: !!upscale,
      final_dpi: finalDpi,
      quality: finalDpi >= DPI_OK ? 'good' : finalDpi >= DPI_MIN ? 'ok' : 'low',
      mismatch: state === 'skipped' ? `Not a ${master} or ${derived} print: printed from the ${master} picture` : plan.mismatch,
      compound: { shape: shape ?? master, state },
    },
  };
}

/** The interim print files of a compound line (buildPrintFiles returns this first). */
export async function compoundInterimFiles(img: ResolvedOrderImage, productData: any, orderId: string): Promise<PrintFiles> {
  const compound = img.compound!;
  const widthCm = Number(productData?.width_cm), heightCm = Number(productData?.height_cm);
  const { cloudinaryService } = await import('@/lib/cloudinary');
  // Dimensions are read first (the planner is pure): only the one render it will use
  const master = specMasterShape(compound.spec);
  const shape = compoundShapeFor(productData, specOrientation(compound.spec));
  const sourceId = renderPublicId((shape && compound.renders[shape]) || compound.renders[master]);
  const known: Record<string, Dims | null> = {};
  if (sourceId && widthCm > 0 && heightCm > 0) known[sourceId] = await cloudinaryService.getSourceDimensions(sourceId);
  const p = planCompoundInterim(compound, productData, id => known[id] ?? null);
  if (p) {
    return {
      printUrl: cloudinaryService.getCroppedPrintUrl(p.sourceId, p.plan, p.upscale),
      selfPrintUrl: cloudinaryService.getCroppedPrintUrl(p.sourceId, p.bleedPlan, p.bleedUpscale),
      meta: p.meta,
    };
  }
  // Same uncropped fallback as ordinary lines: the whole stored picture
  const { getPrintUrl } = await import('@/lib/orders/order-image');
  const printUrl = sourceId ? await cloudinaryService.getGelatoPrintUrl(sourceId, orderId) : await getPrintUrl(img, orderId);
  // The line is still rendered at print size later: same pending/skipped rule as the normal path
  const state = shape && compound.spec.layouts[shape] ? 'pending' : 'skipped';
  return {
    printUrl, selfPrintUrl: null,
    meta: { version: 1, uncropped: true, reason: !widthCm || !heightCm ? 'product has no size' : 'source dimensions unavailable', compound: { shape: shape ?? master, state } },
  };
}

/** For each slot, the lowest dpi its picture prints at (PRINT_DPI × source crop width ÷ destination width) */
export function slotPrintNeeds(layout: LayoutResult, spec: RenderSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of spec.slots) {
    for (const op of layout.ops) {
      if (op.op !== 'picture' || op.slot !== s.slot || !(op.dest.w > 0)) continue;
      const dpi = PRINT_DPI * op.crop.w / op.dest.w;
      out[s.slot] = Math.min(out[s.slot] ?? Infinity, dpi);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------
// Print-size render (after the payment webhook)
// ---------------------------------------------------------------------------------

export interface PrintDeps {
  resolveSpec(db: SupabaseClient, imageId: string): Promise<RenderSpec | null>;
  measurer(): Promise<TextMeasurer>;
  /** renders the picture at a target and uploads it */
  render(spec: RenderSpec, target: RenderTarget, publicId: string, slots: Record<string, SlotPicture>): Promise<{ secureUrl: string }>;
  /** the slot painting as base64 PNG */
  fetchPainting(pic: SlotPicture): Promise<string>;
  /** Gemini 4K re-render: base64 in, base64 out */
  makeMaster(base64: string, customerImageId: string): Promise<string>;
  uploadMaster(base64: string, publicId: string): Promise<{ publicId: string; width: number; height: number }>;
  /** pause between lock checks */
  sleep(ms: number): Promise<void>;
  /** release the decoded pictures the renderer holds */
  releaseImages(): Promise<void>;
}

export const defaultDeps: PrintDeps = {
  async resolveSpec(db, imageId) {
    const { resolveOrderImage } = await import('@/lib/orders/order-image');
    return (await resolveOrderImage(db, imageId))?.compound?.spec ?? null;
  },
  async measurer() { return (await import('./render-server')).nodeMeasurer; },
  async render(spec, target, publicId, slots) {
    const { renderAndUpload } = await import('./store');
    return renderAndUpload(spec, target, { folder: 'pawtraits/print-files/compound', publicId, overwrite: true }, { kind: 'print', slots });
  },
  async fetchPainting(pic) {
    const cloudinary = (await import('cloudinary')).v2;
    (await import('./render-server')).configureCloudinary();
    const url = cloudinary.url(pic.publicId, { secure: true, type: 'upload', format: 'png', sign_url: false });
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Couldn't download the slot picture (${res.status})`);
    return Buffer.from(await res.arrayBuffer()).toString('base64');
  },
  async makeMaster(base64, customerImageId) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY not set');
    const { GoogleGenAI } = await import('@google/genai');
    const { renderPrintMaster } = await import('@/lib/print/print-master');
    return renderPrintMaster(new GoogleGenAI({ apiKey: key }), base64, { feature: 'print-master', customerImageId });
  },
  async uploadMaster(base64, publicId) {
    const { cloudinaryService } = await import('@/lib/cloudinary');
    return cloudinaryService.uploadPrintMaster(base64, publicId);
  },
  sleep: ms => new Promise(r => setTimeout(r, ms)),
  async releaseImages() { (await import('./render-server')).clearImageCache(); },
};

/** Same idea as RENDER_LOCK_MS in lib/print/print-master.ts: slot masters in progress this recently are left alone */
export const SLOT_MASTER_LOCK_MS = 10 * 60_000;
const LOCK_WAIT_MS = 5_000, LOCK_WAIT_TRIES = 24;

const readJson = (v: any) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };

/**
 * Render one compound line at its exact print size. Never throws. 'skipped' leaves the interim files alone;
 * 'failed' keeps the interim files and records the error in print_file_meta.compound.
 */
export async function renderCompoundPrintFiles(db: SupabaseClient, item: any, deps: PrintDeps = defaultDeps): Promise<'ready' | 'failed' | 'skipped'> {
  const interim: Record<string, any> = readJson(item?.print_file_meta) ?? {};
  const fail = async (message: string): Promise<'failed'> => {
    try {
      await db.from('order_items').update({
        print_file_meta: { ...interim, compound: { ...(interim.compound ?? {}), state: 'failed', error: message.slice(0, 500) } },
      }).eq('id', item?.id);
    } catch (e) { console.error(`❌ Compound print file: could not record the failure for line ${item?.id}`, e); }
    console.error(`❌ Compound print file failed for line ${item?.id}: ${message}`);
    return 'failed';
  };
  try {
    // The Stripe webhook may have sent the line to the printer before this ran: re-read its state first
    const { data: fresh0, error: stateErr } = await db.from('order_items')
      .select('*, orders!inner(id, gelato_order_id, self_print_status, status)').eq('id', item.id).maybeSingle();
    if (stateErr) return await fail(`Could not check the order line: ${stateErr.message}`);
    if (fresh0) {
      const { isOpenForPrintFiles } = await import('@/lib/fulfillment/shared');
      if (!isOpenForPrintFiles(fresh0.orders, fresh0)) {
        const was: Record<string, any> = readJson(fresh0.print_file_meta) ?? interim;
        await db.from('order_items').update({ print_file_meta: { ...was, compound: { ...(was.compound ?? {}), state: 'sent' } } }).eq('id', item.id);
        return 'skipped';
      }
    }
    const rs = readJson(item.render_spec);
    const spec: RenderSpec | null = rs && rs.schema === 1 ? rs : await deps.resolveSpec(db, item.image_id);
    if (!spec) return await fail('No render spec');
    const productData = readJson(item.product_data);
    const orientation = specOrientation(spec);
    const shape = compoundShapeFor(productData, orientation);
    if (!shape || !spec.layouts[shape]) return 'skipped';

    const size = printSizeFor(Number(productData.width_cm), Number(productData.height_cm), orientation);
    const width = mmToPx(size.widthMm), height = mmToPx(size.heightMm);
    const bleed = mmToPx(SELF_PRINT_BLEED_MM);

    // Customised pictures only: pet paintings below 200 dpi get a 4K master, made once and kept
    let { data: custom } = await db.from('customer_custom_images').select('*').eq('id', item.image_id).maybeSingle();
    const notes: string[] = [];
    let masters: Record<string, SlotPicture> = { ...(custom?.generation_metadata?.compound?.slotMasters ?? {}) };
    const masterUsed: string[] = [];
    const needs = slotPrintNeeds(layoutSpec(spec, { shape, width, height }, await deps.measurer()), spec);
    const wanted = () => spec.slots.filter(s => !masters[s.slot] && (needs[s.slot] ?? Infinity) < PRINT_MASTER_BELOW_DPI);
    if (custom && wanted().length) {
      // The ordinary 4K re-render's lock (print_master_status / print_master_started_at): two runs never pay for the same slot
      const tryLock = async (): Promise<'got' | 'held' | 'unavailable'> => {
        if (custom.print_master_status === 'rendering' && custom.print_master_started_at
            && Date.now() - new Date(custom.print_master_started_at).getTime() < SLOT_MASTER_LOCK_MS) return 'held';
        const { error: lockErr } = await db.from('customer_custom_images')
          .update({ print_master_status: 'rendering', print_master_started_at: new Date().toISOString(), print_master_error: null }).eq('id', item.image_id);
        return lockErr ? 'unavailable' : 'got';
      };
      let lock = await tryLock();
      for (let i = 0; lock === 'held' && i < LOCK_WAIT_TRIES; i++) {
        await deps.sleep(LOCK_WAIT_MS);
        ({ data: custom } = await db.from('customer_custom_images').select('*').eq('id', item.image_id).maybeSingle());
        if (!custom) break;
        masters = { ...(custom.generation_metadata?.compound?.slotMasters ?? {}) };
        if (!wanted().length) break;
        lock = await tryLock();
      }
      if (custom && wanted().length) {
        if (lock !== 'got') {
          notes.push(lock === 'held' ? '4K pictures being made by another run: not waited for' : '4K pictures not made: could not take the lock');
        } else {
          try {
            // All slots of the line at once; a failure is a note, never fatal
            const made = await Promise.all(wanted().map(async (s): Promise<SlotPicture | null> => {
              try {
                const data = await deps.makeMaster(await deps.fetchPainting(s), item.image_id);
                const up = await deps.uploadMaster(data, `master-${item.image_id}-${s.slot}`);
                return { slot: s.slot, publicId: up.publicId, width: up.width, height: up.height };
              } catch (e: any) {
                notes.push(`4K picture for ${s.slot} not made: ${String(e?.message ?? e).slice(0, 120)}`);
                return null;
              }
            }));
            const done = made.filter((m): m is SlotPicture => !!m);
            if (done.length) {
              try {
                // Re-read, then merge once: never overwrite other keys
                const { data: fresh } = await db.from('customer_custom_images').select('*').eq('id', item.image_id).maybeSingle();
                const gm = { ...(fresh?.generation_metadata ?? {}) };
                const slotMasters = { ...(gm.compound?.slotMasters ?? {}) };
                for (const m of done) slotMasters[m.slot] = m;
                gm.compound = { ...(gm.compound ?? {}), slotMasters };
                const { error: upErr } = await db.from('customer_custom_images').update({ generation_metadata: gm }).eq('id', item.image_id);
                if (upErr) throw new Error(upErr.message);
              } catch (e: any) {
                notes.push(`4K pictures not stored: ${String(e?.message ?? e).slice(0, 120)}`);
              }
              for (const m of done) masters[m.slot] = m;
            }
          } finally {
            try { await db.from('customer_custom_images').update({ print_master_status: null, print_master_started_at: null }).eq('id', item.image_id); } catch { /* lock expires on its own */ }
          }
        }
      }
    }
    // Only masters for slots of this spec are used
    const slotMasters: Record<string, SlotPicture> = {};
    for (const s of spec.slots) if (masters[s.slot]) { slotMasters[s.slot] = masters[s.slot]; masterUsed.push(s.slot); }

    // Dpi per slot as printed (a master has more pixels over the same crop)
    const slotDpi: Record<string, number> = {};
    for (const s of spec.slots) {
      if (needs[s.slot] == null) continue;
      const m = slotMasters[s.slot];
      slotDpi[s.slot] = Math.round(needs[s.slot] * (m && s.width > 0 ? m.width / s.width : 1));
    }
    const dpis = Object.keys(slotDpi).map(k => slotDpi[k]);
    const lowest = dpis.length ? Math.min(...dpis) : PRINT_DPI;

    let trim: { secureUrl: string }, bled: { secureUrl: string };
    try {
      trim = await deps.render(spec, { shape, width, height, bleed: 0 }, `${item.id}-trim`, slotMasters);
      bled = await deps.render(spec, { shape, width, height, bleed }, `${item.id}-bleed`, slotMasters);
    } finally {
      try { await deps.releaseImages(); } catch { /* memory only */ }
    }

    const finalDpi = Math.min(PRINT_DPI, lowest);
    const meta = {
      ...interim,
      output_px: [width, height],
      effective_dpi: lowest,
      final_dpi: finalDpi,
      quality: finalDpi >= DPI_OK ? 'good' : finalDpi >= DPI_MIN ? 'ok' : 'low',
      ai_upscaled: false,
      compound: {
        shape, state: 'ready', spec_hash: specHash(spec), slot_dpi: slotDpi, masters: masterUsed,
        ...(notes.length ? { notes } : {}), rendered_at: new Date().toISOString(),
      },
    };
    const { error } = await db.from('order_items').update({
      print_image_url: trim.secureUrl, self_print_file_url: bled.secureUrl, print_file_meta: meta,
    }).eq('id', item.id);
    if (error) return await fail(error.message);
    return 'ready';
  } catch (e: any) {
    return await fail(String(e?.message ?? e));
  }
}
