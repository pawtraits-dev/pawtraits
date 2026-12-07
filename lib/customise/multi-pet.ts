/**
 * Several pets in one painting: the size instruction and the slot plan (photo N replaces slot N, left to right).
 * One implementation, used by the generate route (ordinary designs) and by compound slots that hold several pets
 * (lib/compound/paint-slot.ts). Pure; `pets` are saved-pet rows (or null for an uploaded photo), in photo order.
 */
import { buildSizeInstruction } from '@/lib/breed-size-mapping';
import { slotNow, type Slot } from '@/lib/catalog/slots';
import type { PaintingPromptInput, PaintingPromptVersion } from '@/lib/customise/painting';
import type { SlotReplacement } from '@/lib/variation-prompt-builder';

/** How big the pets are next to each other; undefined for one pet or none */
export function sizeInstructionFor(pets: Array<any | null | undefined>): string | undefined {
  if (pets.length <= 1) return undefined;
  return buildSizeInstruction(pets.map(pet => ({
    name: pet?.name || 'Pet',
    breedSlug: pet?.breeds?.slug,
    weight: pet?.weight ? Number(pet.weight) : undefined,
    animalType: (pet?.animal_type || 'dog') as 'dog' | 'cat',
  })));
}

/** Who replaces which pet of the design; undefined for one pet, or when the design's pets and the photos differ in number */
export function slotPlanFor(slots: Slot[], pets: Array<any | null | undefined>): SlotReplacement[] | undefined {
  if (pets.length <= 1 || slots.length !== pets.length) return undefined;
  return slots.map((slot, i) => ({
    label: slot.label,
    now: slotNow(slot),
    newPet: pets[i] ? { name: pets[i].name, breed: pets[i].breeds?.name, animalType: pets[i].animal_type } : undefined,
  }));
}

/** The prompt input for a slot with several pets: what generateCustomImage passes for several pets (no likeness) */
export function severalPetsPromptInput(p: {
  variationPromptTemplate?: string; aspectRatio?: string; themeName: string; styleName: string; designBreedName: string;
  pets: (any | null)[]; slotPlan?: SlotReplacement[]; sizeInstruction?: string; promptVersion: PaintingPromptVersion;
}): PaintingPromptInput {
  const first = p.pets[0];
  const ai = first?.ai_analysis_data;
  const petCharacteristics = ai ? {
    pose: ai.physical_characteristics?.pose, gaze: ai.physical_characteristics?.gaze, expression: ai.physical_characteristics?.expression,
    detectedBreed: ai.breed_detected, detectedCoat: ai.coat_detected,
  } : undefined;
  return {
    variationPromptTemplate: p.variationPromptTemplate,
    aspectRatio: p.aspectRatio,
    sizeInstruction: p.sizeInstruction,
    slotPlan: p.slotPlan,
    petCount: p.pets.length,
    themeName: p.themeName,
    styleName: p.styleName,
    breedName: first?.breeds?.name || p.designBreedName,
    petCharacteristics,
    promptVersion: p.promptVersion,
    likeness: null,
    customerBreedName: first?.breeds?.name,
    designBreedName: p.designBreedName,
  };
}
