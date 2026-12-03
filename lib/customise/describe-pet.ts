/**
 * Describe the customer's own pet in words BEFORE it is painted (server only).
 *
 * Gemini paints the pet into the design from two pictures. When the design's animal looks like the
 * customer's (the same breed, say), it can keep the design animal's markings instead of the customer's.
 * A written description of THIS pet (coat colours, face blaze, eyes, ears, age) goes into the prompt
 * (lib/customise/painting.ts, buildLikenessPrompt) so the painter has it in words as well as in the photo.
 *
 * One Claude Haiku call, 8 seconds at most. Any error, timeout or unusable reply gives null and the
 * painting simply goes ahead without a description. Never throws; never logs the photo.
 * The description is stored on the customisation (customer_custom_images.metadata.likeness).
 */
import Anthropic from '@anthropic-ai/sdk';
import { createWithUsage } from '@/lib/ai/usage';
import { MODEL } from '@/lib/customise/detect-breed';

/** The main pet's box in the photo, as fractions (0 to 1) of the photo, top-left origin */
export interface PetBox { x: number; y: number; w: number; h: number }

export interface PetLikeness {
  animal: 'dog' | 'cat' | 'other';
  age: '' | 'puppy' | 'kitten' | 'young' | 'adult' | 'senior';
  coat_colours: string;
  coat_pattern: string;
  coat_length_texture: string;
  face: string;
  eyes: string;
  ears: string;
  body_markings: string;
  build: string;
  distinctive: string;
  summary: string;
  /** Optional: where the main pet is in the photo (used by the admin consistency test's close crop) */
  box?: PetBox;
}

export const BOX_MIN_SIDE = 0.05;

/** A box from a model reply: finite numbers, inside 0..1, at least 5% of the photo wide and high; otherwise undefined */
export function parseBox(v: any): PetBox | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const [x, y, w, h] = [v.x, v.y, v.w, v.h].map((n) => (typeof n === 'number' ? n : typeof n === 'string' && n.trim() !== '' ? Number(n) : NaN));
  if (![x, y, w, h].every(Number.isFinite)) return undefined;
  if (x < 0 || y < 0 || x > 1 || y > 1 || w > 1 || h > 1 || x + w > 1.0001 || y + h > 1.0001) return undefined;
  if (w <= BOX_MIN_SIDE || h <= BOX_MIN_SIDE) return undefined;
  return { x, y, w, h };
}

export const LIKENESS_FIELD_MAX = 200;
export const LIKENESS_TIMEOUT_MS = 8000;

const TEXT_FIELDS = ['coat_colours', 'coat_pattern', 'coat_length_texture', 'face', 'eyes', 'ears', 'body_markings', 'build', 'distinctive', 'summary'] as const;
const AGES = ['puppy', 'kitten', 'young', 'adult', 'senior'] as const;

const clean = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, LIKENESS_FIELD_MAX) : '');

/** A likeness object (from a model reply or from stored data) tidied up; null unless it has a summary and a face or coat colours */
export function cleanLikeness(v: any): PetLikeness | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: any = {};
  for (const f of TEXT_FIELDS) out[f] = clean(v[f]);
  const age = clean(v.age).toLowerCase();
  out.age = (AGES as readonly string[]).includes(age) ? age : '';
  const animal = clean(v.animal).toLowerCase();
  out.animal = animal === 'dog' || animal === 'cat' ? animal : 'other';
  if (!out.summary || !(out.face || out.coat_colours)) return null;
  const box = parseBox(v.box);
  if (box) out.box = box;
  return out as PetLikeness;
}

/** The model's reply as a likeness. Tolerates code fences and stray text; null when there is no usable JSON. */
export function parseLikenessReply(text: string): PetLikeness | null {
  const m = /\{[\s\S]*\}/.exec(text || '')?.[0];
  if (!m) return null;
  try { return cleanLikeness(JSON.parse(m)); } catch { return null; }
}

/** A likeness already stored (customisation metadata, or a saved pet's analysis data); null when absent or unusable */
export function readStoredLikeness(source: any): PetLikeness | null {
  return cleanLikeness(source?.likeness);
}

export const LIKENESS_QUESTION = `You are helping a painter paint THIS exact pet so its owner recognises it at once. Look only at the main pet in the photo. Describe what makes this individual animal look like itself, as precisely as a portrait painter needs: the exact coat colours (say "dark chocolate brown" rather than "dark" if that is what you see; if the light makes a colour uncertain, say which you think is most likely), where each colour is, muzzle colour, eye colour, ear shape, set and colour, chest, leg and paw markings, tail, coat length and texture, age (a puppy or kitten must stay young), size and build, and anything distinctive (a split face, a spot, a scar, odd-coloured eyes).
For EVERY marking say how far it reaches, how wide it is, and how strong or faint it is ("faint", "barely visible", "bold"). A painter will paint exactly what you write, so a faint marking must be called faint.
Say explicitly where there is NO white and NO marking, for example "forehead solid liver, no white" or "muzzle plain grey, no spots". Do not use breed-standard terms such as "blaze" or "ticked" unless they clearly apply to what you see. Do not describe what a typical animal of this breed looks like: describe only this one.
Do not describe the background, the pose or the photo quality. Do not describe collars, harnesses, clothes, toys, people or other animals.
Also give the box around the main pet (the whole animal as visible), as fractions of the photo: x and y are the top-left corner, w and h the width and height, each between 0 and 1.
Reply with JSON only, in this shape (each text field under 200 characters):
{"animal": "dog|cat|other", "age": "puppy|kitten|young|adult|senior", "coat_colours": "...", "coat_pattern": "...", "coat_length_texture": "...", "face": "...", "eyes": "...", "ears": "...", "body_markings": "...", "build": "...", "distinctive": "...", "summary": "one sentence, under 40 words", "box": {"x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0}}`;

const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BASE64_CHARS = 5_000_000; // Claude's 5 MB image limit counts the base64 text

let client: Anthropic | null = null;

export async function describePetForPainting(
  photo: { data: string; mimeType: string },
  opts: { timeoutMs?: number; customerImageId?: string | null } = {},
): Promise<PetLikeness | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const apiKey = process.env.CLAUDE_API_KEY || process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return null;
    const mediaType = (photo.mimeType || '').split(';')[0].trim().toLowerCase();
    const data = photo.data.startsWith('data:') ? photo.data.split(',')[1] ?? '' : photo.data;
    if (!MEDIA_TYPES.includes(mediaType) || !data || data.length > MAX_BASE64_CHARS) return null;

    client ??= new Anthropic({ apiKey, timeout: LIKENESS_TIMEOUT_MS, maxRetries: 0 }); // the request itself stops at the timeout too
    const call = createWithUsage<any>(client, { feature: 'pet-likeness', customerImageId: opts.customerImageId ?? null }, {
      model: MODEL, max_tokens: 900,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
        { type: 'text', text: LIKENESS_QUESTION },
      ] }],
    });
    call.catch(() => {}); // a late failure after the timeout is not an unhandled rejection
    const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), opts.timeoutMs ?? LIKENESS_TIMEOUT_MS); });
    const res = await Promise.race([call, timeout]);
    if (!res) return null;
    const text = (res.content ?? []).map((c: any) => (c.type === 'text' ? c.text : '')).join('');
    return parseLikenessReply(text);
  } catch (err) {
    console.warn('describePetForPainting failed', err instanceof Error ? err.message : 'error');
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
