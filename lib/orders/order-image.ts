/**
 * Resolve the image behind an order line. order_items.image_id can point at either:
 *   - image_catalog.id               (a catalogue design bought as-is)
 *   - customer_custom_images.id      (a customised portrait with the customer's pet)
 * Previously only image_catalog was checked, so custom portraits could not be fulfilled.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { readFrameOverlay, type FrameCard, type FrameStyleId } from '@/lib/frames/frame';
import type { CropPosition } from '@/lib/print/print-geometry';
import { CUSTOM_PICTURES_USE_DESIGN_CROP } from '@/lib/print/print-crop';
import { loadPrintCrop } from '@/lib/print/print-crop-server';
import { readCompoundStored, readDesignCompound } from '@/lib/compound/read';
import type { RenderSpec, Shape, SlotPicture } from '@/lib/compound/types';

export interface ResolvedOrderImage {
  kind: 'catalog' | 'custom';
  id: string;
  cloudinaryPublicId: string | null;
  /** unwatermarked stored original, if we have one (fallback only) */
  originalUrl: string | null;
  /** safe-to-display preview (watermarked for custom portraits) */
  previewUrl: string | null;
  filename: string;
  catalogImageId: string | null;
  /** 4K re-render made for large prints (custom portraits only), if one exists */
  printMasterPublicId?: string | null;
  /**
   * A framed card: its print files are made from this picture (no frame on it), with the frame
   * drawn per product shape (lib/frames/print.ts). A custom portrait's 4K master, when it has one,
   * is also unframed and takes its place.
   */
  frame?: { card: FrameCard; style: FrameStyleId; sourceId: string } | null;
  /** Where print crops sit (the design's; null = centre). Only read when asked for (resolveOrderImage opts.printCrop). */
  printCrop?: CropPosition | null;
  /** A compound design (Mugshot, Wanted poster): what was bought and the stored renders per shape. Null/absent for every other picture. */
  compound?: { spec: RenderSpec; renders: Partial<Record<Shape, string>>; slotMasters?: Record<string, SlotPicture> } | null;
}

export async function resolveOrderImage(supabase: SupabaseClient, imageId: string, opts: { printCrop?: boolean } = {}): Promise<ResolvedOrderImage | null> {
  if (!imageId) return null;

  const { data: cat } = await supabase
    .from('image_catalog')
    .select('id, cloudinary_public_id, public_url, image_variants, filename')
    .eq('id', imageId)
    .maybeSingle();
  if (cat) {
    // Tolerates the framed-cards migration not being run
    const { data: fr, error: frErr } = await supabase.from('image_catalog').select('frame_overlay').eq('id', imageId).maybeSingle();
    const fo = frErr ? null : readFrameOverlay((fr as any)?.frame_overlay);
    const { applied } = fo ?? { applied: null };
    // Tolerates the compound-designs migration not being run (error = no compound)
    const { data: cp, error: cpErr } = await supabase.from('image_catalog').select('compound').eq('id', imageId).maybeSingle();
    const baked = cpErr ? null : readDesignCompound((cp as any)?.compound)?.baked ?? null;
    return {
      compound: baked ? { spec: baked.spec, renders: baked.renders } : null,
      frame: fo && applied ? { card: { title: applied.title, tagline: applied.tagline, medallion: applied.medallion }, style: fo.style, sourceId: fo.clean_public_id } : null,
      kind: 'catalog',
      id: cat.id,
      cloudinaryPublicId: cat.cloudinary_public_id,
      originalUrl: cat.image_variants?.original?.url ?? cat.public_url ?? null,
      previewUrl: cat.public_url ?? null,
      filename: (cat.filename || `pawtraits-${cat.id}`).replace(/\.[a-z0-9]+$/i, ''),
      catalogImageId: cat.id,
      printCrop: opts.printCrop ? await loadPrintCrop(supabase, cat.id) : null,
    };
  }

  const { data: custom } = await supabase
    .from('customer_custom_images')
    .select('*') // '*' so print_master_* columns are picked up once the migration has run
    .eq('id', imageId)
    .maybeSingle();
  if (custom) {
    const petSlug = (custom.pet_name || 'pet').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pet';
    const stored = readCompoundStored(custom.generation_metadata?.compound);
    return {
      compound: stored ? { spec: stored.spec, renders: stored.renders, slotMasters: stored.slotMasters } : null,
      kind: 'custom',
      id: custom.id,
      cloudinaryPublicId: custom.generated_cloudinary_id,
      originalUrl: custom.generation_metadata?.full_size_url ?? null,
      previewUrl: custom.generated_image_url,
      filename: `pawtraits-${petSlug}-${custom.id.slice(0, 8)}`,
      catalogImageId: custom.catalog_image_id,
      printMasterPublicId: custom.print_master_cloudinary_id ?? null,
      printCrop: opts.printCrop && CUSTOM_PICTURES_USE_DESIGN_CROP && custom.catalog_image_id && custom.generation_metadata?.kind !== 'mug' ? await loadPrintCrop(supabase, custom.catalog_image_id) : null,
      frame: (() => {
        const f = custom.generation_metadata?.frame;
        const sourceId = f?.base_cloudinary_id || custom.generation_metadata?.clean_cloudinary_id;
        if (!f?.title || !sourceId) return null;
        return { card: { title: f.title, tagline: f.tagline || null, medallion: f.medallion ?? null }, style: (f.style || 'celestial') as FrameStyleId, sourceId };
      })(),
    };
  }
  return null;
}

/** Unsigned, print-resolution URL Gelato can fetch. Throws rather than guessing. */
export async function getPrintUrl(img: ResolvedOrderImage, orderId: string): Promise<string> {
  if (img.cloudinaryPublicId) {
    const { cloudinaryService } = await import('@/lib/cloudinary');
    return cloudinaryService.getGelatoPrintUrl(img.cloudinaryPublicId, orderId);
  }
  if (img.originalUrl) return img.originalUrl;
  throw new Error(`No print source for ${img.kind} image ${img.id}`);
}

export interface PrintFiles {
  /** Exact print size at 300 dpi, no bleed — what Gelato gets */
  printUrl: string;
  /** Same crop plus bleed, for printing onto pre-cut blanks ourselves */
  selfPrintUrl: string | null;
  /** How the file was made (shown in admin: effective dpi, crop, warnings) */
  meta: Record<string, any>;
}

/**
 * Print files for one order line: the reference image cropped at the design's print crop position (centre unless set)
 * (S/L are 3:4 crops of a 2:3 reference; M prints edge to edge) at 300 dpi.
 * Falls back to the uncropped original when the product has no dimensions or the
 * image isn't in Cloudinary.
 */
export async function buildPrintFiles(img: ResolvedOrderImage, productData: any, orderId: string): Promise<PrintFiles> {
  if (img.compound) return (await import('@/lib/compound/print')).compoundInterimFiles(img, productData, orderId);
  const widthCm = Number(productData?.width_cm), heightCm = Number(productData?.height_cm);
  // A framed card is made from the picture without the frame (the frame is drawn per shape below)
  const sourceId = img.frame ? (img.printMasterPublicId || img.frame.sourceId) : (img.printMasterPublicId || img.cloudinaryPublicId);
  const position = img.printCrop ?? null;
  if (sourceId && widthCm > 0 && heightCm > 0) {
    const { cloudinaryService } = await import('@/lib/cloudinary');
    const g = await import('@/lib/print/print-geometry');
    const source = await cloudinaryService.getSourceDimensions(sourceId);
    if (source) {
      const maxMp = Number(process.env.CLOUDINARY_MAX_TRANSFORM_MP) || 25;
      const plan = g.planPrint(source, widthCm, heightCm, { position });
      const bleedPlan = g.planPrint(source, widthCm, heightCm, { bleedMm: g.SELF_PRINT_BLEED_MM, position });
      const upscale = g.planUpscale(plan, maxMp);
      const bleedUpscale = g.planUpscale(bleedPlan, maxMp);
      // Resolution the print ends up with (AI upscale adds up to 4× the pre-upscale size)
      const finalDpi = upscale
        ? Math.min(g.PRINT_DPI, Math.round(Math.min(upscale.upscaled.width / (plan.size.widthMm / 25.4), upscale.upscaled.height / (plan.size.heightMm / 25.4))))
        : Math.min(g.PRINT_DPI, plan.effectiveDpi);
      // Framed: portrait 2:3 / 3:4 products only (within 3%); anything else prints the clean picture
      const { framedPrintShape, framedPrintTransformation } = await import('@/lib/frames/print');
      const shape = img.frame ? framedPrintShape(plan.size) : null;
      if (img.frame && shape) {
        const { ensureFrameAssets } = await import('@/lib/frames/server');
        await ensureFrameAssets();
        const card = img.frame.card;
        const printUrl = cloudinaryService.getFramedPrintUrl(sourceId, framedPrintTransformation(plan, upscale, card, shape, { style: img.frame.style }));
        // Bleed: the framed print at its trim size, padded outwards (the frame is never scaled past the trim)
        const selfPrintUrl = cloudinaryService.getFramedPrintUrl(sourceId, framedPrintTransformation(plan, upscale, card, shape, { style: img.frame.style, bleedOutputPx: bleedPlan.outputPx }));
        return {
          printUrl, selfPrintUrl,
          meta: {
            version: 2,
            source: img.printMasterPublicId ? 'print_master' : img.kind === 'custom' ? 'preview' : 'catalogue',
            source_px: [source.width, source.height],
            print_mm: [plan.size.widthMm, plan.size.heightMm],
            orientation: plan.size.orientation,
            output_px: [plan.outputPx.width, plan.outputPx.height],
            bleed_mm: g.SELF_PRINT_BLEED_MM,
            crop: plan.crop,
          crop_position: position,
            effective_dpi: plan.effectiveDpi,
            ai_upscaled: !!upscale,
            final_dpi: finalDpi,
            quality: finalDpi >= g.DPI_OK ? 'good' : finalDpi >= g.DPI_MIN ? 'ok' : 'low',
            mismatch: plan.mismatch,
            frame: { style: img.frame.style, shape, title: card.title, tagline: card.tagline },
            print_master: img.kind === 'custom' && !img.printMasterPublicId && plan.effectiveDpi < g.PRINT_MASTER_BELOW_DPI ? 'pending' : img.printMasterPublicId ? 'ready' : undefined,
          },
        };
      }
      const frameNote = img.frame ? `Framed card on a ${plan.size.widthMm / 10}×${plan.size.heightMm / 10} cm product: not framed (the frame fits portrait 2:3 and 3:4 prints only)` : null;
      const needsMaster = img.kind === 'custom' && !img.printMasterPublicId && plan.effectiveDpi < g.PRINT_MASTER_BELOW_DPI;
      return {
        printUrl: cloudinaryService.getCroppedPrintUrl(sourceId, plan, upscale),
        selfPrintUrl: cloudinaryService.getCroppedPrintUrl(sourceId, bleedPlan, bleedUpscale),
        meta: {
          version: 2,
          source: img.printMasterPublicId ? 'print_master' : img.kind === 'custom' ? 'preview' : 'catalogue',
          source_px: [source.width, source.height],
          print_mm: [plan.size.widthMm, plan.size.heightMm],
          orientation: plan.size.orientation,
          output_px: [plan.outputPx.width, plan.outputPx.height],
          bleed_mm: g.SELF_PRINT_BLEED_MM,
          crop: plan.crop,
          crop_position: position,
          effective_dpi: plan.effectiveDpi,
          ai_upscaled: !!upscale,
          final_dpi: finalDpi,
          quality: finalDpi >= g.DPI_OK ? 'good' : finalDpi >= g.DPI_MIN ? 'ok' : 'low',
          mismatch: frameNote ?? plan.mismatch,
          ...(frameNote ? { frame: 'skipped' } : {}),
          print_master: needsMaster ? 'pending' : img.printMasterPublicId ? 'ready' : undefined,
        },
      };
    }
  }
  // Fallback: the whole image, uncropped (the printer/Gelato fits it)
  const printUrl = await getPrintUrl(img, orderId);
  return { printUrl, selfPrintUrl: null, meta: { version: 1, uncropped: true, reason: !widthCm || !heightCm ? 'product has no size' : 'source dimensions unavailable' } };
}

/** What getCustomerDownloadUrl needs from the outside (replaced in tests, so no network is used) */
export interface DownloadDeps {
  dimensions?: (publicId: string) => Promise<{ width: number; height: number } | null>;
  ensureFrameAssets?: () => Promise<void>;
  warm?: (url: string) => Promise<unknown>;
}

/**
 * Customer download: full quality, signed 7-day URL (no logo or watermark, as bought).
 *  - Unframed: the 4K master when there is one, else the stored picture, at its own size.
 *  - Framed card: the frame, symbol or numeral and lettering drawn now, at download size, onto the
 *    best clean picture: the custom portrait's 4K master, else the clean source (img.frame.sourceId).
 *    2:3 portrait; a master keeps its own size, a smaller source is brought up to 4K with the same
 *    AI upscale prints use (lib/frames/print.ts planFramedDownload). The stored baked 2:3 copy is
 *    only the on-site picture. If the master is missing the clean source is used (upscaled).
 */
export async function getCustomerDownloadUrl(img: ResolvedOrderImage, customerRef: string, orderRef: string, deps: DownloadDeps = {}): Promise<string> {
  const { cloudinaryService } = await import('@/lib/cloudinary');
  if (!img.frame) {
    const source = img.printMasterPublicId || img.cloudinaryPublicId;
    if (!source) throw new Error(`No download source for ${img.kind} image ${img.id}`);
    return cloudinaryService.getDownloadUrl(source, customerRef, orderRef);
  }
  const source = img.printMasterPublicId || img.frame.sourceId;
  if (!source) throw new Error(`No download source for framed ${img.kind} image ${img.id}`);
  const { planFramedDownload, framedDownloadTransformation } = await import('@/lib/frames/print');
  const ensureAssets = deps.ensureFrameAssets ?? (async () => { await (await import('@/lib/frames/server')).ensureFrameAssets(); });
  await ensureAssets();
  const dims = await (deps.dimensions ?? ((id: string) => cloudinaryService.getSourceDimensions(id)))(source).catch(() => null);
  const plan = planFramedDownload(dims, !!img.printMasterPublicId, Number(process.env.CLOUDINARY_MAX_TRANSFORM_MP) || 25);
  const url = await cloudinaryService.getDownloadUrl(source, customerRef, orderRef, { transformation: framedDownloadTransformation(plan, img.frame.card, img.frame.style) });
  // An AI upscale is made on first request (Cloudinary answers 423 meanwhile): have it ready before the customer is sent there
  if (plan.upscale) await (deps.warm ?? ((u: string) => cloudinaryService.warmDerived(u, 60_000)))(url);
  return url;
}
