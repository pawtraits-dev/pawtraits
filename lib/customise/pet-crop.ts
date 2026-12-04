/**
 * Crop the customer's pet photo close to the pet, so Gemini has as much detail of THIS pet as it has of the design's
 * animal. The box comes from the description step (lib/customise/describe-pet.ts, PetLikeness.box). Used live for a
 * single pet (lib/customise/generate-job.ts) and by the admin consistency and size tests.
 */
import type { PetBox } from '@/lib/customise/describe-pet';

export const CROP_PAD = 0.15;
export const CROP_MIN_SIDE = 256;

export interface PixelBox { left: number; top: number; width: number; height: number }

/** One axis: pad both sides, clamp to the image, grow to the minimum around the centre, shift to fit */
function axis(start: number, size: number, total: number, pad: number, minSide: number): [number, number] {
  let a = Math.max(start - size * pad, 0), b = Math.min(start + size + size * pad, total);
  const want = Math.min(minSide, total);
  if (b - a < want) { const c = (a + b) / 2; a = c - want / 2; b = c + want / 2; }
  let len = Math.min(b - a, total);
  a = Math.min(Math.max(a, 0), total - len);
  let left = Math.round(a);
  len = Math.min(Math.round(len), total - left);
  if (len < 1) { left = 0; len = total; }
  return [left, len];
}

/** The box in whole pixels: 15% padding each side, inside the image, at least 256 px a side where the image allows */
export function paddedBox(box: PetBox, imgW: number, imgH: number, pad = CROP_PAD): PixelBox {
  const [left, width] = axis(box.x * imgW, box.w * imgW, imgW, pad, CROP_MIN_SIDE);
  const [top, height] = axis(box.y * imgH, box.h * imgH, imgH, pad, CROP_MIN_SIDE);
  return { left, top, width, height };
}

/** Crops the photo (base64) to the box and returns JPEG base64. Any error, or no box, returns the original. */
export async function cropPetPhoto(base64: string, box: PetBox | undefined | null): Promise<string> {
  if (!box) return base64;
  try {
    const sharp = (await import('sharp')).default;
    const input = Buffer.from(base64, 'base64');
    // The box was worked out on the raw bytes. A photo that needs turning (EXIF orientation 2 to 8) would be cropped in the
    // wrong place, so it is sent whole.
    const meta = await sharp(input).metadata();
    if ((meta.orientation ?? 1) > 1) return base64;
    const { data, info } = await sharp(input).toBuffer({ resolveWithObject: true });
    const region = paddedBox(box, info.width, info.height);
    const out = await sharp(data).extract(region).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer();
    return out.toString('base64');
  } catch {
    return base64;
  }
}

/** The design as a pose guide: greyscale and heavily blurred, so position and silhouette stay but markings go. Falls back to null. */
export const POSE_GUIDE_BLUR = 25;
export async function blurredPoseGuide(base64: string): Promise<string | null> {
  try {
    const sharp = (await import('sharp')).default;
    const out = await sharp(Buffer.from(base64, 'base64')).rotate().resize({ width: 1024, withoutEnlargement: true }).greyscale().blur(POSE_GUIDE_BLUR).jpeg({ quality: 85 }).toBuffer();
    return out.toString('base64');
  } catch {
    return null;
  }
}
