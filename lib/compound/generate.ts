/**
 * Compound designs: the background job for a customer's compound picture (server only). Paints every slot (one
 * Gemini painting per pet), draws the words with our renderer, stores the renders and marks the row complete.
 * Runs after the response, like generateCustomImage (lib/customise/generate-job.ts).
 */
import { createClient } from '@supabase/supabase-js';
import { getSetting } from '@/lib/app-settings';
import { parsePaintingPromptVersion, type PaintingPromptVersion } from '@/lib/customise/painting';
import type { PetUpload, Timings } from '@/lib/customise/generate-job';
import { cloudinaryService } from '@/lib/cloudinary';
import { sendMetaEvent } from '@/lib/tracking/meta-capi';
import type { MetaClient } from '@/lib/tracking/meta-request';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PetLikeness } from '@/lib/customise/describe-pet';
import { COMPOUND_RENDER_FOLDER, type CompoundReady } from './customer';
import { shapeCanvas } from './layout';
import { paintSlot } from './paint-slot';
import { photoGroups } from './pets';
import { buildRenderSpec, fitProblems } from './spec';
import { nodeMeasurer } from './render-server';
import { renderAndUpload, STORED_LONG_PX } from './store';
import { specMasterShape, type Shape, type SlotPicture } from './types';

export interface CompoundJob {
  customImageId: string;
  catalogImageId: string;
  loaded: CompoundReady;
  values: Record<string, string>;
  petImageUrls: string[];
  petUploads: (PetUpload | null)[];
  pets: any[];
  metaClient: MetaClient | null;
  requestStarted: number;
  timings: Timings;
}

/** Merge the likeness into customer_custom_images.metadata.likeness, keeping every other key (as storeLikeness in generate-job.ts). Never throws. */
export async function storeSlotLikeness(supabase: SupabaseClient, customImageId: string, likeness: PetLikeness): Promise<void> {
  try {
    const { data } = await supabase.from('customer_custom_images').select('metadata').eq('id', customImageId).maybeSingle();
    const meta: any = (data as any)?.metadata ?? {};
    await supabase.from('customer_custom_images').update({ metadata: { ...meta, likeness } }).eq('id', customImageId);
  } catch (e) {
    console.warn('storing the pet likeness failed', customImageId, e instanceof Error ? e.message : 'error');
  }
}

/** Have Cloudinary make the watermarked preview before the phone asks; never throws */
async function warmPreview(url: string): Promise<number> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    await res.arrayBuffer();
    if (!res.ok) console.warn(`Preview build returned ${res.status}`);
  } catch (e) {
    console.warn('Preview build failed (the phone will make it):', e instanceof Error ? e.message : 'error');
  }
  return Date.now() - started;
}

export async function generateCompoundImage(job: CompoundJob): Promise<void> {
  const { customImageId, loaded, timings } = job;
  const { design, template, definition } = loaded;
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const since = (t: number) => Date.now() - t;
  if (typeof timings.request === 'number') timings.queued = since(job.requestStarted) - timings.request;

  const promptVersion: PaintingPromptVersion = await getSetting('painting_prompt_version').then(parsePaintingPromptVersion, () => 'likeness' as const);

  // Every slot in parallel; any failure throws (the route marks the row failed)
  let t = Date.now();
  // A slot that holds several pets is one painting of those pets (photos grouped by slot, left to right)
  const urlGroups = photoGroups(definition, job.petImageUrls);
  const uploadGroups = photoGroups(definition, job.petUploads);
  const petGroups = photoGroups(definition, job.pets);
  definition.slots.forEach((slot, i) => { if (urlGroups[i].some(u => !u)) throw new Error(`Missing photo for slot ${slot.id}`); });
  const paintings = await Promise.all(definition.slots.map((_slot, i) => {
    return paintSlot(supabase, {
      customImageId, slotSourceId: design.slotSources[i], petImageUrls: urlGroups[i] as string[], petUploads: uploadGroups[i],
      pets: petGroups[i], promptVersion,
    });
  }));
  timings.paint = since(t);
  // Slot 0's likeness is kept on the customisation (admin can see it). Never fails the generation.
  if (paintings[0]?.likeness) await storeSlotLikeness(supabase, customImageId, paintings[0].likeness);
  const slotPaintings: SlotPicture[] = paintings.map((p, i) => ({ slot: definition.slots[i].id, publicId: p.publicId, width: p.width, height: p.height }));

  const spec = buildRenderSpec({
    template, versionId: loaded.versionId, definition, designId: job.catalogImageId, overrides: design.overrides, values: job.values, slots: slotPaintings,
  });
  // Names were checked before painting, so a layout problem here is kept, not fatal
  const problems = fitProblems(spec, nodeMeasurer);

  t = Date.now();
  const renders: Partial<Record<Shape, string>> = {};
  let masterUrl = '';
  const m = specMasterShape(spec);
  for (const shape of Object.keys(spec.layouts) as Shape[]) {
    const out = await renderAndUpload(spec, { shape, ...shapeCanvas(shape, STORED_LONG_PX) }, { folder: COMPOUND_RENDER_FOLDER, tags: ['compound-render'] });
    renders[shape] = out.publicId;
    if (shape === m) masterUrl = out.secureUrl;
  }
  const masterId = renders[m];
  if (!masterId) throw new Error(`The ${m} render is missing`);
  timings.render = since(t);

  const watermarkedUrl = cloudinaryService.getPublicVariantUrl(masterId, 'catalog_watermarked', { format: process.env.CUSTOMER_PREVIEW_FORMAT || 'webp' });
  timings.preview = await warmPreview(watermarkedUrl);
  timings.server_total = since(job.requestStarted);

  const { error: updateError } = await supabase.from('customer_custom_images').update({
    generated_image_url: watermarkedUrl,
    generated_cloudinary_id: masterId,
    generation_prompt: paintings.map(p => p.prompt).join('\n\n'),
    status: 'complete',
    generated_at: new Date().toISOString(),
    generation_metadata: {
      kind: 'compound',
      pet_image_urls: job.petImageUrls,
      subject_count: job.petImageUrls.length,
      model: paintings[0]?.model,
      image_size: paintings[0]?.imageSize,
      full_size_url: masterUrl,
      likeness_used: paintings.some(p => p.likenessUsed),
      pet_cropped: paintings.some(p => p.cropped),
      timings,
      ...(problems.length > 0 ? { compound_problems: problems } : {}),
      compound: { spec, renders, slotPaintings, changes: 0 },
    },
  }).eq('id', customImageId);
  if (updateError) throw new Error(`Saving the result failed: ${updateError.message}`);
  console.log(`Compound image ${customImageId} done in ${timings.server_total} ms`);

  // Meta Conversions API "CustomizeProduct", as generateCustomImage sends it. Never throws.
  if (job.metaClient) {
    await sendMetaEvent({
      name: 'CustomizeProduct', eventId: `preview_${customImageId}`,
      fbp: job.metaClient.fbp, fbc: job.metaClient.fbc, clientIp: job.metaClient.ip, userAgent: job.metaClient.ua, sourceUrl: job.metaClient.url,
      customData: { content_ids: [job.catalogImageId], content_type: 'product' },
    }).catch(() => {});
  }
}
