import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { v2 as cloudinary } from 'cloudinary';
import { requireAdmin, serviceClient } from '@/lib/qr/server';
import { buildPaintingPrompt, buildLikenessExperimentPrompt, paintingRequest, imageFrom, CUSTOMER_PREVIEW_SIZE, parsePaintingPromptVersion, sniffImageType, type LikenessExperimentKind } from '@/lib/customise/painting';
import { cropPetPhoto, blurredPoseGuide } from '@/lib/customise/pet-crop';
import { emptySceneOf, cachedEmptyScene, poseWordsOf } from '@/lib/customise/empty-scene';
import { originalReferenceFor } from '@/lib/customise/original-reference';
import { cleanPictureId } from '@/lib/captions/server';
import { subjectsOf } from '@/lib/catalog/slots-server';
import { describePetForPainting } from '@/lib/customise/describe-pet';
import { getSetting } from '@/lib/app-settings';
import { buildFocusedPaintingPrompt } from '@/lib/customise/focused-prompt';
import { generateWithUsage, geminiTokens } from '@/lib/ai/usage';
import { GEMINI_IMAGE_MODELS, NANO_BANANA_3, NANO_BANANA_2_1, thinkingConfigFor } from '@/lib/gemini-models';
import { costOf } from '@/lib/ai/prices';

export const maxDuration = 300;

/**
 * Admin consistency test: one design and one pet photo, painted several times with each of a few
 * set-ups (model, design image, prompt), side by side. Shows whether a change makes the swap more
 * faithful and more repeatable before it goes near customers. Results go to pawtraits/consistency-tests.
 */
const FOLDER = 'pawtraits/consistency-tests';
const LIVE_MODEL = GEMINI_IMAGE_MODELS.pro; // Nano Banana 3 with minimal thinking since 10 Dec 2026 (added by generateWithUsage)
const NB3_MODEL = NANO_BANANA_3;
const PREV_MODEL = NANO_BANANA_2_1;
const OLD_MODEL = 'gemini-3-pro-image';

type DesignImage = 'live' | 'clean' | 'empty' | 'original';
type PromptKind = 'live' | 'focused' | 'classic' | 'crop' | 'crop-no-words' | 'empty' | 'empty-no-words' | 'empty-pose' | 'empty-pose-no-words';
/** photo: what the pet image is ('crop' = cropped close to the pet); guide: a blurred pose guide goes between the design and the photo; thinking: Gemini thinking level ('default' = send none, the model's own default; unset = whatever the live rule adds for this model) */
type Variant = { label: string; model: string; design: DesignImage; prompt: PromptKind; photo?: 'full' | 'crop'; guide?: boolean; thinking?: 'minimal' | 'medium' | 'high' | 'default' };
/** The SDK's enum (its wire values are upper case) for each level we offer */
const THINKING_LEVELS = { minimal: ThinkingLevel.MINIMAL, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH } as const;
/** The thinking level a set-up really sends: its own, 'default' (none), or what the live rule adds for its model (undefined = none) */
function effectiveThinking(v: Variant): string | undefined {
  if (v.thinking) return v.thinking;
  return thinkingConfigFor(v.model)?.thinkingLevel?.toLowerCase();
}
const VARIANTS: Record<string, Variant> = {
  live: { label: 'As live now', model: LIVE_MODEL, design: 'live', prompt: 'live' },
  prev: { label: 'Nano Banana 2.1 (previous), as live', model: PREV_MODEL, design: 'live', prompt: 'live' },
  nb3: { label: "Nano Banana 3, as live, model's default thinking", model: NB3_MODEL, design: 'live', prompt: 'live', thinking: 'default' },
  'nb3-medium': { label: 'Nano Banana 3, as live, medium thinking', model: NB3_MODEL, design: 'live', prompt: 'live', thinking: 'medium' },
  'nb3-minimal': { label: 'Nano Banana 3, as live, minimal thinking', model: NB3_MODEL, design: 'live', prompt: 'live', thinking: 'minimal' },
  'live-minimal': { label: 'Nano Banana 2.1 (previous), as live, minimal thinking', model: PREV_MODEL, design: 'live', prompt: 'live', thinking: 'minimal' },
  classic: { label: 'Classic prompt (before 3 Dec 2026)', model: LIVE_MODEL, design: 'live', prompt: 'classic' },
  clean: { label: 'Clean design image', model: LIVE_MODEL, design: 'clean', prompt: 'live' },
  'clean-focused': { label: 'Clean design + focused prompt', model: LIVE_MODEL, design: 'clean', prompt: 'focused' },
  old: { label: 'Old model (3 Pro Image), as live', model: OLD_MODEL, design: 'live', prompt: 'live' },
  'old-clean-focused': { label: 'Old model + clean design + focused prompt', model: OLD_MODEL, design: 'clean', prompt: 'focused' },
  'likeness-crop': { label: 'Likeness + pet photo cropped close', model: LIVE_MODEL, design: 'live', prompt: 'crop', photo: 'crop' },
  'crop-no-words': { label: 'Pet cropped close, no written description', model: LIVE_MODEL, design: 'live', prompt: 'crop-no-words', photo: 'crop' },
  'original-crop': { label: 'Original upload of this design + pet cropped close', model: LIVE_MODEL, design: 'original', prompt: 'crop', photo: 'crop' },
  'original-crop-no-words': { label: 'Original upload + pet cropped close, no written description', model: LIVE_MODEL, design: 'original', prompt: 'crop-no-words', photo: 'crop' },
  'empty-scene': { label: 'Animal removed from design + pet cropped close', model: LIVE_MODEL, design: 'empty', prompt: 'empty', photo: 'crop' },
  'empty-scene-no-words': { label: 'Animal removed + pet cropped close, no written description', model: LIVE_MODEL, design: 'empty', prompt: 'empty-no-words', photo: 'crop' },
  'empty-scene-pose': { label: 'Animal removed + blurred pose guide + pet cropped close', model: LIVE_MODEL, design: 'empty', prompt: 'empty-pose', photo: 'crop', guide: true },
  'empty-scene-pose-no-words': { label: 'Animal removed + blurred pose guide + pet cropped close, no written description', model: LIVE_MODEL, design: 'empty', prompt: 'empty-pose-no-words', photo: 'crop', guide: true },
};
/** "As live now" when customers get the likeness version: the design's original upload, the pet cropped close, the crop prompt with the written description */
const LIVE_LIKENESS: Variant = { ...VARIANTS.live, design: 'original', prompt: 'crop', photo: 'crop' };
/** Set-ups that are "as live" apart from the model and thinking level: they follow the live prompt version the same way */
const AS_LIVE_KEYS = new Set(['live', 'prev', 'nb3', 'nb3-medium', 'nb3-minimal', 'live-minimal']);
const EXPERIMENT_KIND: Partial<Record<PromptKind, { kind: LikenessExperimentKind; words: boolean }>> = {
  crop: { kind: 'crop', words: true }, 'crop-no-words': { kind: 'crop', words: false },
  empty: { kind: 'empty-scene', words: true }, 'empty-no-words': { kind: 'empty-scene', words: false },
  'empty-pose': { kind: 'empty-scene-pose', words: true }, 'empty-pose-no-words': { kind: 'empty-scene-pose', words: false },
};
const MAX_CALLS = 15;
const PARALLEL = 8;

function configure() {
  cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
}

function upload(data: Buffer, publicId: string, transformation?: any[]): Promise<any> {
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream({ public_id: `${FOLDER}/${publicId}`, resource_type: 'image', tags: ['consistency-test'], overwrite: true, ...(transformation ? { transformation } : {}) },
      (e, r) => (e ? reject(e) : resolve(r))).end(data);
  });
}

async function fetchBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load ${url.slice(0, 80)} (${res.status})`);
  return Buffer.from(await res.arrayBuffer()).toString('base64');
}

async function pool<T>(jobs: (() => Promise<T>)[], size: number): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}

/** Set-ups, plus recent tests rebuilt from the AI call log (each call notes its test, set-up and run) */
export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  configure();
  const supabase = serviceClient();
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data: calls } = await supabase.from('ai_usage')
    .select('created_at, image_id, model, image_size, thinking_tokens, cost_usd, duration_ms, success, error, meta')
    .eq('feature', 'consistency-test').gte('created_at', since).order('created_at', { ascending: false }).limit(300);

  const byTest = new Map<string, any[]>();
  for (const c of (calls ?? []) as any[]) {
    const id = c.meta?.testId;
    if (!id) continue;
    if (!byTest.has(id)) byTest.set(id, []);
    byTest.get(id)!.push(c);
  }
  const designIds = Array.from(new Set((calls ?? []).map((c: any) => c.image_id).filter(Boolean)));
  const { data: designs } = designIds.length
    ? await supabase.from('image_catalog').select('id, cloudinary_public_id, public_url, description, breeds (name), formats (aspect_ratio)').in('id', designIds)
    : { data: [] as any[] };
  const designById = new Map((designs ?? []).map((d: any) => [d.id, d]));
  const one = (v: any) => (Array.isArray(v) ? v[0] : v);

  const history = Array.from(byTest.entries()).slice(0, 20).map(([testId, rows]) => {
    const d: any = designById.get(rows[0].image_id) ?? {};
    const keys = Array.from(new Set(rows.map((r) => r.meta.variant))).filter((k) => VARIANTS[k]);
    keys.sort((a, b) => Object.keys(VARIANTS).indexOf(a) - Object.keys(VARIANTS).indexOf(b));
    const designUrls: Record<string, string> = {};
    for (const r of rows) if (r.meta.designUrl) designUrls[VARIANTS[r.meta.variant]?.design ?? 'live'] = r.meta.designUrl;
    designUrls.live ??= d.public_url;
    if (!designUrls.clean && d.cloudinary_public_id) designUrls.clean = cloudinary.url(d.cloudinary_public_id, { width: 1024, crop: 'limit', format: 'jpg', quality: 90, secure: true });
    return {
      testId,
      at: rows[rows.length - 1].created_at,
      size: rows[0].image_size,
      petUrl: rows.find((r) => r.meta.petUrl)?.meta.petUrl ?? null,
      cropUrl: rows.find((r) => r.meta.cropUrl)?.meta.cropUrl ?? null,
      guideUrl: rows.find((r) => r.meta.guideUrl)?.meta.guideUrl ?? null,
      likeness: rows.find((r) => r.meta.likeness)?.meta.likeness ?? null,
      design: { id: d.id ?? rows[0].image_id, title: (d.description || '').replace(/\*\*/g, '').slice(0, 80), aspectRatio: one(d.formats)?.aspect_ratio ?? null, animal: one(d.breeds)?.name ?? null },
      designUrls,
      prompts: {},
      // Label and set-up come from today's table; model and thinking are what the stored rows really used
      variants: keys.map((key) => {
        const row = rows.find((r) => r.meta.variant === key);
        return { key, ...VARIANTS[key], model: row?.model ?? VARIANTS[key].model, thinking: row?.meta?.thinking };
      }),
      results: rows.map((r) => ({
        variant: r.meta.variant, repeat: r.meta.repeat, ok: r.success,
        seconds: Math.round((r.duration_ms ?? 0) / 100) / 10, thinking: r.thinking_tokens, costUsd: r.cost_usd == null ? null : Number(r.cost_usd),
        // Saved at a fixed place for each test / set-up / run
        url: r.success ? cloudinary.url(`${FOLDER}/${testId}/${r.meta.variant}-${r.meta.repeat}`, { secure: true }) : undefined,
        error: r.error ?? undefined,
      })),
    };
  });

  return NextResponse.json({ variants: Object.entries(VARIANTS).map(([key, v]) => ({ key, ...v, thinking: effectiveThinking(v) })), size: CUSTOMER_PREVIEW_SIZE, maxCalls: MAX_CALLS, history });
}

export async function POST(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;
  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: 'Gemini API key not configured' }, { status: 500 });

  const form = await request.formData();
  const catalogImageId = String(form.get('catalogImageId') || '');
  const photo = form.get('photo');
  const petUrlIn = String(form.get('petUrl') || '');
  const keys = String(form.get('variants') || '').split(',').filter((k) => VARIANTS[k]);
  const repeats = Math.min(Math.max(Number(form.get('repeats')) || 3, 1), 3);
  if (!catalogImageId) return NextResponse.json({ error: 'Choose a design' }, { status: 400 });
  if (!keys.length) return NextResponse.json({ error: 'Choose at least one set-up' }, { status: 400 });
  if (keys.length * repeats > MAX_CALLS) return NextResponse.json({ error: `At most ${MAX_CALLS} paintings per test` }, { status: 400 });
  // "As live now" is exactly what customers get: the setting decides (likeness: original upload + pet cropped close)
  const promptVersion = await getSetting('painting_prompt_version').then(parsePaintingPromptVersion, () => 'likeness' as const);
  const variantOf = (k: string): Variant => {
    const v = VARIANTS[k];
    // Only the design / prompt / photo come from the live version; each set-up keeps its own label, model and thinking level
    return AS_LIVE_KEYS.has(k) && promptVersion === 'likeness' ? { ...v, design: LIVE_LIKENESS.design, prompt: LIVE_LIKENESS.prompt, photo: LIVE_LIKENESS.photo } : v;
  };
  const cloudPrefix = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/`;
  if (!(photo && typeof photo === 'object') && !petUrlIn.startsWith(cloudPrefix)) return NextResponse.json({ error: 'Add a pet photo or pick one from a recent customisation' }, { status: 400 });

  // The empty scene is made once per design and kept; it only counts as a call when it has to be made
  const wantsEmpty = keys.some((k) => variantOf(k).design === 'empty');
  const wantsGuide = keys.some((k) => variantOf(k).guide);
  const wantsCrop = keys.some((k) => variantOf(k).photo === 'crop');
  const cachedEmpty = wantsEmpty ? await cachedEmptyScene(catalogImageId) : null;
  if (wantsEmpty && !cachedEmpty && keys.length * repeats + 1 > MAX_CALLS) {
    return NextResponse.json({ error: `The animal has to be removed from this design first (one extra painting), so at most ${MAX_CALLS - 1} paintings this time` }, { status: 400 });
  }

  const supabase = serviceClient();
  const { data: design } = await supabase.from('image_catalog')
    .select('id, cloudinary_public_id, public_url, description, generation_parameters, subjects, breeds (name), themes (name), styles (name), formats (aspect_ratio)')
    .eq('id', catalogImageId).maybeSingle();
  if (!design) return NextResponse.json({ error: 'Design not found' }, { status: 404 });
  const d: any = design;
  const one = (v: any) => (Array.isArray(v) ? v[0] : v);
  const testId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  try {
    configure();
    // Pet photo: an uploaded one is stored exactly as the customise page stores it (≤1024 px)
    let petUrl = petUrlIn;
    if (photo && typeof photo === 'object' && 'arrayBuffer' in photo) {
      const up = await upload(Buffer.from(await (photo as File).arrayBuffer()), `${testId}/pet`, [{ width: 1024, height: 1024, crop: 'limit' }, { quality: 'auto', fetch_format: 'auto' }]);
      petUrl = up.secure_url;
    }

    // The clean picture (no frame, words or plate), as customers' previews use it
    const cleanId = (await cleanPictureId(supabase as any, d.id, d.cloudinary_public_id).catch(() => null)) ?? d.cloudinary_public_id;
    const designUrls: Record<string, string> = {
      live: d.public_url,
      // The design's original, no watermark, 1024 px wide
      clean: cloudinary.url(cleanId, { width: 1024, crop: 'limit', format: 'jpg', quality: 90, secure: true }),
    };
    // The original upload this design was made from, by the same rule as live previews (breed / coat versions of the same shape,
    // clean picture); the design itself otherwise. Read on its own so a missing column never breaks the test.
    let originalId: string = d.id;
    if (keys.some((k) => variantOf(k).design === 'original')) {
      const ref = await originalReferenceFor(supabase, d.id);
      if (ref) { originalId = ref.id; designUrls.original = ref.url; }
      designUrls.original ??= designUrls.clean; // the design is its own reference
    }
    // The empty scene and the pose guide are made from the clean design
    const needed = new Set<'live' | 'clean' | 'original'>(keys.map((k) => variantOf(k).design).filter((x): x is 'live' | 'clean' | 'original' => x !== 'empty'));
    if (wantsEmpty || wantsGuide) needed.add('clean');
    const neededList = Array.from(needed);
    const [petData, ...designData] = await Promise.all([fetchBase64(petUrl), ...neededList.map((k) => fetchBase64(designUrls[k]))]);
    const designB64: Record<string, string> = Object.fromEntries(neededList.map((k, i) => [k, designData[i]]));

    const aspectRatio = one(d.formats)?.aspect_ratio ?? undefined;
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    // The description step runs for the likeness prompt; the new set-ups use the description (and its box for the close crop) whatever the setting says.
    const wantsExperiments = keys.some((k) => EXPERIMENT_KIND[variantOf(k).prompt]);
    // The description (once per test, reused by every run) and the empty scene (one call, only when not cached) run together
    const [likeness, emptyScene] = await Promise.all([
      promptVersion === 'likeness' || wantsExperiments
        ? describePetForPainting({ data: petData, mimeType: sniffImageType(Buffer.from(petData, 'base64')) })
        : Promise.resolve(null),
      wantsEmpty
        ? emptySceneOf(ai, designB64.clean, catalogImageId, { model: LIVE_MODEL, aspectRatio, imageSize: CUSTOMER_PREVIEW_SIZE, testId, cached: cachedEmpty })
        : Promise.resolve(null),
    ]);
    if (emptyScene) { designUrls.empty = emptyScene.url; designB64.empty = emptyScene.base64; }

    // Pet photo cropped close (Haiku's box, padded); the original when there is no box
    let cropB64 = petData, cropUrl: string | null = null, cropped = false;
    if (wantsCrop) {
      cropB64 = await cropPetPhoto(petData, likeness?.box);
      cropped = cropB64 !== petData;
      cropUrl = (await upload(Buffer.from(cropB64, 'base64'), `${testId}/pet-crop`)).secure_url;
    }
    const cropMime = sniffImageType(Buffer.from(cropB64, 'base64'));
    let guideB64: string | null = null, guideUrl: string | null = null;
    if (wantsGuide) {
      guideB64 = await blurredPoseGuide(designB64.clean);
      if (guideB64) guideUrl = (await upload(Buffer.from(guideB64, 'base64'), `${testId}/pose-guide`)).secure_url;
    }

    const base = {
      variationPromptTemplate: d.generation_parameters?.variation_prompt_template, aspectRatio, petCount: 1,
      themeName: one(d.themes)?.name || 'Custom', styleName: one(d.styles)?.name || 'Portrait', breedName: one(d.breeds)?.name || 'Pet',
      designBreedName: one(d.breeds)?.name,
    };
    const poseWords = poseWordsOf(subjectsOf(d));
    const prompts: Partial<Record<PromptKind, string>> = {
      live: buildPaintingPrompt({ ...base, promptVersion, likeness }),
      classic: buildPaintingPrompt({ ...base, promptVersion: 'classic' }),
      focused: buildFocusedPaintingPrompt({ designAnimal: one(d.breeds)?.name, aspectRatio }),
    };
    for (const [pk, e] of Object.entries(EXPERIMENT_KIND) as [PromptKind, { kind: LikenessExperimentKind; words: boolean }][]) {
      prompts[pk] = buildLikenessExperimentPrompt(e.kind, { variationPromptTemplate: base.variationPromptTemplate, aspectRatio, designBreedName: base.designBreedName, likeness, withDescription: e.words, poseWords });
    }
    const extras = (v: Variant) => ({ ...(EXPERIMENT_KIND[v.prompt] ? { cropUrl, guideUrl: v.guide ? guideUrl : null, likeness } : {}), ...(effectiveThinking(v) ? { thinking: effectiveThinking(v) } : {}) });

    const jobs = keys.flatMap((key) => Array.from({ length: repeats }, (_, r) => async () => {
      const v = variantOf(key);
      const started = Date.now();
      try {
        let pets: string[] = [petData], mimes: string[] | undefined;
        if (v.photo === 'crop') {
          if (v.guide) {
            if (!guideB64) throw new Error('The pose guide could not be made');
            pets = [guideB64, cropB64]; mimes = ['image/jpeg', cropMime];
          } else { pets = [cropB64]; mimes = [cropMime]; }
        }
        const painting = paintingRequest({ prompt: (AS_LIVE_KEYS.has(key) && !cropped ? prompts.live : prompts[v.prompt])!, catalogImageData: designB64[v.design], petImageData: pets, aspectRatio, imageSize: CUSTOMER_PREVIEW_SIZE, petMimeTypes: mimes, catalogMimeType: sniffImageType(Buffer.from(designB64[v.design], 'base64')) });
        const req = {
          ...painting,
          model: v.model,
          // Thinking level is merged into the config (imageConfig stays); unset = request unchanged
          ...(v.thinking && v.thinking !== 'default' ? { config: { ...painting.config, thinkingConfig: { thinkingLevel: THINKING_LEVELS[v.thinking] } } } : {}),
        };
        const response = await generateWithUsage(ai, { feature: 'consistency-test', imageId: d.id, meta: { testId, variant: key, repeat: r + 1, petUrl, designUrl: designUrls[v.design], ...(v.design === 'original' ? { originalId } : {}), aspectRatio: aspectRatio ?? null, ...extras(v) } }, req, { liveThinking: v.thinking !== 'default' });
        const seconds = Math.round((Date.now() - started) / 100) / 10;
        const base64 = imageFrom(response);
        if (!base64) throw new Error(`No image (${(response as any)?.candidates?.[0]?.finishReason || 'no reason given'})`);
        const up = await upload(Buffer.from(base64, 'base64'), `${testId}/${key}-${r + 1}`);
        const tokens = geminiTokens({ ...response, modelVersion: v.model }, CUSTOMER_PREVIEW_SIZE);
        return {
          variant: key, repeat: r + 1, ok: true, seconds, url: up.secure_url, width: up.width, height: up.height,
          thinking: tokens.thinkingTokens, input: tokens.inputTokens, costUsd: costOf(v.model, tokens)?.total ?? null,
        };
      } catch (e: any) {
        return { variant: key, repeat: r + 1, ok: false, seconds: Math.round((Date.now() - started) / 100) / 10, error: e?.message || 'Failed' };
      }
    }));
    const results = await pool(jobs, PARALLEL);

    return NextResponse.json({
      testId,
      design: { id: d.id, title: (d.description || '').replace(/\*\*/g, '').slice(0, 80), aspectRatio: aspectRatio ?? null, animal: one(d.breeds)?.name ?? null },
      size: CUSTOMER_PREVIEW_SIZE,
      petUrl,
      cropUrl, cropped, guideUrl, likeness,
      emptyScene: emptyScene ? { url: emptyScene.url, cached: emptyScene.cached } : null,
      designUrls,
      prompts,
      variants: keys.map((key) => ({ key, ...variantOf(key) })),
      results,
    });
  } catch (e: any) {
    console.error('Consistency test failed:', e);
    return NextResponse.json({ error: e?.message || 'Consistency test failed' }, { status: 500 });
  }
}
