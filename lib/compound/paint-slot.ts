/**
 * Compound designs: paint ONE customer pet into ONE slot picture (server only). The same steps as the single-pet
 * painting in lib/customise/generate-job.ts (generateCustomImage), with the slot's source design as the design, and
 * none of its later steps (kit, slogan, words, caption, frame). One Gemini call, and at most one likeness description.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { v2 as cloudinary } from 'cloudinary';
import { generateWithUsage } from '@/lib/ai/usage';
import { describePetForPainting, readStoredLikeness, type PetLikeness } from '@/lib/customise/describe-pet';
import { designReference, fetchImage, geminiService, lookupDesign, prepareDesign, type ImageInput, type PetUpload } from '@/lib/customise/generate-job';
import { originalReferenceFor } from '@/lib/customise/original-reference';
import { buildLikenessCropPrompt, buildPaintingPrompt, imageFrom, paintingRequest, type PaintingPromptVersion } from '@/lib/customise/painting';
import { cropPetPhoto } from '@/lib/customise/pet-crop';

const ORIGINAL_REFERENCE_TIMEOUT_MS = 7000;
export const SLOT_PAINTING_FOLDER = 'customer-custom-images';

export interface PaintSlotInput {
  customImageId: string;
  slotSourceId: string;
  petImageUrl: string;
  petUpload: PetUpload | null;
  pet: any | null;
  promptVersion: PaintingPromptVersion;
}
export interface PaintedSlot { publicId: string; secureUrl: string; width: number; height: number; prompt: string; model: string; imageSize: string; likenessUsed: boolean; cropped: boolean; likeness: PetLikeness | null }

function uploadPng(buffer: Buffer, folder: string): Promise<any> {
  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream({ resource_type: 'image', folder }, (error, result) => (error ? reject(error) : resolve(result)))
      .end(buffer);
  });
}

export async function paintSlot(db: SupabaseClient, input: PaintSlotInput): Promise<PaintedSlot> {
  const { customImageId, slotSourceId, petUpload, pet, promptVersion } = input;
  const { data: catalogImage, error } = await lookupDesign(db, slotSourceId);
  if (error || !catalogImage) throw new Error(`Slot picture ${slotSourceId} was not found`);
  const prepared = await prepareDesign(db, catalogImage, slotSourceId);
  if (!prepared.catalogImageUrl || !prepared.designRef) throw new Error('Slot picture has no image to paint from');
  const aspectRatio: string | undefined = (catalogImage as any).formats?.aspect_ratio;
  const themeName = (catalogImage as any).themes?.name || 'Custom';
  const styleName = (catalogImage as any).styles?.name || 'Portrait';
  const designBreedName = (catalogImage as any).breeds?.name || 'Pet';
  const customerBreedName: string | undefined = pet?.breeds?.name;

  // The pet photo: Cloudinary's 1024 px copy of an upload, else the saved pet's photo
  const photoPromise: Promise<ImageInput> = (async () => {
    if (!petUpload) return fetchImage(input.petImageUrl);
    const stored = await petUpload.stored;
    if (!stored?.secure_url) throw new Error('Pet photo upload failed');
    return fetchImage(stored.secure_url);
  })();
  photoPromise.catch(() => {});

  // Likeness first: the saved description, else describe the photo now. Never throws; null = paint without it.
  const likenessPromise: Promise<PetLikeness | null> = promptVersion === 'likeness'
    ? (async () => readStoredLikeness(pet?.ai_analysis_data) ?? describePetForPainting(await photoPromise, { customerImageId: customImageId }))().catch(() => null)
    : Promise.resolve(null);

  // The original upload this slot picture was made from (7 s cap; any failure = the slot picture itself)
  const originalPromise: Promise<{ image: ImageInput } | null> = promptVersion === 'likeness'
    ? Promise.race([
        (async () => {
          const ref = await originalReferenceFor(db, slotSourceId);
          return ref ? { image: await designReference(ref.url) } : null;
        })().catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), ORIGINAL_REFERENCE_TIMEOUT_MS)),
      ])
    : Promise.resolve(null);

  const [design, photo] = await Promise.all([prepared.designRef, photoPromise]);
  const [likeness, original] = await Promise.all([likenessPromise, originalPromise]);

  let petData = photo.data;
  let petMime: string | undefined;
  let cropped = false;
  if (promptVersion === 'likeness' && likeness?.box) {
    const c = await cropPetPhoto(photo.data, likeness.box);
    if (c !== photo.data) { petData = c; petMime = 'image/jpeg'; cropped = true; }
  }

  const ai = pet?.ai_analysis_data;
  const petCharacteristics = ai ? {
    pose: ai.physical_characteristics?.pose, gaze: ai.physical_characteristics?.gaze, expression: ai.physical_characteristics?.expression,
    detectedBreed: ai.breed_detected, detectedCoat: ai.coat_detected,
  } : undefined;
  const prompt = cropped
    ? buildLikenessCropPrompt({ variationPromptTemplate: prepared.variationPromptTemplate, aspectRatio, customerBreedName, designBreedName, likeness })
    : buildPaintingPrompt({
        variationPromptTemplate: prepared.variationPromptTemplate, aspectRatio, petCount: 1, themeName, styleName,
        breedName: customerBreedName || designBreedName, petCharacteristics, promptVersion, likeness, customerBreedName, designBreedName,
      });

  const request = paintingRequest({
    prompt,
    catalogImageData: (original?.image ?? design).data,
    petImageData: [petData],
    aspectRatio,
    ...(original ? { catalogMimeType: original.image.mimeType } : {}),
    ...(petMime ? { petMimeTypes: [petMime] } : {}),
  });
  const response = await generateWithUsage((geminiService as any).ai, { feature: 'customer-painting', customerImageId: customImageId }, request);
  const base64 = imageFrom(response);
  if (!base64) throw new Error('No image data in Gemini response');
  const uploaded = await uploadPng(Buffer.from(base64, 'base64'), SLOT_PAINTING_FOLDER);
  return {
    publicId: uploaded.public_id, secureUrl: uploaded.secure_url, width: uploaded.width, height: uploaded.height,
    prompt, model: request.model, imageSize: request.config.imageConfig.imageSize, likenessUsed: !!likeness, cropped, likeness: likeness ?? null,
  };
}
