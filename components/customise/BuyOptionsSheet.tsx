'use client';

/**
 * Bottom sheet listing every way to buy a design, with prices.
 *
 *  - From a stall sticker: the print in the customer's hand is highlighted as
 *    "Take it home now" (stall price). Other sizes are made to order and delivered.
 *  - Custom portraits: digital download + all print options for the format.
 *  - "Checkout now" or "Add to basket & keep shopping" (multiple purchases).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ChevronDown, Download, Truck, ShoppingBag, X, Hand } from 'lucide-react';
import { useHybridCart } from '@/lib/hybrid-cart-context';
import { useToast } from '@/components/ui/use-toast';
import { buildStallCartProduct, SIZE_NAMES, isStallProductId } from '@/lib/cart/items';
import { track } from '@/lib/tracking/events';
import { orientationOf, printSizeFor, type CropPosition, type Orientation } from '@/lib/print/print-geometry';
import { cssObjectPosition } from '@/lib/print/print-crop';
import { orientedSize } from '@/lib/products/shape-family';
import { shippingSummary } from '@/lib/shipping/rates';
import { framedProductAllowed } from '@/lib/frames/rules';
import { framedPrintShape } from '@/lib/frames/print';
import { compoundShapeForSize } from '@/lib/compound/print-shape';
import type { Shape } from '@/lib/compound/types';
import { basketPrintSummary, chooseDiscount, isMultibuyPrintProduct, multibuyMessage } from '@/lib/stall/multibuy';
import { useMultibuyConfig } from '@/lib/stall/use-multibuy';
import MultibuyNote from '@/components/stall/MultibuyNote';
import { STALL_OPTION, defaultSelection, gbp, isFoamRow, isStallOfferUsable, madeToOrderRows, selectionLine } from '@/lib/customise/buy-options';

export interface BuyTarget {
  kind: 'catalog' | 'custom';
  imageId: string;          // id stored on the basket line (catalogue image or custom image)
  catalogImageId: string;   // for analytics audiences
  imageUrl: string;
  title: string;            // basket/order title (never the breed description for custom portraits)
  formatId?: string | null;
  themeName?: string | null;
  /** Physical products only (e.g. a mug wrap is sold as a mug, not as a download) */
  physicalOnly?: boolean;
  /** A framed card: a print, a download or both (not a mug or phone case); each print size shows the frame fitted to its shape (watermarked thumbnails from the server) */
  frame?: { thumbs: Partial<Record<'2:3' | '3:4', string>> | null } | null;
  /** Where the design's print crops sit (lib/print/print-crop.ts); null = centre */
  printCrop?: CropPosition | null;
  /** A compound design (Mugshot, Wanted poster): prints and downloads only; each print size shows its own laid-out picture */
  compound?: { thumbs: Partial<Record<Shape, string>> | null } | null;
}

export interface StallOfferView {
  available: boolean;
  locationName?: string;
  size?: 'S' | 'M' | 'L' | 'XL';
  pricePence?: number;
  listPricePence?: number;
  discountPct?: number;
}

interface ProductRow {
  id: string; name: string; product_type: string; size_code?: string; size_name?: string;
  width_cm?: number; height_cm?: number; media_name?: string; media_description?: string; gelato_sku?: string;
  medium?: any; format?: any;
  pricing: { id: string; sale_price: number; discount_price?: number | null; is_on_sale?: boolean; currency_code: string; currency_symbol: string; product_id: string; country_code: string };
}

/** Foamex (the stall's prints): open by default, and what a scanned size matches */
const isFoam = (p: ProductRow) => isFoamRow(p);
const pence = (p: ProductRow['pricing']) => (p.is_on_sale && p.discount_price ? p.discount_price : p.sale_price);

/** Brand-voice line for each Foamex size (shown under the size name) */
const SIZE_LINES: Record<string, string> = { S: 'Sweet and petite', M: 'Just right', L: 'Large and in charge', XL: 'Make a statement' };
/** The 11oz mug Gelato prints (shown instead of the wrap's print size) */
const MUG_SIZE = 'Height 96 mm · base diameter 80 mm';

export default function BuyOptionsSheet({ open, onClose, target, stallOffer, scannedSize, inline = false, stallSlots }: {
  open: boolean;
  onClose: () => void;
  target: BuyTarget;
  stallOffer?: StallOfferView | null;
  scannedSize?: string | null;
  /** Render as a section of the page (design page) instead of a bottom sheet */
  inline?: boolean;
  /**
   * Design page opened from a stall sticker (inline only): the sheet lays the page out buy-first,
   * with one selection shared by both pairs of buttons. `middle` sits between the top buttons and
   * "Other sizes"; `footer` follows the lower buttons and is given the "UV-printed ..." line.
   */
  stallSlots?: { middle: ReactNode; footer: (info: { buyNote: string }) => ReactNode };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { items, addToCart } = useHybridCart();
  const { pctTiers: multibuyPct, capPence: multibuyCap, printMedia: multibuyMedia } = useMultibuyConfig();
  const [products, setProducts] = useState<ProductRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Shape of the design, so each size can show how it's cropped (S & L are 3:4 crops of a 2:3 design)
  const [orientation, setOrientation] = useState<Orientation | null>(null);
  useEffect(() => {
    if (!open || !target.imageUrl) return;
    const img = new window.Image();
    img.onload = () => setOrientation(orientationOf(img.naturalWidth, img.naturalHeight));
    img.src = target.imageUrl;
  }, [open, target.imageUrl]);
  const [busy, setBusy] = useState<'checkout' | 'basket' | null>(null);

  const stallAvailable = isStallOfferUsable(target.kind, stallOffer);
  // Set once the customer ticks or unticks anything: after that the defaults never overwrite their choice
  const touched = useRef(false);

  useEffect(() => {
    if (!open || products || !target.formatId) return;
    fetch(`/api/public/format-products?formatId=${target.formatId}&country=GB`)
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Could not load prices'); return d.products as ProductRow[]; })
      .then(all => {
        // A framed card is a print or a download, never a mug or phone case (lib/frames/rules.ts)
        const rows = target.frame || target.compound ? all.filter(framedProductAllowed) : target.physicalOnly ? all.filter(p => p.product_type !== 'digital_download') : all;
        setProducts(rows);
        if (!touched.current) setSelected(new Set(defaultSelection({
          rows, stallAvailable, kind: target.kind, frame: !!target.frame, physicalOnly: !!target.physicalOnly, inline, scannedSize,
        })));
      })
      .catch(e => setLoadError(e.message));
  }, [open, products, target.formatId, target.kind, target.physicalOnly, target.frame, target.compound, stallAvailable]);

  // The stall offer arrives from its own request, usually after the prices have loaded and been given
  // their default (the same-size print). The print in the customer's hand must win as soon as it is known.
  useEffect(() => {
    if (stallAvailable && !touched.current) setSelected(new Set([STALL_OPTION]));
  }, [stallAvailable]);

  // The frame or compound thumbnails that give each print size its own shape
  const shaped = target.frame ?? target.compound;
  const digital = (products ?? []).filter(p => p.product_type === 'digital_download');
  const stallLayout = inline && stallAvailable && !!stallSlots;
  // Made to order: when the print in hand is shown, its own size in foamex is not offered again
  const printsByMedium = useMemo(() => madeToOrderRows((products ?? []).filter(p => p.product_type !== 'digital_download'), stallAvailable, stallOffer?.size)
    .reduce<Record<string, ProductRow[]>>((acc, p) => { (acc[p.media_name || p.medium?.name || 'Prints'] ||= []).push(p); return acc; }, {}), [products, stallAvailable, stallOffer?.size]);

  // Each material folds away (a design has a dozen-plus print options); Foamex starts open, and
  // so does any material holding something already ticked, or the only one there is
  const [openMedia, setOpenMedia] = useState<Set<string> | null>(null);
  const isOpen = (medium: string, rows: ProductRow[]) => {
    if (Object.keys(printsByMedium).length <= 1) return true;
    if (openMedia) return openMedia.has(medium);
    return /foam/i.test(medium) || rows.some(p => selected.has(p.id));
  };
  const toggleMedium = (medium: string) => setOpenMedia(prev => {
    const base = prev ?? new Set(Object.entries(printsByMedium).filter(([m, rows]) => isOpen(m, rows)).map(([m]) => m));
    const next = new Set(base);
    if (next.has(medium)) next.delete(medium); else next.add(medium);
    return next;
  });

  const alreadyHasStallLine = items.some(i => isStallProductId(i.productId) && i.imageId === target.imageId);

  // Multi-buy: the prints being added (the stall print and any online prints ticked) join the ones already in the basket, so the saving they earn comes off the total shown
  const basketPrints = basketPrintSummary(items as any, multibuyMedia);
  const addsStallLine = selected.has(STALL_OPTION) && stallAvailable && !alreadyHasStallLine;
  const addedOnlinePrints = (products ?? []).filter(p => selected.has(p.id) && isMultibuyPrintProduct(p.product_type, p.medium?.slug, multibuyMedia));
  const addedCount = (addsStallLine ? 1 : 0) + addedOnlinePrints.length;
  const addedSubtotal = (addsStallLine ? stallOffer!.pricePence! : 0) + addedOnlinePrints.reduce((sum, p) => sum + pence(p.pricing), 0);
  const printCountAfter = basketPrints.count + addedCount;
  const printSubtotalAfter = basketPrints.subtotalPence + addedSubtotal;
  const stallInBasketAfter = basketPrints.stallCount > 0 || addsStallLine;
  const multibuyNote = (selected.has(STALL_OPTION) && stallAvailable) || addedOnlinePrints.length > 0
    ? multibuyMessage(printCountAfter, multibuyPct, printSubtotalAfter, multibuyCap, stallInBasketAfter) : null;

  const total = (() => {
    let t = 0;
    if (selected.has(STALL_OPTION) && stallAvailable) t += stallOffer!.pricePence!;
    for (const p of products ?? []) if (selected.has(p.id)) t += pence(p.pricing);
    // The saving the added prints earn on top of what the basket already has. This sheet knows no referral code, so only the multi-buy is weighed here (referralRate 0); the basket and checkout choose against a referral or partner discount.
    if (addedCount > 0) {
      const saved = (count: number, subtotal: number) => chooseDiscount({ printsSubtotalPence: subtotal, goodsSubtotalPence: subtotal, pctTiers: multibuyPct, printCount: count, capPence: multibuyCap, referralRate: 0 }).multibuyPence;
      t -= saved(printCountAfter, printSubtotalAfter) - saved(basketPrints.count, basketPrints.subtotalPence);
    }
    return t;
  })();

  // Every print bought on the website includes a free digital download of the design,
  // so never charge for the download alongside a print of the same design.
  const digitalIds = new Set(digital.map(p => p.id));
  const anyPrintSelected = Array.from(selected).some(id => id === STALL_OPTION || (!digitalIds.has(id) && (products ?? []).some(p => p.id === id)));
  useEffect(() => {
    if (!anyPrintSelected) return;
    setSelected(prev => {
      if (!Array.from(prev).some(id => digitalIds.has(id))) return prev;
      return new Set(Array.from(prev).filter(id => !digitalIds.has(id)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyPrintSelected]);

  const toggle = (id: string) => { touched.current = true; toggleSel(id); };
  const toggleSel = (id: string) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  async function add(then: 'checkout' | 'basket') {
    if (!selected.size) return;
    setBusy(then);
    try {
      const tracked: any[] = [];
      let stallAdded = false;
      if (selected.has(STALL_OPTION) && stallAvailable && !alreadyHasStallLine) {
        stallAdded = true;
        const { product, pricing } = buildStallCartProduct(stallOffer!.size!, stallOffer!.pricePence!);
        await addToCart({ productId: product.id, imageId: target.imageId, imageUrl: target.imageUrl, imageTitle: target.title, product: product as any, pricing: pricing as any, quantity: 1 } as any);
        tracked.push({ id: target.catalogImageId, name: target.title, variant: `stall_${stallOffer!.size}`, price: stallOffer!.pricePence! / 100 });
      }
      for (const p of products ?? []) {
        if (!selected.has(p.id)) continue;
        await addToCart({
          productId: p.id, imageId: target.imageId, imageUrl: target.imageUrl, imageTitle: target.title,
          product: p as any, pricing: p.pricing as any, quantity: 1,
          gelatoProductUid: p.gelato_sku,
          // Size as printed for this design (landscape designs print turned)
          printSpecs: p.width_cm ? (() => { const sz = orientation ? printSizeFor(p.width_cm, p.height_cm || p.width_cm, orientation) : null; return { width_cm: sz ? sz.widthMm / 10 : p.width_cm, height_cm: sz ? sz.heightMm / 10 : (p.height_cm || p.width_cm), medium: p.media_name || p.medium?.name || '', format: p.format?.name || '' }; })() : undefined,
        } as any);
        tracked.push({ id: target.catalogImageId, name: target.title, variant: p.product_type === 'digital_download' ? 'digital' : p.size_code || p.name, price: pence(p.pricing) / 100 });
      }
      if (tracked.length) track.addToCart(tracked);

      if (then === 'checkout') {
        router.push('/shop/checkout');
      } else {
        onClose();
        if (!inline) setSelected(new Set());
        toast({
          title: 'Added to your basket 🛍️',
          description: (addedCount > 0 || stallAvailable ? multibuyMessage(printCountAfter, multibuyPct, printSubtotalAfter, multibuyCap, stallInBasketAfter) : null) ?? (stallAvailable ? 'Scan another print or keep browsing — check out whenever you’re ready.' : 'Keep browsing — your basket is in the top bar.'),
        });
      }
    } catch (e: any) {
      toast({ title: 'Couldn’t add to basket', description: e.message, variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  }

  // A size's thumbnail: the picture cut to its shape; for a framed card, the frame fitted to that shape
  const thumbFor = (p: ProductRow) => {
    const size = printSizeFor(p.width_cm!, p.height_cm!, orientation!);
    const shape = target.compound ? compoundShapeForSize(size) : shaped ? framedPrintShape(size) : null;
    const framedSrc = shape ? (shaped?.thumbs as Partial<Record<Shape, string>> | null | undefined)?.[shape] : null;
    return <ShapeThumb src={framedSrc || target.imageUrl} {...size} fitted={!!framedSrc} position={target.printCrop} />;
  };

  // What the buttons will buy, in words
  const selectedLabels = [
    ...(selected.has(STALL_OPTION) && stallAvailable ? [`The print in your hand · ${SIZE_NAMES[stallOffer!.size!]}`] : []),
    ...(products ?? []).filter(p => selected.has(p.id) && !(anyPrintSelected && digitalIds.has(p.id)))
      .map(p => p.product_type === 'digital_download' ? 'Digital download' : `${p.size_name || p.name} · ${p.media_name || p.medium?.name || 'print'}`),
  ];

  const sections = (
    <>
          {stallAvailable && (
            <section>
              {!stallLayout && <p className="mb-2 flex items-center gap-1 text-sm font-semibold text-gray-800"><Hand className="h-4 w-4" /> Take it home now{stallOffer!.locationName ? ` · ${stallOffer!.locationName}` : ''}</p>}
              <Option
                checked={selected.has(STALL_OPTION)} onClick={() => toggle(STALL_OPTION)} highlight
                disabled={alreadyHasStallLine}
                badge="The print in your hand"
                title={`${SIZE_NAMES[stallOffer!.size!]} print — ready now`}
                subtitle={alreadyHasStallLine ? 'Already in your basket' : `Pay on your phone and take it with you${stallLayout && stallOffer!.locationName ? ` · ${stallOffer!.locationName}` : ''}`}
                perk={alreadyHasStallLine ? undefined : 'Includes bonus digital copy'}
                price={gbp(stallOffer!.pricePence)}
                wasPrice={stallOffer!.discountPct ? gbp(stallOffer!.listPricePence) : undefined}
              />
            </section>
          )}

          {!products && !loadError && <div className="space-y-2">{[0, 1, 2].map(i => <div key={i} className="h-16 animate-pulse rounded-2xl bg-gray-100" />)}</div>}
          {loadError && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{loadError}</p>}

          {Object.entries(printsByMedium).map(([medium, rows]) => {
            const open = isOpen(medium, rows);
            const from = Math.min(...rows.map(p => pence(p.pricing)).filter(n => n > 0));
            const picked = rows.filter(p => selected.has(p.id)).length;
            const single = Object.keys(printsByMedium).length <= 1;
            return (
            <section key={medium}>
              {single ? (
                <p className="mb-2 flex items-center gap-1 text-sm font-semibold text-gray-800">
                  <Truck className="h-4 w-4" /> {medium} · {stallAvailable ? 'made to order, delivered' : 'printed and posted'}
                </p>
              ) : (
                <button type="button" onClick={() => toggleMedium(medium)} aria-expanded={open}
                  className="mb-2 flex min-h-11 w-full items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-left">
                  <Truck className="h-4 w-4 shrink-0 text-purple-700" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-gray-900">{medium}</span>
                    <span className="block text-xs text-gray-500">{Number.isFinite(from) ? `from ${gbp(from)} · ` : ''}{rows.length} size{rows.length === 1 ? '' : 's'} · {stallAvailable ? 'made to order, delivered' : 'printed and posted'}</span>
                  </span>
                  {picked > 0 && !open && <span className="rounded-full bg-purple-600 px-2 py-0.5 text-xs font-semibold text-white">{picked} chosen</span>}
                  <ChevronDown className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
              )}
              {open && <div className="space-y-2">
                {rows.map(p => {
                  const sameSize = !stallAvailable && !!scannedSize && p.size_code === scannedSize && isFoam(p);
                  // Mugs: say what the mug is, not the print area (20×9.6 cm is the wrap, not the mug)
                  const mug = /mug/i.test(medium);
                  if (mug) {
                    return (
                      <Option key={p.id} checked={selected.has(p.id)} onClick={() => toggle(p.id)}
                        title={`${p.size_name && !/\d+\s*[x×]\s*\d+/.test(p.size_name) ? p.size_name : '11 oz'} ceramic mug`}
                        subtitle={MUG_SIZE}
                        perk="Includes bonus digital copy"
                        price={gbp(pence(p.pricing))} />
                    );
                  }
                  return (
                    <Option key={p.id} checked={selected.has(p.id)} onClick={() => toggle(p.id)}
                      highlight={sameSize}
                      thumb={orientation && p.width_cm && p.height_cm ? thumbFor(p) : undefined}
                      badge={p.size_code === 'M' && isFoam(p) && !stallAvailable && !sameSize ? 'Most popular' : undefined}
                      title={`${p.size_name || p.name}${p.width_cm ? ` · ${orientedSize(p, orientation)}` : ''}`}
                      subtitle={sameSize ? 'Same size as the print you scanned' : (SIZE_LINES[p.size_code || ''] || p.media_description)}
                      perk="Includes bonus digital copy"
                      price={gbp(pence(p.pricing))} />
                  );
                })}
              </div>}
            </section>
            );
          })}

          {digital.length > 0 && (
            <section>
              <p className="mb-2 flex items-center gap-1 text-sm font-semibold text-gray-800"><Download className="h-4 w-4" /> Digital</p>
              <div className="space-y-2">
                {digital.map(p => (
                  <Option key={p.id} checked={!anyPrintSelected && selected.has(p.id)} onClick={() => !anyPrintSelected && toggle(p.id)}
                    disabled={anyPrintSelected}
                    title={anyPrintSelected ? 'Digital download — included free' : 'Digital download only'}
                    subtitle={anyPrintSelected ? 'Comes free with the print you’ve chosen' : 'High-resolution Pawtrait · instant · perfect for phones and socials'}
                    price={anyPrintSelected ? 'Free' : gbp(pence(p.pricing))}
                    wasPrice={anyPrintSelected ? gbp(pence(p.pricing)) : undefined}
                    thumb={shaped ? (() => {
                      const land = !!target.compound?.thumbs?.['3:2'];
                      const src = land ? target.compound?.thumbs?.['3:2'] : shaped.thumbs?.['2:3'];
                      return <ShapeThumb src={src || target.imageUrl} widthMm={land ? 300 : 200} heightMm={land ? 200 : 300} fitted={!!src} position={target.printCrop} />;
                    })() : undefined} />
                ))}
              </div>
            </section>
          )}

          {products && products.length === 0 && !stallAvailable && (
            <p className="text-sm text-gray-600">No products are set up for this design’s format yet.</p>
          )}
    </>
  );

  const actions = (
    <>
          <button onClick={() => add('checkout')} disabled={!selected.size || !!busy}
            className="flex h-14 w-full items-center justify-between rounded-2xl bg-purple-600 px-5 text-lg font-semibold text-white shadow-lg disabled:bg-purple-300">
            <span className="flex items-center gap-2"><ShoppingBag className="h-5 w-5" />{busy === 'checkout' ? 'One moment…' : inline ? 'Buy now' : 'Checkout now'}</span>
            {total > 0 && <span>{gbp(total)}</span>}
          </button>
          <button onClick={() => add('basket')} disabled={!selected.size || !!busy}
            className="h-12 w-full rounded-2xl border-2 border-purple-600 font-semibold text-purple-800 disabled:border-purple-200 disabled:text-purple-300">
            {busy === 'basket' ? 'Adding…' : inline ? 'Add to basket' : 'Add to basket & keep shopping'}
          </button>
    </>
  );

  const selectedLine = (
    <p className="mb-2 text-sm font-medium text-gray-800" aria-live="polite">{selectionLine(selectedLabels, total)}</p>
  );
  const multibuyBlock = <MultibuyNote message={multibuyNote} className="mb-2" />;

  const hasPrints = stallAvailable || Object.keys(printsByMedium).length > 0;
  const mediaNames = Object.keys(printsByMedium);
  const offersFoamex = stallAvailable || mediaNames.some(m => /foam/i.test(m));
  const mugOnly = !stallAvailable && mediaNames.length > 0 && mediaNames.every(m => /mug/i.test(m));

  if (stallLayout) {
    const buyNote = 'UV-printed on eco-friendly recycled Foamex, ready to lean or hang.';
    return (
      <>
        <section aria-label="Buy this print" className="mt-5">
          {selectedLine}
          {multibuyBlock}
          <div className="space-y-2">{actions}</div>
        </section>
        {stallSlots!.middle}
        <section aria-labelledby="buy-heading" className="mt-8">
          <h2 id="buy-heading" className="mb-3 text-lg font-bold text-gray-900">Other sizes</h2>
          <div className="space-y-5">{sections}</div>
          <div className="mt-4">{selectedLine}</div>
          <div className="space-y-2">{actions}</div>
          {hasPrints && <p className="mt-3 text-center text-xs text-gray-500">Tracked delivery per order: {shippingSummary()}</p>}
        </section>
        {stallSlots!.footer({ buyNote })}
      </>
    );
  }

  if (inline) {
    return (
      <section aria-labelledby="buy-heading" className="mt-8">
        <h2 id="buy-heading" className="text-lg font-bold text-gray-900">Or buy it as it is</h2>
        <p className="mt-0.5 mb-4 text-sm text-gray-500">
          {offersFoamex || !products ? 'UV-printed on eco-friendly recycled Foamex, ready to lean or hang.' : mugOnly ? 'Printed on an 11 oz ceramic mug and posted to you.' : hasPrints ? 'Printed to order and posted to you.' : 'This design is available as a high-resolution digital download.'}
        </p>
        <div className="space-y-5">{sections}</div>
        <div className="mt-4 space-y-2">{actions}</div>
        {hasPrints && <p className="mt-3 text-center text-xs text-gray-500">Tracked delivery per order: {shippingSummary()}</p>}
      </section>
    );
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Buy options">
      <button className="absolute inset-0 bg-black/40" aria-label="Close" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[88dvh] max-w-xl flex-col rounded-t-3xl bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b px-4 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={target.imageUrl} alt="" className="h-12 w-10 rounded-lg object-cover" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-purple-700">{target.kind === 'custom' ? 'Your Pawtrait' : 'This Pawtrait'}</p>
            <p className="truncate font-semibold text-gray-900">{target.title}</p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-500" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">{sections}</div>
        <div className="border-t bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">{actions}</div>
      </div>
    </div>
  );
}

/** The design cropped to a print's shape — exactly how that size will be printed (at the design's print crop position). */
function ShapeThumb({ src, widthMm, heightMm, fitted, position }: { src: string; widthMm: number; heightMm: number; fitted?: boolean; position?: CropPosition | null }) {
  const h = 44;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" aria-hidden className={`shrink-0 rounded-md ${fitted ? 'object-fill' : 'object-cover object-center'} shadow-sm ring-1 ring-black/5`}
      style={{ height: h, width: Math.round((h * widthMm) / heightMm), ...(fitted ? {} : { objectPosition: cssObjectPosition(position) }) }} />
  );
}

function Option({ checked, onClick, title, subtitle, price, wasPrice, highlight, badge, disabled, perk, thumb, note }: {
  checked: boolean; onClick: () => void; title: string; subtitle?: string | null; price: string;
  wasPrice?: string; highlight?: boolean; badge?: string; disabled?: boolean; perk?: string;
  thumb?: ReactNode; note?: string | null;
}) {
  return (
    <button onClick={onClick} disabled={disabled} aria-pressed={checked}
      className={`flex w-full items-center gap-3 rounded-2xl border-2 p-4 text-left transition disabled:opacity-60 ${
        checked ? 'border-purple-600 bg-purple-50/50 ring-2 ring-purple-100' : highlight ? 'border-purple-300 bg-white' : 'border-gray-200 bg-white'}`}>
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${checked ? 'border-purple-600 bg-purple-600 text-white' : 'border-gray-300'}`}>
        {checked && <Check className="h-4 w-4" />}
      </span>
      {thumb}
      <span className="flex-1 min-w-0">
        {badge && <span className="mb-1 inline-block rounded-full bg-purple-600 px-2 py-0.5 text-[11px] font-semibold text-white">{badge}</span>}
        <span className="block font-semibold text-gray-900">{title}</span>
        {subtitle && <span className="block text-xs text-gray-500">{subtitle}</span>}
        {note && <span className="block text-xs text-gray-500">{note}</span>}
        {perk && <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-green-700"><Check className="h-3 w-3" />{perk}</span>}
      </span>
      <span className="text-right">
        <span className="block font-bold text-gray-900">{price}</span>
        {wasPrice && <span className="block text-xs text-gray-400 line-through">{wasPrice}</span>}
      </span>
    </button>
  );
}
