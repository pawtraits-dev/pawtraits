import { variationSource } from '@/lib/picture-words-server';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { GeminiVariationService } from '@/lib/gemini-variation-service';
import { requireAdmin } from '@/lib/qr/server';
import { GEMINI_IMAGE_MODELS, GEMINI_IMAGE_SIZES, isTrialModel } from '@/lib/gemini-models';
import { variationKey } from '@/lib/variations/combos';
import { loadCatalogImageBase64, uploadVariationPreview } from '@/lib/catalog/variation-previews';

// Nano Banana Pro at 2K can take 20–60 s per image
export const maxDuration = 300;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

export async function POST(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    // Use service role for admin operations
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    const body = await request.json();
    const { originalImageId, originalPrompt, currentBreed, currentCoat, currentTheme, currentStyle, currentFormat, targetAge, variationConfig, includeImageData, imageSize, model } = body;
    let { originalImageData } = body;

    // Preferred: send the design's id and the server loads the image (keeps the request small)
    if (!originalImageData && originalImageId) {
      const { data: source } = await supabase
        .from('image_catalog')
        .select('cloudinary_public_id, public_url')
        .eq('id', originalImageId)
        .maybeSingle();
      if (!source) return NextResponse.json({ error: 'Design not found' }, { status: 404 });
      try {
        // A design with words on it: variations are made from its text-free copy (the words
        // are drawn on afterwards for each version's breed, lib/picture-words-server.ts)
        originalImageData = await loadCatalogImageBase64(await variationSource(supabase as any, { id: originalImageId, ...source }));
      } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not load the design image' }, { status: 502 });
      }
    }
    
    console.log('🚀 VARIATION GENERATION START');
    console.log('📊 Received variationConfig:', JSON.stringify(variationConfig, null, 2));
    console.log('🎯 Target age:', targetAge);
    if (!originalImageData || !originalPrompt) {
      console.error('❌ Missing required data');
      return NextResponse.json({ error: 'Missing required data' }, { status: 400 });
    }

    // Validate image data size (should be compressed on client)
    const imageSizeBytes = (originalImageData.length * 3) / 4; // Approximate base64 to bytes
    console.log(`Processing image of size: ${Math.round(imageSizeBytes / 1024)}KB`);
    
    if (!originalImageId && imageSizeBytes > 2 * 1024 * 1024) { // 2MB limit on uploaded data (Vercel request limit)
      return NextResponse.json({ 
        error: 'Image too large. Please compress image to under 2MB.' 
      }, { status: 413 });
    }

    // Check if Gemini API key is available
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({ error: 'Gemini API key not configured' }, { status: 500 });
    }
    
    const geminiService = new GeminiVariationService();
    geminiService.usage = { feature: 'admin-variation', imageId: originalImageId || null };
    if (['1K', '2K', '4K'].includes(imageSize)) geminiService.imageSize = imageSize;
    // Only a model on the trial list is accepted; anything else leaves the live model in place
    if (model && isTrialModel(model)) geminiService.model = model;
    const results = [];

    // Load data for variations directly from database
    const [breedsResult, coatsResult, outfitsResult, formatsResult, themesResult, stylesResult] = await Promise.all([
      supabase.from('breeds').select('*').eq('is_active', true),
      supabase.from('breed_coats').select(`
        id,
        breeds!inner(id, name, slug, animal_type),
        coats!inner(id, name, slug, hex_color, pattern_type, rarity)
      `).eq('breeds.id', currentBreed),
      supabase.from('outfits').select('*').eq('is_active', true),
      supabase.from('formats').select('*').eq('is_active', true),
      supabase.from('themes').select('*').eq('is_active', true),
      supabase.from('styles').select('*').eq('is_active', true)
    ]);

    const breedsData = breedsResult.data || [];
    const coatsData = (coatsResult.data || []).map((item: any) => ({
      id: item.coats.id,
      breed_coat_id: item.id,
      breed_name: item.breeds.name,
      coat_name: item.coats.name,
      coat_slug: item.coats.slug,
      hex_color: item.coats.hex_color,
      pattern_type: item.coats.pattern_type,
      rarity: item.coats.rarity,
      breed_slug: item.breeds.slug,
      coat_description: item.coats.description || '',
      is_common: item.coats.rarity === 'common',
      popularity_rank: 1,
      is_standard: true,
      notes: ''
    }));
    const outfitsData = outfitsResult.data || [];
    const formatsData = formatsResult.data || [];
    const themesData = themesResult.data || [];
    const stylesData = stylesResult.data || [];

    // Get current theme, style, and format data for context
    const currentThemeData = themesData.find((t: any) => t.id === currentTheme);
    const currentStyleData = stylesData.find((s: any) => s.id === currentStyle);
    const originalFormatData = formatsData.find((f: any) => f.id === currentFormat);

    // Generate breed-coat combinations with batching for performance
    if (variationConfig.breedCoats?.length > 0) {
      console.log('🐕🐱 BREED-COAT GENERATION START');
      console.log('🔍 Processing variationConfig.breedCoats:', variationConfig.breedCoats);
      console.log('📊 Available breeds from database:', breedsData?.map(b => ({ id: b.id, name: b.name, type: b.animal_type })) || []);
      
      console.log(`🎯 Processing ${variationConfig.breedCoats.length} breed-coat combinations SEQUENTIALLY`);
      
      let totalAttempted = 0;
      let totalSuccessful = 0;
      let totalFailed = 0;
      const startTime = Date.now();
      
      // Process items sequentially instead of in parallel batches
      for (let itemIndex = 0; itemIndex < variationConfig.breedCoats.length; itemIndex++) {
        const breedCoat = variationConfig.breedCoats[itemIndex];
        console.log(`\n🔄 ITEM ${itemIndex + 1}/${variationConfig.breedCoats.length} START`);
        
        const itemResult = await (async () => {
          const itemStartTime = Date.now();
          totalAttempted++;
          try {
            console.log(`🎯 Processing breed-coat pair:`, breedCoat);
            
            // Get breed data
            const targetBreed = breedsData.find((breed: any) => breed.id === breedCoat.breedId);
            if (!targetBreed) {
              console.error(`❌ Breed not found: ${breedCoat.breedId}`);
              console.error('Available breed IDs:', breedsData?.map(b => b.id) || []);
              return null;
            }
            
            console.log(`✅ Found target breed:`, { id: targetBreed.id, name: targetBreed.name });
            
            // Get coat data with breed relationship validation
            console.log(`🎨 Looking up breed-coat relationship: breed=${breedCoat.breedId}, coat=${breedCoat.coatId}`);
            
            const { data: breedCoatData, error: breedCoatError } = await supabase
              .from('breed_coats')
              .select(`
                id,
                breeds!inner(id, name, slug, animal_type),
                coats!inner(id, name, slug, hex_color, pattern_type, rarity)
              `)
              .eq('breeds.id', breedCoat.breedId)
              .eq('coats.id', breedCoat.coatId)
              .single();
              
            if (breedCoatError) {
              console.error(`❌ Database error querying breed-coat:`, breedCoatError);
              return null;
            }
              
            if (!breedCoatData) {
              console.error(`❌ Invalid breed-coat combination: ${breedCoat.breedId}-${breedCoat.coatId}`);
              
              // Debug: Check what breed-coat combinations exist
              const { data: debugBreedCoats } = await supabase
                .from('breed_coats')
                .select('breeds(id, name), coats(id, name)')
                .eq('breeds.id', breedCoat.breedId);
              
              console.error(`Available coats for breed ${breedCoat.breedId}:`, debugBreedCoats);
              return null;
            }
            
            console.log(`✅ Found breed-coat relationship:`, {
              breedName: breedCoatData.breeds.name,
              coatName: breedCoatData.coats.name,
              coatColor: breedCoatData.coats.hex_color
            });
            
            const validCoat = {
              id: breedCoatData.coats.id,
              breed_coat_id: breedCoatData.id,
              coat_name: breedCoatData.coats.name,
              coat_slug: breedCoatData.coats.slug,
              hex_color: breedCoatData.coats.hex_color,
              pattern_type: breedCoatData.coats.pattern_type,
              rarity: breedCoatData.coats.rarity
            };
            
            // Get original breed for cross-species detection
            const originalBreedData = breedsData.find((breed: any) => breed.id === currentBreed);
            
            const breedVariation = await geminiService.generateSingleBreedVariationWithCoat(
              originalImageData,
              originalPrompt,
              targetBreed,
              validCoat,
              currentThemeData,
              currentStyleData,
              originalFormatData,
              originalBreedData,
              targetAge
            );
            
            const itemEndTime = Date.now();
            const itemDuration = itemEndTime - itemStartTime;
            
            if (breedVariation) {
              totalSuccessful++;
              console.log(`✅ SUCCESS: Generated variation for ${targetBreed.name} with ${validCoat.coat_name} (${itemDuration}ms)`);
            } else {
              totalFailed++;
              console.log(`❌ FAILED: No variation generated for ${targetBreed.name} with ${validCoat.coat_name} (${itemDuration}ms)`);
            }
            return breedVariation;
          } catch (error) {
            const itemEndTime = Date.now();
            const itemDuration = itemEndTime - itemStartTime;
            totalFailed++;
            console.error(`🔥 EXCEPTION: Error generating ${breedCoat.breedId}-${breedCoat.coatId} (${itemDuration}ms):`, error);
            return null;
          }
        })();
        
        if (itemResult) {
          results.push(itemResult);
        }
        
        console.log(`📊 Progress: ${totalSuccessful} success, ${totalFailed} failed, ${totalAttempted} attempted (${itemIndex + 1}/${variationConfig.breedCoats.length})`);
        
        // Add delay between items to prevent API rate limiting
        if (itemIndex < variationConfig.breedCoats.length - 1) {
          console.log('⏳ Waiting 2 seconds before next item...');
          await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay between items
        }
      }
      
      const endTime = Date.now();
      const totalDuration = endTime - startTime;
      console.log(`\n🏁 BREED-COAT GENERATION COMPLETE:`);
      console.log(`📊 Final stats: ${totalSuccessful}/${totalAttempted} successful (${Math.round(totalSuccessful/totalAttempted*100)}% success rate)`);
      console.log(`⏱️  Total duration: ${totalDuration}ms (avg: ${Math.round(totalDuration/totalAttempted)}ms per item)`);
      console.log(`📈 Current results count: ${results.length}`);
    }
    
    // Legacy breed variations (maintained for backward compatibility)
    if (variationConfig.breeds?.length > 0) {
      const targetBreeds = breedsData.filter((breed: any) => 
        variationConfig.breeds.includes(breed.id)
      );
      
      for (const targetBreed of targetBreeds) {
        try {
          const { data: breedCoatsData } = await supabase
            .from('breed_coats')
            .select(`
              id,
              breeds!inner(id, name, slug, animal_type),
              coats!inner(id, name, slug, hex_color, pattern_type, rarity)
            `)
            .eq('breeds.id', targetBreed.id);

          if (breedCoatsData && breedCoatsData.length > 0) {
            const validCoats = breedCoatsData.map((item: any) => ({
              id: item.coats.id,
              breed_coat_id: item.id,
              coat_name: item.coats.name,
              coat_slug: item.coats.slug,
              hex_color: item.coats.hex_color,
              pattern_type: item.coats.pattern_type,
              rarity: item.coats.rarity
            }));

            const commonCoats = validCoats.filter((c: any) => c.rarity === 'common');
            const otherCoats = validCoats.filter((c: any) => c.rarity !== 'common');
            const selectedCoats = [...commonCoats, ...otherCoats].slice(0, 4);

            for (const selectedCoat of selectedCoats) {
              try {
                // Get original breed for cross-species detection
                const originalBreedData = breedsData.find((breed: any) => breed.id === currentBreed);
                
                const breedVariation = await geminiService.generateSingleBreedVariationWithCoat(
                  originalImageData,
                  originalPrompt,
                  targetBreed,
                  selectedCoat,
                  currentThemeData,
                  currentStyleData,
                  originalFormatData,
                  originalBreedData,
                  targetAge
                );
                
                if (breedVariation) {
                  results.push(breedVariation);
                }
              } catch (error) {
                console.error(`Error generating ${targetBreed.name} with ${selectedCoat.coat_name}:`, error);
              }
            }
          }
        } catch (error) {
          console.error(`Error loading coats for breed ${targetBreed.name}:`, error);
        }
      }
    }

    // Legacy coat variations (maintained for backward compatibility)
    if (variationConfig.coats?.length > 0) {
      const currentBreedData = breedsData.find((breed: any) => breed.id === currentBreed);
      const targetCoats = coatsData.filter((coat: any) => 
        variationConfig.coats.includes(coat.id)
      );
      
      if (currentBreedData && targetCoats.length > 0) {
        const coatVariations = await geminiService.generateCoatVariations(
          originalImageData,
          originalPrompt,
          currentBreedData,
          targetCoats,
          currentThemeData,
          currentStyleData,
          originalFormatData
        );
        
        results.push(...coatVariations);
      }
    }

    // Generate outfit variations
    if (variationConfig.outfits?.length > 0) {
      const targetOutfits = outfitsData.filter((outfit: any) => 
        variationConfig.outfits.includes(outfit.id)
      );
      
      // Get original breed and coat data for inheritance
      const originalBreedData = breedsData.find((breed: any) => breed.id === currentBreed);
      const originalCoatData = coatsData.find((coat: any) => coat.id === currentCoat);
      
      const outfitVariations = await geminiService.generateOutfitVariations(
        originalImageData,
        originalPrompt,
        targetOutfits,
        currentThemeData,
        currentStyleData,
        originalFormatData,
        originalBreedData,
        originalCoatData
      );
      
      results.push(...outfitVariations);
    }

    // Generate format variations
    if (variationConfig.formats?.length > 0) {
      const targetFormats = formatsData.filter((format: any) => 
        variationConfig.formats.includes(format.id)
      );
      
      // Get original breed and coat data for inheritance
      const originalBreedData = breedsData.find((breed: any) => breed.id === currentBreed);
      const originalCoatData = coatsData.find((coat: any) => coat.id === currentCoat);
      
      const formatVariations = await geminiService.generateFormatVariations(
        originalImageData,
        originalPrompt,
        targetFormats,
        currentThemeData,
        currentStyleData,
        originalBreedData,
        originalCoatData
      );
      
      results.push(...formatVariations);
    }

    // Process variations for preview - just return the generated images with metadata
    const processedVariations = geminiService.processVariationsForUpload(results);
    
    // Store each preview on Cloudinary and return links: four 2K images as base64 are far
    // over Vercel's 4.5 MB response limit, so the browser received nothing.
    const previews = await Promise.all(processedVariations.map(async (variation) => {
      try {
        return await uploadVariationPreview(variation.imageBuffer, variation.filename);
      } catch (e) {
        console.error('Preview upload failed:', variation.filename, e);
        return null;
      }
    }));

    const previewResults = processedVariations.map((variation, i) => ({
      id: `temp-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      ...(previews[i] || {}),
      // Fallback when the preview couldn't be stored, or when the caller asks for it
      ...(!previews[i] || includeImageData ? { imageData: variation.imageBuffer.toString('base64') } : {}),
      filename: variation.filename,
      prompt: variation.metadata.prompt,
      gemini_prompt: variation.metadata.gemini_prompt, // Include Gemini prompt for display
      metadata: variation.metadata,
      variation_type: variation.metadata.variation_type,
      breed_name: results.find(r => r.metadata.breed?.id === variation.metadata.breed_id)?.metadata.breed?.name,
      coat_name: results.find(r => r.metadata.coat?.id === variation.metadata.coat_id)?.metadata.coat?.coat_name,
      outfit_name: results.find(r => r.metadata.outfit?.id === variation.metadata.outfit_id)?.metadata.outfit?.name,
      format_name: results.find(r => r.metadata.format?.id === variation.metadata.format_id)?.metadata.format?.name,
      theme_id: currentTheme,
      style_id: currentStyle,
      image_size: geminiService.imageSize || GEMINI_IMAGE_SIZES.preview,
      model: geminiService.model || GEMINI_IMAGE_MODELS.pro, // shown on the preview only; not a saved column
      // Which reference and combination this came from, so saved batches can skip it later
      variation_of: originalImageId || null,
      variation_key: variationKey({
        breedId: variation.metadata.variation_type?.startsWith('breed') ? variation.metadata.breed_id : null,
        coatId: variation.metadata.variation_type?.startsWith('breed') ? variation.metadata.coat_id : null,
        outfitId: variation.metadata.variation_type === 'outfit' || variation.metadata.variation_type === 'breed_outfit' ? variation.metadata.outfit_id : null,
        formatId: variation.metadata.variation_type === 'format' ? variation.metadata.format_id : null,
      }) || null,
    }));

    console.log(`\n🎉 VARIATION GENERATION COMPLETE`);
    console.log(`📊 FINAL RESULTS: ${previewResults.length} variations generated for preview`);
    console.log(`🗂️  Result types:`, previewResults.map(r => `${r.breed_name}-${r.coat_name}`).join(', '));
    
    return NextResponse.json(previewResults);
    
  } catch (error) {
    console.error('Variation generation error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Variation generation failed' },
      { status: 500 }
    );
  }
}