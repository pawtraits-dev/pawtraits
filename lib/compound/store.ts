/** Compound designs: render a spec and upload it to Cloudinary (server only). Not called by anything yet. */
import { v2 as cloudinary } from 'cloudinary';
import type { RenderTarget } from './layout';
import { configureCloudinary, encodeCanvas, loadSpecImages, renderToCanvas } from './render-server';
import type { Problem, RenderSpec, SlotPicture } from './types';

/** Customer renders: 2:3 → 2400×3600, 3:4 → 2700×3600 */
export const STORED_LONG_PX = 3600;
/** Catalogue pictures: 1792×2688 and 2016×2688 */
export const CATALOGUE_LONG_PX = 2688;

/** Renders, encodes and uploads. It does not refuse on layout problems; callers decide. */
export async function renderAndUpload(
  spec: RenderSpec,
  target: RenderTarget,
  upload: { folder: string; publicId?: string; overwrite?: boolean; tags?: string[] },
  opts?: { kind?: 'store' | 'print'; slots?: Record<string, SlotPicture> },
): Promise<{ publicId: string; secureUrl: string; width: number; height: number; problems: Problem[]; ms: number }> {
  const t0 = Date.now();
  const images = await loadSpecImages(spec, target.shape, { slots: opts?.slots });
  const { canvas, layout } = renderToCanvas(spec, target, images);
  const buffer = encodeCanvas(canvas, opts?.kind ?? 'store');
  configureCloudinary();
  const res = await new Promise<{ public_id: string; secure_url: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { resource_type: 'image', folder: upload.folder, public_id: upload.publicId, overwrite: upload.overwrite, tags: upload.tags },
      (err, result) => { if (err || !result) reject(err ?? new Error('Cloudinary upload returned nothing')); else resolve(result); },
    );
    stream.end(buffer);
  });
  return { publicId: res.public_id, secureUrl: res.secure_url, width: canvas.width, height: canvas.height, problems: layout.problems, ms: Date.now() - t0 };
}
