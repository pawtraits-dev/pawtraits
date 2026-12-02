'use client';

import { useEffect, useMemo, useState } from 'react';
import { basketPrintSummary, DEFAULT_MULTIBUY_PRINT_MEDIA, multibuyMessage, stallMultibuySaving, type MultibuyTier } from '@/lib/stall/multibuy';

let cached: { tiers: MultibuyTier[]; printMedia: string[]; at: number } | null = null;
/** How long tiers are trusted in the browser; the checkout page always asks again when it opens. */
export const MULTIBUY_TIERS_TTL_MS = 60_000;

/**
 * The multi-buy tiers and the print media that count, from the settings. Off until they arrive (and if the fetch
 * fails), so a page never shows or takes off more than the server will. Same functions as the server (lib/stall/multibuy.ts).
 */
export function useMultibuyConfig(opts: { refetchOnMount?: boolean } = {}): { tiers: MultibuyTier[]; printMedia: string[] } {
  const fresh = () => !!cached && Date.now() - cached.at < MULTIBUY_TIERS_TTL_MS;
  const [cfg, setCfg] = useState<{ tiers: MultibuyTier[]; printMedia: string[] }>(cached ? { tiers: cached.tiers, printMedia: cached.printMedia } : { tiers: [], printMedia: DEFAULT_MULTIBUY_PRINT_MEDIA });
  useEffect(() => {
    if (fresh() && !opts.refetchOnMount) { setCfg({ tiers: cached!.tiers, printMedia: cached!.printMedia }); return; }
    let live = true;
    fetch('/api/public/stall-multibuy', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (j && Array.isArray(j.tiers)) {
          cached = {
            tiers: j.tiers.filter((t: any) => Number.isInteger(t?.count) && Number.isInteger(t?.savingPence)),
            printMedia: Array.isArray(j.printMedia) ? j.printMedia.filter((m: any) => typeof m === 'string') : DEFAULT_MULTIBUY_PRINT_MEDIA,
            at: Date.now(),
          };
          if (live) setCfg({ tiers: cached.tiers, printMedia: cached.printMedia });
        }
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return cfg;
}

/** Just the tiers (kept for callers that do not need the print media). */
export function useMultibuyTiers(opts: { refetchOnMount?: boolean } = {}): MultibuyTier[] {
  return useMultibuyConfig(opts).tiers;
}

/**
 * The basket's multi-buy figures: prints counted (stall and online together), pence saved (capped at what those
 * prints cost) and the note to show. `stallCount` is how many of them are stall prints.
 */
export function useStallMultibuy(items: Array<{ productId?: string | null; quantity?: number; pricing?: { sale_price?: number } | null; product?: any }>, opts: { refetchOnMount?: boolean } = {}) {
  const { tiers, printMedia } = useMultibuyConfig(opts);
  return useMemo(() => {
    const { count, subtotalPence, stallCount } = basketPrintSummary(items, printMedia);
    return { tiers, printMedia, printCount: count, stallCount, savingPence: stallMultibuySaving(count, subtotalPence, tiers), message: multibuyMessage(count, tiers, subtotalPence, stallCount > 0) };
  }, [items, tiers, printMedia]);
}
