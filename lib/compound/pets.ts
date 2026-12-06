/**
 * Compound designs: slots that hold several pets. The customer gives one photo per pet: slots in order, pets left to
 * right inside a slot. Pure and client-safe (no server imports).
 */
import { buildSlots } from '@/lib/catalog/slots';
import { subjectsOf } from '@/lib/catalog/slots-server';
import type { SlotDef } from './types';

type Def = { slots: SlotDef[] };

/** How many pets a slot's picture holds (1 unless it lists 2 or more pet labels) */
export function slotPetCount(slot: SlotDef): number {
  return Array.isArray(slot.pets) && slot.pets.length > 1 ? slot.pets.length : 1;
}

/** Photos the customer gives: the pets of every slot */
export function totalPets(def: Def): number {
  return def.slots.reduce((n, s) => n + slotPetCount(s), 0);
}

/** The photos of slot `slotIndex`: first photo index and how many */
export function photoRange(def: Def, slotIndex: number): { start: number; count: number } {
  let start = 0;
  for (let i = 0; i < slotIndex && i < def.slots.length; i++) start += slotPetCount(def.slots[i]);
  const slot = def.slots[slotIndex];
  return { start, count: slot ? slotPetCount(slot) : 0 };
}

/** Photo index (0-based) of pet `pet` (1 = leftmost) of a slot; -1 when the slot does not exist */
export function photoIndexOf(def: Def, slotId: string, pet = 1): number {
  const i = def.slots.findIndex(s => s.id === slotId);
  return i < 0 ? -1 : photoRange(def, i).start + (pet - 1);
}

/** One label per photo: the slot's pet labels, or the slot's own label for a one-pet slot */
export function photoLabels(def: Def): string[] {
  return def.slots.flatMap(s => (slotPetCount(s) > 1 ? (s.pets as string[]).slice() : [s.label]));
}

/** Items (one per photo) grouped by slot; a missing one is null */
export function photoGroups<T>(def: Def, items: T[]): Array<Array<T | null>> {
  return def.slots.map((_s, i) => {
    const { start, count } = photoRange(def, i);
    return Array.from({ length: count }, (_, k) => items[start + k] ?? null);
  });
}

/** The breed of each pet's place, one entry per photo, from the slot source designs (in slot order). A one-pet slot uses the
 *  source's breed; a several-pet slot uses the source's analysed subjects, left to right, padded with null. */
export function petBreedIds(
  slots: SlotDef[],
  sources: Array<{ breed_id?: string | null; subjects?: unknown; generation_parameters?: any } | null | undefined>,
): (string | null)[] {
  const out: (string | null)[] = [];
  slots.forEach((slot, i) => {
    const src = sources[i];
    const count = slotPetCount(slot);
    if (count === 1) { out.push(src?.breed_id ?? null); return; }
    const found = buildSlots(subjectsOf(src)).slice(0, count).map(s => s.breedId);
    while (found.length < count) found.push(null);
    out.push(...found);
  });
  return out;
}
