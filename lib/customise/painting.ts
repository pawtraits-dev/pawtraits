import { buildMultiSubjectReplacementPrompt, VariationPromptBuilder, type SlotReplacement } from '@/lib/variation-prompt-builder';
import type { PetLikeness } from '@/lib/customise/describe-pet';
import { GEMINI_IMAGE_MODELS, GEMINI_IMAGE_SIZES, geminiImageConfig, ratioOfImage } from '@/lib/gemini-models';

/**
 * The customer painting request (customise page), in one place so the admin size test
 * (/admin/size-test) sends exactly what customers send, at whatever size it's comparing.
 */

/** Size of customer previews. 1K is quicker on a phone; the 4K print master is made on purchase. */
export const CUSTOMER_PREVIEW_SIZE = process.env.GEMINI_CUSTOMER_PREVIEW_SIZE || GEMINI_IMAGE_SIZES.preview;

export interface PaintingPromptInput {
  variationPromptTemplate?: string;
  aspectRatio?: string;
  sizeInstruction?: string;
  slotPlan?: SlotReplacement[];
  petCount: number;
  themeName: string;
  styleName: string;
  breedName: string;
  petCharacteristics?: { pose?: string; gaze?: string; expression?: string; detectedBreed?: string; detectedCoat?: string };
  /** 'likeness' (default): the customer's pet comes first. 'classic': the prompt used before 3 Dec 2026. */
  promptVersion?: PaintingPromptVersion;
  /** The customer's pet in words (single pet, likeness version) */
  likeness?: PetLikeness | null;
  /** The customer's pet's breed (saved pet or detected) and the design's breed, for the likeness prompt */
  customerBreedName?: string;
  designBreedName?: string;
}

export type PaintingPromptVersion = 'likeness' | 'classic';

/** The setting painting_prompt_version: anything but 'classic' (missing, bad value, read error) means 'likeness' */
export function parsePaintingPromptVersion(value: unknown): PaintingPromptVersion {
  return value === 'classic' ? 'classic' : 'likeness';
}

export interface LikenessPromptInput {
  variationPromptTemplate?: string;
  aspectRatio?: string;
  sizeInstruction?: string;
  customerBreedName?: string;
  designBreedName?: string;
  likeness?: PetLikeness | null;
}

/** True when both breeds are known and the same (case-insensitive) */
export function sameBreedName(a?: string, b?: string): boolean {
  const n = (x?: string) => (x ?? '').trim().toLowerCase();
  return !!n(a) && n(a) === n(b);
}

/** Said before the design's preservation list, so its description of the original animal is not followed */
export const IGNORE_ORIGINAL_ANIMAL = 'Keep these from the reference. Ignore anything in this list that describes the original animal\u2019s colours, markings, breed or age: those come from the customer\u2019s pet.';

const FALLBACK_KEEP = `- The background, composition, framing and camera angle
- The lighting, shadows and highlights
- The props, objects, outfit and scenery
- The colour palette and mood
- The artistic style, brushwork and texture`;

function likenessBlock(l: PetLikeness): string {
  const line = (label: string, v: string) => (v ? `\n- ${label}: ${v}` : '');
  const coat = [l.coat_colours, l.coat_pattern, l.coat_length_texture].filter(Boolean).join('; ');
  const ageBuild = [l.age, l.build].filter(Boolean).join('; ');
  return `What this pet looks like (from its photo):${line('Summary', l.summary)}${line('Coat', coat)}${line('Face', l.face)}${line('Eyes', l.eyes)}${line('Ears', l.ears)}${line('Body markings', l.body_markings)}${line('Age and build', ageBuild)}${line('Distinctive', l.distinctive)}`;
}

/** Marking-strength rules, in the likeness section of the live prompt and of the experiment prompts */
export const MARKING_RULES = [
  '- Paint markings exactly as strong, as large and as placed as in the photo. A faint marking stays faint, and where the photo has solid colour, keep it solid.',
  '- Do not add markings the photo does not show.',
  '- Do not make the pet look more like a typical example of its breed: copy THIS face, its shape and its expression.',
].join('\n');

function formatLine(p: { aspectRatio?: string; sizeInstruction?: string }): string {
  let orientation = '';
  if (p.aspectRatio) {
    const [w, h] = p.aspectRatio.split(':').map(Number);
    orientation = w > h ? 'landscape' : h > w ? 'portrait' : 'square';
  }
  const format = p.aspectRatio ? `Output ${p.aspectRatio} ${orientation}, the same shape as the reference.` : 'Output the same shape as the reference.';
  return `- ${format}${p.sizeInstruction ? ` ${p.sizeInstruction}` : ''}`;
}

/** Section 1 of the likeness prompts. `opening` is the bullet about the animal in the reference; `describe` leaves out the written description. */
function likenessSection(p: { customerBreedName?: string; likeness?: PetLikeness | null }, opening: string, describe = true): string {
  return `1. LIKENESS: THIS PET, NOT THE ONE IN THE REFERENCE
${opening}
- Copy from the customer's photo, exactly: coat colours and where each colour falls; the shape and width of any facial blaze, mask or muzzle colour; eye colour; ear shape, set and colour; chest, leg and paw markings; coat length and texture; age (a puppy or kitten stays a puppy or kitten); build (stocky, slender, fluffy), within the reference's pose and outfit; anything distinctive.
${MARKING_RULES}
- Ignore collars, harnesses, clothes, toys, people and other animals in the photo.
- Keep the breed of the customer's pet: ${p.customerBreedName?.trim() || 'as in the photo'}.${describe && p.likeness ? `\n${likenessBlock(p.likeness)}` : ''}${describe ? "\n- If the photo and the description disagree, the photo wins." : ''}`;
}

const DIFFERENT_INDIVIDUAL = "- The animal in the reference is a different individual, even if it is the same breed or looks very alike. Do NOT keep its colours, markings, face pattern or age.";

/**
 * Single-pet prompt, likeness first: (1) this pet's own look, (2) the reference's pose and position,
 * (3) the reference's setting, props, lighting and style, (4) the format (aspect ratio, said once).
 */
export function buildLikenessPrompt(p: LikenessPromptInput): string {
  return `You are Pawcasso, a portrait painter. You are given TWO images:
1. REFERENCE (first image): a finished painting. Use it for the pose, position in the frame, setting, props, outfit, lighting and painting style.
2. THE CUSTOMER'S PET (second image): a photo of the owner's own pet. Use it for everything about how the animal looks.

Paint the customer's pet into the reference painting. The owner must recognise their own pet instantly. That matters more than anything else.

${likenessSection(p, DIFFERENT_INDIVIDUAL)}

2. POSE AND POSITION FROM THE REFERENCE
- Same pose, head angle, body orientation, leg and tail placement, size and position in the frame as the reference animal, adjusted only as this pet's own body shape needs.
- Do not copy the pose, background or framing of the customer's photo.

3. SETTING AND STYLE FROM THE REFERENCE
${IGNORE_ORIGINAL_ANIMAL}
${p.variationPromptTemplate || FALLBACK_KEEP}
- Paint the pet in the same medium, brushwork, palette treatment and lighting as the reference, so it belongs in the picture. It must not look pasted in or photographic (unless the reference is a photograph).

4. FORMAT
${formatLine(p)}

Before you finish, check: would the owner say "that's my pet"? Check the face markings, coat colours and age against the photo. If not, fix the pet, not the background.`;
}

export type LikenessExperimentKind = 'crop' | 'empty-scene' | 'empty-scene-pose';

export interface LikenessExperimentInput extends LikenessPromptInput {
  /** Where the removed animal sat, in words (empty-scene kinds) */
  poseWords?: string;
  /** false: leave out the written "What this pet looks like" block */
  withDescription?: boolean;
}

/**
 * Admin consistency test only. The likeness prompt, but describing the images actually sent, in order:
 *  crop:             1 design, 2 the pet photo cropped close
 *  empty-scene:      1 the design with its animal removed, 2 the pet photo cropped close
 *  empty-scene-pose: 1 empty scene, 2 a blurred greyscale pose guide, 3 the pet photo cropped close
 */
export function buildLikenessExperimentPrompt(kind: LikenessExperimentKind, p: LikenessExperimentInput): string {
  const describe = p.withDescription !== false;
  if (kind === 'crop') {
    const body = buildLikenessPrompt({ ...p, likeness: describe ? p.likeness : null });
    const withoutRule = describe ? body : body.replace('\n- If the photo and the description disagree, the photo wins.', '');
    return withoutRule.replace("2. THE CUSTOMER'S PET (second image): a photo of the owner's own pet.", "2. THE CUSTOMER'S PET (second image): a photo of the owner's own pet, cropped close to the pet.");
  }
  const pose = p.poseWords?.trim() || 'in the same place and pose as the animal you removed';
  const pose3 = kind === 'empty-scene-pose';
  const images = pose3
    ? `You are given THREE images:
1. THE EMPTY PAINTING (first image): a finished painting with no animal in it. Use it for the setting, props, lighting and painting style.
2. POSE GUIDE (second image): a deliberately blurred greyscale picture. It only shows where and how the animal sits. Ignore its colours and markings completely: it is blurred on purpose and says nothing about how the customer's pet looks.
3. THE CUSTOMER'S PET (third image): a photo of the owner's own pet, cropped close to the pet. Use it for everything about how the animal looks.`
    : `You are given TWO images:
1. THE EMPTY PAINTING (first image): a finished painting with no animal in it. Use it for the setting, props, lighting and painting style.
2. THE CUSTOMER'S PET (second image): a photo of the owner's own pet, cropped close to the pet. Use it for everything about how the animal looks.`;
  const props = p.variationPromptTemplate
    ? `\nProps that sat on or around the animal before (from the design's description) go back on the pet (ignore anything in this list that describes the original animal\u2019s colours, markings, breed or age):\n${p.variationPromptTemplate}`
    : '';
  const poseSource = pose3 ? ' Use the blurred pose guide (second image) to place and pose the pet; ignore its colours and markings.' : '';
  return `You are Pawcasso, a portrait painter. ${images}

The first image is a painting with no animal in it. Paint the customer's pet into it, ${pose}, as if it had always been there: same painting style, brushwork, lighting.${props}
The owner must recognise their own pet instantly. That matters more than anything else.

${likenessSection(p, "- There is no animal in the first image to copy. Everything about how the animal looks comes from the customer's photo.", describe)}

2. POSE AND POSITION
- Place and pose the pet like this: ${pose}.${poseSource}
- Do not copy the pose, background or framing of the customer's photo.

3. SETTING AND STYLE FROM THE EMPTY PAINTING
${IGNORE_ORIGINAL_ANIMAL}
${p.variationPromptTemplate || FALLBACK_KEEP}
- Paint the pet in the same medium, brushwork, palette treatment and lighting as the painting, so it belongs in the picture. It must not look pasted in or photographic (unless the painting is a photograph).

4. FORMAT
${formatLine(p).replace('the reference', 'the first image')}

Before you finish, check: would the owner say "that's my pet"? Check the face markings, coat colours and age against the photo. If not, fix the pet, not the background.`;
}

/**
 * Live single-pet prompt when the pet photo is cropped close and the reference is the design's original upload
 * (likeness version). Exactly the consistency test's "crop" prompt, with the written description.
 */
export function buildLikenessCropPrompt(p: LikenessPromptInput): string {
  return buildLikenessExperimentPrompt('crop', { ...p, withDescription: true });
}

const promptBuilder = new VariationPromptBuilder();

export function buildPaintingPrompt(p: PaintingPromptInput): string {
  // Several pets always get the multi-pet prompt. Without the design's per-pet details (older
  // designs) the places are simply left to right; the single-pet prompt ("you are given TWO
  // images") must never be used with three or more images: Gemini then pastes the photos in.
  if (p.petCount > 1) {
    const slots = p.slotPlan && p.slotPlan.length === p.petCount ? p.slotPlan
      : Array.from({ length: p.petCount }, (_, i) => ({
          label: p.petCount === 2 ? (i === 0 ? 'Left' : 'Right') : `Pet ${i + 1}`,
          now: p.petCount === 2 ? `the pet on the ${i === 0 ? 'left' : 'right'}` : 'a pet',
        }));
    return buildMultiSubjectReplacementPrompt({
      compositionTemplate: p.variationPromptTemplate, aspectRatio: p.aspectRatio, sizeInstruction: p.sizeInstruction, slots,
      likenessFirst: parsePaintingPromptVersion(p.promptVersion) === 'likeness',
      metadata: { themeName: p.themeName, styleName: p.styleName, formatName: 'portrait' },
    });
  }
  if (parsePaintingPromptVersion(p.promptVersion) === 'likeness') {
    return buildLikenessPrompt({
      variationPromptTemplate: p.variationPromptTemplate, aspectRatio: p.aspectRatio, sizeInstruction: p.sizeInstruction,
      customerBreedName: p.customerBreedName, designBreedName: p.designBreedName, likeness: p.likeness,
    });
  }
  return promptBuilder.buildSubjectReplacementPrompt({
    compositionTemplate: p.variationPromptTemplate,
    aspectRatio: p.aspectRatio,
    sizeInstruction: p.sizeInstruction,
    metadata: { breedName: p.breedName, themeName: p.themeName, styleName: p.styleName, formatName: 'portrait', petCharacteristics: p.petCharacteristics },
  });
}

const strip = (b64: string) => (b64.startsWith('data:') ? b64.split(',')[1] : b64);

/** generateContent request: prompt, the design, then each pet photo */
export function paintingRequest(opts: { prompt: string; catalogImageData: string; petImageData: string[]; aspectRatio?: string; imageSize?: string; catalogMimeType?: string; petMimeTypes?: string[] }) {
  const catalog = strip(opts.catalogImageData);
  return {
    model: GEMINI_IMAGE_MODELS.pro,
    contents: [
      { text: opts.prompt },
      { inlineData: { mimeType: opts.catalogMimeType || 'image/png', data: catalog } },
      ...opts.petImageData.map((d, i) => ({ inlineData: { mimeType: opts.petMimeTypes?.[i] || 'image/png', data: strip(d) } })),
    ],
    config: {
      responseModalities: ['IMAGE', 'TEXT'],
      ...geminiImageConfig(opts.aspectRatio || ratioOfImage(catalog), opts.imageSize ?? CUSTOMER_PREVIEW_SIZE),
    },
  };
}

/** The first image in a Gemini response, as base64 */
export function imageFrom(response: any): string | null {
  for (const part of response?.candidates?.[0]?.content?.parts ?? []) if (part?.inlineData?.data) return part.inlineData.data;
  return null;
}

/** Image type from its first bytes (Gemini wants the right mimeType) */
export function sniffImageType(buf: Buffer, fallback = 'image/png'): string {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('latin1');
    if (/^hei|^hev|^mif/.test(brand)) return 'image/heic';
  }
  return fallback.split(';')[0] || 'image/png';
}
