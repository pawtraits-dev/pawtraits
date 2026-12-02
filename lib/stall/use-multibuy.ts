'use client';

import { useEffect, useMemo, useState } from 'react';
import { basketPrintSummary, multibuyLimited, multibuyMessage, multibuySavingPence, type MultibuyPctTier } from '@/lib/stall/multibuy';

interface Cfg { pctTiers: MultibuyPctTier[]; capPence: number; printMedia: string[] }
const OFF: Cfg = { pctTiers: [], capPence: 0, printMedia: [] };

let cached: (Cfg & { at: number }) | null = null;
/** How long the settings are trusted in the browser; the checkout page always asks again when it opens. */
export const MULTIBUY_TIERS_TTL_MS = 60_000;

/**
 * The multi-buy percentages, the cap and the print media that count, from the settings. Off until they arrive (and if
 * the fetch fails), so a page never shows or takes off more than the server will. Same functions as the server (lib/stall/multibuy.ts).
 */
export function useMultibuyConfig(opts: { refetchOnMount?: boolean } = {}): Cfg {
  const fresh = () => !!cached && Date.now() - cached.at < MULTIBUY_TIERS_TTL_MS;
  const [cfg, setCfg] = useState<Cfg>(cached ? { pctTiers: cached.pctTiers, capPence: cached.capPence, printMedia: cached.printMedia } : OFF);
  useEffect(() => {
    if (fresh() && !opts.refetchOnMount) { setCfg({ pctTiers: cached!.pctTiers, capPence: cached!.capPence, printMedia: cached!.printMedia }); return; }
    let live = true;
    fetch('/api/public/stall-multibuy', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (j && Array.isArray(j.pctTiers)) {
          cached = {
            pctTiers: j.pctTiers.filter((t: any) => Number.isInteger(t?.count) && Number.isInteger(t?.pct)),
            capPence: Number.isInteger(j.capPence) && j.capPence > 0 ? j.capPence : 0,
            printMedia: Array.isArray(j.printMedia) ? j.printMedia.filter((m: any) => typeof m === 'string') : [],
            at: Date.now(),
          };
          if (live) setCfg({ pctTiers: cached.pctTiers, capPence: cached.capPence, printMedia: cached.printMedia });
        }
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return cfg;
}

/**
 * The basket's multi-buy figures: prints counted (stall and online together), what they cost, the multi-buy saving
 * on its own (`savingPence`: before it is weighed against a referral or partner discount with chooseDiscount) and
 * the note to show when the multi-buy is the discount applied. `stallCount` is how many of the prints are stall prints.
 */
export function useStallMultibuy(items: Array<{ productId?: string | null; quantity?: number; pricing?: { sale_price?: number } | null; product?: any }>, opts: { refetchOnMount?: boolean } = {}) {
  const { pctTiers, capPence, printMedia } = useMultibuyConfig(opts);
  return useMemo(() => {
    const { count, subtotalPence, stallCount } = basketPrintSummary(items, printMedia);
    return {
      pctTiers, capPence, printMedia,
      printCount: count, printsSubtotalPence: subtotalPence, stallCount,
      savingPence: multibuySavingPence(count, subtotalPence, pctTiers, capPence),
      /** The limit cut the saving below the tier percentage (the line label then shows no percent) */
      limited: multibuyLimited(count, subtotalPence, pctTiers, capPence),
      message: multibuyMessage(count, pctTiers, subtotalPence, capPence, stallCount > 0),
    };
  }, [items, pctTiers, capPence, printMedia]);
}
