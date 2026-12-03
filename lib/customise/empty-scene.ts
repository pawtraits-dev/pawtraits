/**
 * Admin consistency test only: the design with its animal painted out ("empty scene"), made once per
 * design and kept in Cloudinary. Gemini then paints the customer's pet into a picture that has no
 * look-alike animal to copy. Customers are not affected.
 */
import { v2 as cloudinary } from 'cloudinary';
import { generateWithUsage } from '@/lib/ai/usage';
import { paintingRequest, imageFrom, sniffImageType } from '@/lib/customise/painting';
import type { SubjectLike } from '@/lib/catalog/slots';

export const EMPTY_SCENE_FOLDER = 'pawtraits/consistency-tests/empty-scenes';

export const EMPTY_SCENE_PROMPT = 'Remove every animal from this painting. Fill where they were with what would naturally be behind them (the bath water, foam, background), in exactly the same painting style, lighting and colours. Change nothing else. Same size and shape.';

export const GENERIC_POSE_WORDS = 'in the same place and pose as the animal you removed';

/**
 * Where and how the design's animal sat, in words, from its composition analysis (image_catalog.subjects):
 * the primary subject's pose, gaze and expression (poseDescription, e.g. "sitting, camera gaze, happy") and position.
 * Without a subject, generic words.
 */
export function poseWordsOf(subjects: SubjectLike[] | null | undefined): string {
  const list = Array.isArray(subjects) ? subjects : [];
  const s = list.find((x) => x?.isPrimary) ?? list[0];
  const pose = (s?.poseDescription ?? '').toString().replace(/\s+/g, ' ').trim();
  const position = (s?.position ?? '').toString().replace(/\s+/g, ' ').trim();
  if (!pose && !position) return GENERIC_POSE_WORDS;
  const parts = [pose && `posed ${pose}`, position && `in the ${position} of the picture`].filter(Boolean);
  return `${parts.join(', ')}, where the removed animal was`;
}

export function emptyScenePublicId(catalogImageId: string): string {
  return `${EMPTY_SCENE_FOLDER}/${catalogImageId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function emptySceneUrl(catalogImageId: string): string {
  return `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/${emptyScenePublicId(catalogImageId)}`;
}

export interface EmptyScene { base64: string; url: string; cached: boolean }

/** The cached empty scene for this design, or null (a plain fetch of its delivery URL: HEAD first, then the image) */
export async function cachedEmptyScene(catalogImageId: string): Promise<{ base64: string; url: string } | null> {
  try {
    const url = emptySceneUrl(catalogImageId);
    const head = await fetch(url, { method: 'HEAD' });
    if (!head.ok) return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    return { base64: Buffer.from(await res.arrayBuffer()).toString('base64'), url };
  } catch {
    return null;
  }
}

/**
 * The design with every animal removed. Checks the Cloudinary cache first (one Gemini call per design, ever).
 * Caller configures cloudinary. Throws when Gemini returns no image.
 */
export async function emptySceneOf(
  ai: { models: { generateContent: (req: any) => Promise<any> } },
  designBase64: string,
  catalogImageId: string,
  opts: { model: string; aspectRatio?: string; imageSize?: string; testId?: string; cached?: { base64: string; url: string } | null },
): Promise<EmptyScene> {
  const hit = opts.cached === undefined ? await cachedEmptyScene(catalogImageId) : opts.cached;
  if (hit) return { ...hit, cached: true };
  const mime = sniffImageType(Buffer.from(designBase64, 'base64'), 'image/jpeg');
  const req = { ...paintingRequest({ prompt: EMPTY_SCENE_PROMPT, catalogImageData: designBase64, petImageData: [], aspectRatio: opts.aspectRatio, imageSize: opts.imageSize, catalogMimeType: mime }), model: opts.model };
  const response = await generateWithUsage(ai, { feature: 'consistency-test', imageId: catalogImageId, meta: { testId: opts.testId ?? null, variant: 'empty-scene-source', repeat: 0, aspectRatio: opts.aspectRatio ?? null } }, req);
  const base64 = imageFrom(response);
  if (!base64) throw new Error(`The empty scene came back with no image (${response?.candidates?.[0]?.finishReason || 'no reason given'})`);
  const up: any = await new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream({ public_id: emptyScenePublicId(catalogImageId), resource_type: 'image', tags: ['consistency-test', 'empty-scene'], overwrite: true },
      (e, r) => (e ? reject(e) : resolve(r))).end(Buffer.from(base64, 'base64'));
  });
  return { base64, url: up.secure_url, cached: false };
}
