'use client';

/**
 * Customise page (client part): mobile-first. Works without an account (guest previews, limited per
 * device per day by an admin setting).
 *
 *   ┌ hero image ──────────────┐
 *   │ 🐾 Put my pet in this    │  → photo step → generating → result → buy
 *   │ 🛍️ Buy this print        │  → stall: take it home now (pay on phone)
 *   └──────────────────────────┘     online: delivered print options
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { breedBrowseHref } from '@/lib/catalog/browse-params';
import { ArrowLeft, ArrowLeftRight, Camera, ImagePlus, Sparkles, ShoppingBag, Share2, RotateCcw, Check, X, ChevronDown } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import UserAwareNavigation from '@/components/UserAwareNavigation';
import ShareReferral from '@/components/referrals/ShareReferral';
import ReferralBanner from '@/components/referrals/ReferralBanner';
import { CountryProvider } from '@/lib/country-context';
import StickyActionBar from '@/components/customise/StickyActionBar';
import BasketBar from '@/components/customise/BasketBar';
import { useHybridCart } from '@/lib/hybrid-cart-context';
import { preparePetPhoto } from '@/lib/client/resize-photo';
import { track } from '@/lib/tracking/events';
import BuyOptionsSheet, { type BuyTarget } from '@/components/customise/BuyOptionsSheet';
import { isStallOfferUsable } from '@/lib/customise/buy-options';
import { customPortraitTitle } from '@/lib/cart/items';
import { extractDescriptionTitle } from '@/lib/utils';
import { designTitle, plainText } from '@/lib/text/plain';
import MoreLikeThis from '@/components/customise/MoreLikeThis';
import DesignChips, { useDesignCollections } from '@/components/customise/DesignChips';
import TeamPicker from '@/components/customise/TeamPicker';
import { cleanKitName } from '@/lib/collections/sports-teams';
import { cleanSlogan, SLOGAN_MAX } from '@/lib/collections/slogan';
import { cleanPetName, escapeWords, fillWords, PET_NAME_MAX } from '@/lib/picture-words';
import type { Caption as CaptionText } from '@/lib/captions/caption';
import { frameTitle, type FrameCard as FrameCardText } from '@/lib/frames/frame';
import EmailPreviewCard from '@/components/previews/EmailPreviewCard';
import { FrameSwitch, FrameToggle, type FrameChoiceInfo } from '@/components/customise/FrameToggle';
import DesignQuizLink from '@/components/quiz/DesignQuizLink';
import { collectionHref } from '@/lib/collections/href';
import { CUSTOM_PICTURES_USE_DESIGN_CROP } from '@/lib/print/print-crop';
import type { CustomerVariable } from '@/lib/compound/values';
import type { Shape } from '@/lib/compound/types';
import CompoundOptions from '@/components/customise/CompoundOptions';
import { initialValues, prefillName, sameValues, valuesReady } from '@/components/customise/compound-form';

interface Pet {
  pet_id: string;
  name: string;
  breed_name?: string;
  primary_photo_url?: string;
  animal_type?: 'dog' | 'cat';
}

interface CatalogImage {
  id: string;
  description: string;
  imageUrl: string;
  theme?: { id?: string; name: string; displayName?: string };
  style?: { name: string; displayName?: string };
  breed?: { id?: string; name: string; displayName?: string; animalType?: 'dog' | 'cat' | null };
  format?: { id: string; name: string; aspectRatio: string };
  isMultiSubject?: boolean;
  subjectCount?: number;
  /** Wraparound (2:1) designs: the design on a mug, both sides */
  mugMockups?: { pet?: string; text?: string };
  /** Personalised football kit: the customer chooses the name and number on the shirt */
  kit?: { name: string; number: number | null; motto?: string | null } | null;
  /** Words on the picture: the customer's pet's name or breed in the sentence (live preview URL with a token) */
  words?: { template: string; phrase: string; previewUrl: string; token: string } | null;
  /** Caption plate (Pawsonality type or Zodiac sign + tagline): optional; dog and cat wording */
  frame?: { dog: FrameCardText | null; cat: FrameCardText | null; designAnimal: 'dog' | 'cat'; nameMax: number; on: boolean; framedUrl?: string | null; cleanUrl?: string | null; previews: { dog: string | null; cat: string | null }; thumbs: Partial<Record<'2:3' | '3:4', string>> | null } | null;
  /** Where the design's print crops sit (lib/print/print-crop.ts); null = centre */
  printCrop?: { x?: number | null; y?: number | null } | null;
  caption?: { dog: CaptionText | null; cat: CaptionText | null; designAnimal: 'dog' | 'cat'; on: boolean; previews: { dog: string | null; cat: string | null } } | null;
  /** One per pet in the picture, left to right: photo N replaces slot N (multi-pet plan phase 2) */
  slots?: { label: string; breedName: string | null; animalType: 'dog' | 'cat' | null; pose: string | null }[];
  /** Compound design (Mugshot, Wanted poster): null for every other design */
  compound?: null | { available: false } | { available: true; slotCount: number; slotLabels: string[]; variables: CustomerVariable[]; thumbs: Partial<Record<Shape, string>> };
}

interface CustomImage {
  id: string;
  mugMockups?: { pet?: string; text?: string };   // wraparound designs: the finished painting on a mug
  pet_name?: string | null;
  generated_image_url: string | null;
  frame?: { thumbs: Partial<Record<'2:3' | '3:4', string>> } | null;
  frameChoice?: FrameChoiceInfo | null;   // with or without the frame, and which they have now
  /** A finished compound picture: its words, whether they can still change, and the buy-sheet thumbnails */
  compound?: { values: Record<string, string>; canChange: boolean; thumbs: Partial<Record<Shape, string>> } | null;
  share_token: string | null;
  /** A paid order has this portrait */
  purchased?: boolean;
  status: 'pending' | 'generating' | 'complete' | 'failed';
}

interface StallOffer {
  available: boolean;
  locationName?: string;
  locationCode?: string;
  size?: 'S' | 'M' | 'L' | 'XL';
  pricePence?: number;
  listPricePence?: number;
  discountPct?: number;
}

type Step = 'choose' | 'photo' | 'generating' | 'result' | 'failed' | 'limit';

const PROGRESS_IMAGES = [
  'https://res.cloudinary.com/dnhzfz8xv/image/upload/v1770800877/pawcasso-progress-1_selbwy.png',
  'https://res.cloudinary.com/dnhzfz8xv/image/upload/v1770811121/pawcasso-progress-4_epyie9.png',
  'https://res.cloudinary.com/dnhzfz8xv/image/upload/v1770800877/pawcasso-progress-2_m14aix.png',
  'https://res.cloudinary.com/dnhzfz8xv/image/upload/v1770800876/pawcasso-progress-3_sxffsu.png',
];
const FAIL_IMAGE = 'https://res.cloudinary.com/dnhzfz8xv/image/upload/v1770809160/pawcasso-progress-fail_nusyud.png';
// Paintings take ~15s: check every 2.5s at first, then every second so a finished one shows quickly
const POLL_SLOW_MS = 2500;
const POLL_FAST_MS = 1000;
const POLL_FAST_AFTER_MS = 9000;
const PRELOAD_TIMEOUT_MS = 8000;

/** Load (and decode) an image before showing it, so the result appears all at once */
function preloadImage(src: string, timeoutMs = PRELOAD_TIMEOUT_MS): Promise<void> {
  return new Promise(resolve => {
    const img = new Image();
    const done = () => resolve();
    const timer = setTimeout(done, timeoutMs);
    img.onload = () => { clearTimeout(timer); (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(done); };
    img.onerror = () => { clearTimeout(timer); done(); };
    img.src = src;
  });
}
const POLL_TIMEOUT_MS = 4 * 60 * 1000;
const SIZE_LABEL: Record<string, string> = { S: 'Small', M: 'Medium', L: 'Large', XL: 'Extra large' };

const gbp = (p?: number) => (p === undefined ? '' : `£${(p / 100).toFixed(p % 100 === 0 ? 0 : 2)}`);
const ratio = (ar?: string) => ({ aspectRatio: ar ? ar.replace(':', ' / ') : '1 / 1' });
/** Hero sized so the page's main buttons stay above the fold on a phone */
const heroStyle = (ar: string | undefined, maxVh: number) => {
  const [w, h] = (ar || '1:1').split(':').map(Number);
  const r = w && h ? w / h : 1;
  const height = `min(${maxVh}dvh, calc((min(100vw, 36rem) - 2rem) / ${r}))`;
  return { aspectRatio: `${w || 1} / ${h || 1}`, height, width: 'auto', maxWidth: '100%' } as React.CSSProperties;
};
const lifeSavers = { fontFamily: 'var(--font-life-savers), cursive' };

/** The few query parameters that change what the first paint shows (read on the server, so the HTML matches) */
export interface CustomiseInitialQuery { src?: string | null; size?: string | null; from?: string | null }

const COLLECTION_FROM_RE = /^[a-z0-9-]+(\/[a-z0-9-]+){0,2}$/;
const QR_SIZES = ['S', 'M', 'L', 'XL'];

/**
 * `initialData` is the design as the server loaded it (same shape as /api/public/catalog-images/[id]).
 * When present the page renders it straight away, no skeleton and no fetch; when null (the server
 * could not load it) the page fetches it itself, as it always has. `missing` means the server
 * found no such public design: the page shows its "couldn’t find that design" message at once.
 */
export default function CustomiseClient({ initialData = null, initialQuery = {}, missing = false }: { initialData?: CatalogImage | null; initialQuery?: CustomiseInitialQuery; missing?: boolean }) {
  const params = useParams();
  const { toast } = useToast();
  const imageId = params.imageId as string;

  const [catalogImage, setCatalogImage] = useState<CatalogImage | null>(initialData);
  const [loading, setLoading] = useState(!initialData && !missing);
  const [loadError, setLoadError] = useState<string | null>(missing ? 'We couldn’t find that design.' : null);
  const [pets, setPets] = useState<Pet[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [stallOffer, setStallOffer] = useState<StallOffer | null>(null);
  const qrSize = initialQuery.size?.toUpperCase() || null;
  const [fromQr, setFromQr] = useState(initialQuery.src === 'qr');
  const [scannedSize, setScannedSize] = useState<string | null>(initialQuery.src === 'qr' && qrSize && QR_SIZES.includes(qrSize) ? qrSize : null);
  const [fromCollection, setFromCollection] = useState<string | null>(initialQuery.from && COLLECTION_FROM_RE.test(initialQuery.from) ? initialQuery.from : null);
  const chips = useDesignCollections(imageId);
  // Mug preview images that have finished loading (until then a grey pulse shows)
  const [mugLoaded, setMugLoaded] = useState<Set<string>>(new Set());
  const markMugLoaded = (src: string) => setMugLoaded(prev => (prev.has(src) ? prev : new Set(prev).add(src)));

  const [step, setStep] = useState<Step>('choose');
  // Personalised kit: name and number on the shirt
  const [kitName, setKitName] = useState('');
  const [kitNumber, setKitNumber] = useState(initialData?.kit ? (initialData.kit.number === null || initialData.kit.number === undefined ? '' : String(initialData.kit.number)) : '');
  const [slogan, setSlogan] = useState(initialData?.kit?.motto ? String(initialData.kit.motto).replace(/\n/g, ' ') : '');            // big text on the right; starts as the team motto
  const [sloganTouched, setSloganTouched] = useState(false);
  // Caption plate: on or off (starts as the design shows it)
  const [captionOn, setCaptionOn] = useState(!!initialData?.caption?.on);
  // Words on the picture: their pet's name, or their breed
  const [wordsMode, setWordsMode] = useState<'name' | 'breed'>('name');
  const [wordsName, setWordsName] = useState('');
  // Framed cards (zodiac sign / tarot card): the frame is always on; the pet's name on the banner is optional
  const [frameName, setFrameName] = useState('');
  const [withFrame, setWithFrame] = useState(true);   // "With frame" is the default; "Without frame" makes an ordinary portrait
  // Compound designs: the customer's words (a name per pet and the template's choices)
  const compoundInfo = catalogImage?.compound?.available ? catalogImage.compound : null;
  const [compoundValues, setCompoundValues] = useState<Record<string, string>>(() => initialValues(compoundInfo?.variables ?? []));
  const [compoundDraft, setCompoundDraft] = useState<Record<string, string> | null>(null);   // the words being changed on a finished picture
  const [updatingWords, setUpdatingWords] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [wordsPreview, setWordsPreview] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<Array<{ pet: Pet | null; file: File | null; preview: string | null; warning?: string | null }>>(
    Array.from({ length: initialData?.subjectCount || 1 }, () => ({ pet: null, file: null, preview: null })));
  const [preparing, setPreparing] = useState(false);
  const [customImage, setCustomImage] = useState<CustomImage | null>(null);
  const [progressIndex, setProgressIndex] = useState(0);
  const [rating, setRating] = useState(0);
  const [limitMessage, setLimitMessage] = useState<string | null>(null);
  const [buySheet, setBuySheet] = useState<'catalog' | 'custom' | null>(null);
  const photoSectionRef = useRef<HTMLDivElement>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clockRef = useRef<{ tapped: number; started?: number } | null>(null);
  const pollGenRef = useRef(0); // bumped to cancel a poll loop (new poll or leaving the page)

  const subjectCount = catalogImage?.subjectCount || 1;
  const trackItem = catalogImage ? { id: catalogImage.id, name: catalogImage.description?.slice(0, 80), category: catalogImage.theme?.name } : null;

  // ---- load ----
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const size = qs.get('size')?.toUpperCase() || null;
    // Came from a collection page: the back link returns there
    const from = qs.get('from');
    if (from && /^[a-z0-9-]+(\/[a-z0-9-]+){0,2}$/.test(from)) setFromCollection(from);
    if (qs.get('src') === 'qr') {
      setFromQr(true);
      if (size && ['S', 'M', 'L', 'XL'].includes(size)) {
        setScannedSize(size);
        try { sessionStorage.setItem('pt_qr_size', size); } catch { /* private mode */ }
      }
    }
    // Referral links (/r/<code> and old /shop links) carry ?ref= — checkout reads it from storage
    const ref = qs.get('ref');
    if (ref) { try { localStorage.setItem('referralCode', ref.toUpperCase()); } catch { /* private mode */ } }
    if (qs.get('start') === 'photo') setStep('photo');
    if (qs.get('buy') === '1') setBuySheet('catalog');

    if (missing) {
      // The server found no such public design: the page already shows the message
    } else if (initialData) {
      // The server already loaded the design: nothing to fetch; just report the view
      track.viewCustomise({ id: initialData.id, name: initialData.description?.slice(0, 80), category: initialData.theme?.name }, qs.get('src') || undefined);
    } else (async () => {
      try {
        const res = await fetch(`/api/public/catalog-images/${imageId}`);
        if (!res.ok) throw new Error('We couldn’t find that design.');
        const data: CatalogImage = await res.json();
        setCatalogImage(data);
        if (data.kit) setKitNumber(data.kit.number === null || data.kit.number === undefined ? '' : String(data.kit.number));
        if (data.kit?.motto) setSlogan(String(data.kit.motto).replace(/\n/g, ' '));
        if (data.caption) setCaptionOn(!!data.caption.on);
        const n = data.subjectCount || 1;
        if (data.compound?.available) setCompoundValues(initialValues(data.compound.variables));
        setSubjects(Array.from({ length: n }, () => ({ pet: null, file: null, preview: null })));
        track.viewCustomise({ id: data.id, name: data.description?.slice(0, 80), category: data.theme?.name }, qs.get('src') || undefined);
      } catch (e: any) {
        setLoadError(e.message);
      } finally {
        setLoading(false);
      }
    })();

    fetch('/api/customers/pets', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d) { setSignedIn(true); setPets(d.pets || []); } })
      .catch(() => {});

    fetch(`/api/stall/offer?imageId=${encodeURIComponent(imageId)}${size ? `&size=${size}` : ''}`, { credentials: 'include' })
      .then(r => r.json()).then(setStallOffer).catch(() => setStallOffer({ available: false }));

    return () => { pollGenRef.current++; if (pollRef.current) clearTimeout(pollRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageId]);

  // progress carousel while generating
  useEffect(() => {
    if (step !== 'generating') return;
    setProgressIndex(0);
    const t = setInterval(() => setProgressIndex(i => Math.min(i + 1, PROGRESS_IMAGES.length - 1)), 12000);
    return () => clearInterval(t);
  }, [step]);

  // ---- photo handling ----
  async function onFile(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    const raw = e.target.files?.[0];
    e.target.value = '';
    if (!raw) return;
    if (!raw.type.startsWith('image/') && !/\.(heic|heif)$/i.test(raw.name)) {
      toast({ title: 'That doesn’t look like a photo', description: 'Please choose a picture of your pet.', variant: 'destructive' });
      return;
    }
    setPreparing(true);
    const file = await preparePetPhoto(raw);
    setPreparing(false);
    if (file.size > 12 * 1024 * 1024) {
      toast({ title: 'Photo too large', description: 'Please pick a smaller photo (under 12MB).', variant: 'destructive' });
      return;
    }
    const preview = URL.createObjectURL(file);
    setSubjects(prev => prev.map((s, i) => (i === idx ? { pet: null, file, preview, warning: null } : s)));
    if (trackItem) track.photoAdded(trackItem);
    // Several pets: each photo should show one pet (advice only)
    if (subjectCount > 1) {
      const fd = new FormData();
      fd.append('photo', file);
      fetch('/api/public/photo-check', { method: 'POST', body: fd })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          const n = d?.pets;
          const warning = n === 0 ? 'We can’t see a pet in this photo. Try one where your pet is clearly in view.'
            : typeof n === 'number' && n > 1 ? `This photo has ${n} pets. Use a photo of just one pet for each place.` : null;
          if (warning) setSubjects(prev => prev.map((s, i) => (i === idx && s.file === file ? { ...s, warning } : s)));
        })
        .catch(() => {});
    }
  }

  /** Swap the photos of two places ("Left" ⇄ "Right") */
  function swapSubjects(a: number, b: number) {
    setSubjects(prev => prev.map((s, i) => (i === a ? prev[b] : i === b ? prev[a] : s)));
  }

  function choosePet(pet: Pet, idx: number) {
    setSubjects(prev => prev.map((s, i) => (i === idx ? { pet, file: null, preview: pet.primary_photo_url || null, warning: null } : s)));
    // The shirt shows the pet's name unless the customer has typed one
    if (catalogImage?.kit && !kitName.trim() && pet.name) setKitName(pet.name.toUpperCase().replace(/[^A-Z '\-]/g, '').slice(0, 12));
    if (catalogImage?.words && !wordsName.trim() && pet.name) setWordsName(pet.name.slice(0, PET_NAME_MAX));
    if (catalogImage?.frame && !frameName.trim() && pet.name) setFrameName(pet.name.slice(0, catalogImage.frame.nameMax || 14));
    if (compoundInfo && pet.name) setCompoundValues(prev => prefillName(prev, compoundInfo.variables, idx, pet.name));
  }
  function clearSubject(idx: number) {
    setSubjects(prev => prev.map((s, i) => (i === idx ? { pet: null, file: null, preview: null, warning: null } : s)));
  }

  const hasKit = !!catalogImage?.kit && subjectCount === 1;
  const kitNameOk = !hasKit || !!cleanKitName(kitName);
  const showSlogan = hasKit && !!catalogImage?.kit?.motto;
  const sloganOk = !showSlogan || !sloganTouched || !slogan.trim() || !!cleanSlogan(slogan);
  const hasWords = !!catalogImage?.words && subjectCount === 1;
  const wordsOk = !hasWords || wordsMode === 'breed' || !!cleanPetName(wordsName);
  // What the sentence will say: their name, their saved pet's breed, or (photo) worked out later
  const wordsPhrase = !hasWords ? '' : wordsMode === 'name'
    ? (cleanPetName(wordsName) || 'Biscuit')
    : subjects[0]?.pet?.breed_name ? `the ${subjects[0].pet.breed_name}` : (catalogImage?.words?.phrase || 'the dog');
  useEffect(() => {
    if (!hasWords || !catalogImage?.words) { setWordsPreview(null); return; }
    const w = catalogImage.words;
    const timer = setTimeout(() => setWordsPreview(w.previewUrl.replace(w.token, escapeWords(fillWords(w.template, wordsPhrase)))), 450);
    return () => clearTimeout(timer);
  }, [hasWords, catalogImage?.words, wordsPhrase]);
  const frameOk = !catalogImage?.frame || !withFrame || !frameName.trim() || !!cleanPetName(frameName);
  const compoundOk = !compoundInfo || valuesReady(compoundInfo.variables, compoundValues);
  const allReady = subjects.length > 0 && subjects.every(s => s.pet || s.file) && kitNameOk && sloganOk && wordsOk && frameOk && compoundOk;

  function startCustomise() {
    setStep('photo');
    setTimeout(() => photoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  // ---- generate + poll ----
  const poll = useCallback((id: string) => {
    const started = Date.now();
    if (pollRef.current) clearTimeout(pollRef.current);
    const gen = ++pollGenRef.current;
    const stop = () => { if (pollGenRef.current === gen) pollGenRef.current++; if (pollRef.current) clearTimeout(pollRef.current); };
    const next = () => {
      if (pollGenRef.current !== gen) return;
      const elapsed = Date.now() - started;
      pollRef.current = setTimeout(check, elapsed < POLL_FAST_AFTER_MS ? POLL_SLOW_MS : POLL_FAST_MS);
    };
    const check = async () => {
      try {
        const r = await fetch(`/api/customers/custom-images/${id}`, { credentials: 'include', cache: 'no-store' });
        if (r.ok) {
          const d: CustomImage = await r.json();
          if (pollGenRef.current !== gen) return;
          if (d.status === 'complete') {
            stop();
            const seen = Date.now();
            // Show the painting only once it has loaded (no blank frame)
            if (d.generated_image_url) await preloadImage(d.generated_image_url);
            const shown = Date.now();
            setCustomImage(d);
            setStep('result');
            if (trackItem) track.previewReady(trackItem, id);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            reportTiming(id, seen, shown);
            return;
          }
          setCustomImage(d);
          if (d.status === 'failed') {
            stop();
            setStep('failed');
            return;
          }
        }
      } catch { /* keep polling */ }
      if (Date.now() - started > POLL_TIMEOUT_MS) {
        stop();
        setStep('failed');
        return;
      }
      next();
    };
    next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogImage]);

  /** Phone-side timings (tap → painting on screen), saved next to the server's for Admin > AI costs */
  function reportTiming(id: string, seen: number, shown: number) {
    const clock = clockRef.current;
    clockRef.current = null;
    if (!clock?.started) return;
    const body = {
      submit: clock.started - clock.tapped,  // photo upload + server checks
      waiting: seen - clock.started,         // until the phone saw "complete"
      image_load: shown - seen,              // loading the watermarked preview
      total: shown - clock.tapped,
    };
    fetch(`/api/customers/custom-images/${id}/timing`, {
      method: 'POST', credentials: 'include', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => {});
  }

  async function generate() {
    if (!allReady || !catalogImage) return;
    const fd = new FormData();
    fd.append('catalogImageId', imageId);
    // Where the visitor came from (?src=… or a collection page), for Admin > Customisations
    const qs = new URLSearchParams(window.location.search);
    const source = qs.get('src') || (qs.get('from') ? 'collection' : '');
    if (source) fd.append('source', source);
    if (hasKit) { fd.append('kitName', kitName.trim().toUpperCase()); fd.append('kitNumber', kitNumber); }
    // Their own slogan (left alone, the team motto is used, with its own line breaks)
    if (showSlogan && sloganTouched && slogan.trim()) fd.append('slogan', slogan.trim());
    if (hasWords && wordsMode === 'name') fd.append('wordsName', wordsName.trim());
    if (catalogImage.caption) fd.append('caption', captionOn ? '1' : '0');
    if (compoundInfo) fd.append('compound', JSON.stringify(compoundValues));
    if (catalogImage.frame && !withFrame) fd.append('frame', 'off');
    else if (catalogImage.frame && frameName.trim()) fd.append('frameName', frameName.trim());
    subjects.forEach((s, i) => {
      const n = subjectCount > 1 ? String(i + 1) : '';
      if (s.pet) fd.append(`petId${n}`, s.pet.pet_id);
      else if (s.file) fd.append(`petPhoto${n}`, s.file);
    });
    clockRef.current = { tapped: Date.now() };
    setStep('generating');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (trackItem) track.previewRequested(trackItem);
    try {
      const res = await fetch('/api/customers/custom-images/generate', { method: 'POST', credentials: 'include', body: fd });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429 && data.code === 'GUEST_LIMIT_REACHED') {
        setLimitMessage(data.error);
        setStep('limit');
        return;
      }
      if (!res.ok || !data.id) throw new Error(data.error || 'Pawcasso dropped his brush — please try again.');
      if (clockRef.current) clockRef.current.started = Date.now();
      setCustomImage(data);
      poll(data.id);
    } catch (e: any) {
      toast({ title: 'Couldn’t start your portrait', description: e.message, variant: 'destructive' });
      setStep('photo');
    }
  }

  function tryAgain() {
    setCustomImage(null);
    setCompoundDraft(null);
    setUpdateError(null);
    setRating(0);
    setSubjects(Array.from({ length: subjectCount }, () => ({ pet: null, file: null, preview: null })));
    setStep('photo');
  }

  async function rate(stars: number) {
    if (!customImage || rating) return;
    setRating(stars);
    fetch(`/api/customers/custom-images/${customImage.id}/rate`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rating: stars }),
    }).catch(() => {});
  }

  async function share() {
    if (!customImage?.share_token) return;
    const url = `${window.location.origin}/share/custom/${customImage.share_token}`;
    let channel: 'native' | 'copy' | null = null;
    try {
      if (navigator.share) { await navigator.share({ title: 'My Pawtrait', text: 'Look what Pawcasso made of my pet! 🐾', url }); channel = 'native'; }
      else { await navigator.clipboard.writeText(url); toast({ title: 'Link copied!' }); channel = 'copy'; }
    } catch { /* user cancelled */ }
    // Count the share for Admin > Customisations
    if (channel) {
      fetch(`/api/customers/custom-images/${customImage.id}/share`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel }),
      }).catch(() => {});
    }
  }

  // ---- buy ----
  // Both open the buy sheet (all sizes & prices, checkout now / add to basket)
  function buyThisPrint() {
    if (!catalogImage) return;
    track.buyThisPrintClicked({ id: catalogImage.id, name: catalogImage.description, variant: stallOffer?.size, price: (stallOffer?.pricePence || 0) / 100 }, stallOffer?.available ? 'stall' : 'online');
    setBuySheet('catalog');
  }
  function buyCustom() {
    if (customImage) setBuySheet('custom');
  }

  const buyTarget: BuyTarget | null = !catalogImage ? null : (buySheet === 'custom' || step === 'result') && customImage
    ? {
        kind: 'custom', imageId: customImage.id, catalogImageId: catalogImage.id,
        imageUrl: customImage.generated_image_url || catalogImage.imageUrl,
        title: customPortraitTitle(customImage.pet_name, catalogImage.theme?.displayName || catalogImage.theme?.name),
        formatId: catalogImage.format?.id, themeName: catalogImage.theme?.name,
        // The portrait's own state decides (a framed card is not a mug or phone case); before it is known, a framed design counts as framed
        frame: customImage.compound ? null : customImage.frameChoice ? (customImage.frameChoice.state === 'on' ? { thumbs: customImage.frame?.thumbs ?? null } : null) : (customImage.frame ?? (catalogImage.frame?.dog || catalogImage.frame?.cat ? { thumbs: null } : null)),
        printCrop: CUSTOM_PICTURES_USE_DESIGN_CROP ? (catalogImage.printCrop ?? null) : null,
        ...(customImage.compound ? { compound: { thumbs: customImage.compound.thumbs } } : {}),
      }
    : {
        kind: 'catalog', imageId: catalogImage.id, catalogImageId: catalogImage.id, imageUrl: catalogImage.imageUrl,
        title: extractDescriptionTitle(catalogImage.description) || 'Pawtraits print', formatId: catalogImage.format?.id, themeName: catalogImage.theme?.name,
        frame: catalogImage.frame?.on ? { thumbs: catalogImage.frame.thumbs } : null,
        printCrop: catalogImage.printCrop ?? null,
        ...(catalogImage.compound ? { compound: { thumbs: catalogImage.compound.available ? catalogImage.compound.thumbs : null } } : {}),
      };

  // Design page opened from a stall sticker: buy first (print in hand ticked), then the pet, other sizes, about, more like this
  const stallFlow = !!buyTarget && !(catalogImage?.frame?.on && !withFrame) && isStallOfferUsable(buyTarget.kind, stallOffer);
  // ---- render ----
  if (loading) {
    return (
      <Shell>
        <div className="mx-auto max-w-xl px-4 pt-4 animate-pulse">
          <div className="aspect-[4/5] rounded-2xl bg-gray-200" />
          <div className="mt-4 h-6 w-2/3 rounded bg-gray-200" />
          <div className="mt-6 h-16 rounded-2xl bg-gray-200" />
          <div className="mt-3 h-16 rounded-2xl bg-gray-200" />
        </div>
      </Shell>
    );
  }
  if (loadError || !catalogImage) {
    return (
      <Shell>
        <div className="mx-auto max-w-md px-6 py-16 text-center">
          <p className="text-lg font-semibold text-gray-900">{loadError || 'Design not found'}</p>
          <Link href="/browse" className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-purple-600 px-6 font-semibold text-white">Browse designs</Link>
        </div>
      </Shell>
    );
  }

  // The design's picture: with or without its frame (zodiac and tarot designs); both are watermarked previews
  const designSrc = catalogImage.frame ? (withFrame ? catalogImage.frame.framedUrl : catalogImage.frame.cleanUrl) || catalogImage.imageUrl : catalogImage.imageUrl;
  const heroSrc = step === 'result' && customImage?.generated_image_url ? customImage.generated_image_url : designSrc;
  // A finished portrait's choice changed: fetch it again (new picture, new buy-sheet thumbnails)
  async function refreshCustomImage() {
    if (!customImage) return;
    const r = await fetch(`/api/customers/custom-images/${customImage.id}`, { credentials: 'include', cache: 'no-store' });
    if (r.ok) { const d: CustomImage = await r.json(); if (d.generated_image_url) await preloadImage(d.generated_image_url); setCustomImage(d); }
  }
  // Compound pictures: change the words (no new painting). The draft is a copy of the saved words until they edit it.
  const savedWords = customImage?.compound?.values ?? null;
  const draftWords = compoundDraft ?? savedWords;
  const wordsVariables = compoundInfo?.variables ?? [];
  const wordsChanged = !!savedWords && !!draftWords && !sameValues(savedWords, draftWords, wordsVariables);
  // Until the new words have been painted, nothing can be bought (the picture would not match the words)
  const wordsPending = wordsChanged || updatingWords;
  async function updateWords() {
    if (!customImage?.compound || !draftWords || !wordsChanged || !valuesReady(wordsVariables, draftWords) || updatingWords) return;
    setUpdatingWords(true);
    setUpdateError(null);
    try {
      const res = await fetch(`/api/customers/custom-images/${customImage.id}/compound`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: draftWords }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) { setUpdateError(data.error || 'We couldn’t update your picture just now. Please try again.'); return; }
      if (data.generated_image_url) await preloadImage(data.generated_image_url);
      setCustomImage(prev => (prev ? { ...prev, generated_image_url: data.generated_image_url, pet_name: data.pet_name, compound: data.compound } : prev));
      setCompoundDraft(null);
    } catch {
      setUpdateError('We couldn’t update your picture just now. Please try again.');
    } finally {
      setUpdatingWords(false);
    }
  }
  const themeName = catalogImage.theme?.displayName || catalogImage.theme?.name;
  const breedName = catalogImage.breed?.displayName || catalogImage.breed?.name;
  const title = designTitle(catalogImage.description, 'Pawtraits design');
  // Description without its bold title line, as plain text
  const aboutText = plainText((catalogImage.description || '').replace(/\*\*(.+?)\*\*/, '').trim());
  const moreLikeThis = <MoreLikeThis imageId={catalogImage.id} breedId={catalogImage.breed?.id} breedName={breedName ?? null} animalType={catalogImage.breed?.animalType ?? null} collection={chips?.collections[0] ?? null} tag={chips?.tags[0] ?? null} />;
  const putPetBlock = (
    <>
            <section className="mt-5 rounded-2xl border border-purple-200 bg-purple-50 p-4">
              {subjectCount > 1 ? (
                <>
                  <h2 className="text-lg font-bold text-gray-900">Put {subjectCount === 2 ? 'two' : subjectCount} pets in this picture</h2>
                  <p className="mt-0.5 text-sm text-gray-600">Add a photo of each pet (yours, a friend’s, a family pet) and Pawcasso paints them in, cats or dogs, any breed. Then choose a size.</p>
                </>
              ) : (
                <>
                  <h2 className="text-lg font-bold text-gray-900">Put your pet in this picture</h2>
                  <p className="mt-0.5 text-sm text-gray-600">Add a photo and Pawcasso paints your pet in, cat or dog, any breed. Then choose a size.</p>
                </>
              )}
              {catalogImage.compound?.available === false ? (
                <p className="mt-3 text-sm font-medium text-gray-800">You can’t make this one with your own pet just yet.</p>
              ) : (<>
              <button onClick={startCustomise}
                className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-purple-600 text-lg font-semibold text-white shadow-sm active:scale-[0.99] transition">
                <Camera className="h-5 w-5" /> {subjectCount > 1 ? 'Add the pets’ photos' : <>Add my pet&apos;s photo</>}
              </button>
              <p className="mt-2 text-center text-xs text-gray-500">Free preview in about a minute · no sign-up</p>
              </>)}
            </section>

            <DesignQuizLink imageId={catalogImage.id} themeName={themeName} />
    </>
  );

  async function shareDesign() {
    const url = `${window.location.origin}/customise/${imageId}`;
    try {
      if (navigator.share) await navigator.share({ title, text: 'Look at this Pawtrait 🐾', url });
      else { await navigator.clipboard.writeText(url); toast({ title: 'Link copied!' }); }
    } catch { /* cancelled */ }
  }

  return (
    <Shell>
      <div className="mx-auto max-w-xl px-4 pt-3 md:pt-6">
        <Link href={fromCollection ? collectionHref(fromCollection) : '/browse'} className="inline-flex items-center gap-1 text-sm text-gray-600 py-2">
          <ArrowLeft className="h-4 w-4" /> {fromCollection ? `Back to ${chips?.collections.find(c => c.path === fromCollection)?.name ?? 'collection'}` : 'All designs'}
        </Link>

        {/* HERO */}
        {step !== 'generating' && step !== 'failed' && step !== 'limit' && (
          <div className="relative mx-auto overflow-hidden rounded-2xl bg-gray-100 shadow-sm select-none"
            style={step === 'result' ? ratio(catalogImage.format?.aspectRatio) : heroStyle(catalogImage.format?.aspectRatio, step === 'photo' ? 30 : 70)}
            onContextMenu={e => e.preventDefault()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {/* The design's picture is the page's largest: eager and high priority, in the server HTML, never hidden until JS runs */}
            <img src={heroSrc} alt={title} className="absolute inset-0 h-full w-full object-contain pointer-events-none" draggable={false}
              loading="eager" fetchPriority="high" decoding="async" />
            {step === 'result' && (
              <span className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white">Preview · watermarked</span>
            )}
            {step === 'choose' && (
              <button onClick={shareDesign} aria-label="Share this design"
                className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow-sm">
                <Share2 className="h-5 w-5" />
              </button>
            )}
          </div>
        )}

        {/* Wraparound designs: how it looks on the mug, both sides (their painting once it's made) */}
        {(step === 'choose' || step === 'result') && (() => {
          const m = step === 'result' && customImage?.mugMockups?.pet ? customImage.mugMockups : catalogImage.mugMockups;
          if (!m?.pet) return null;
          return (
            <div className="mt-3">
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-gray-500">{step === 'result' ? 'Your mug' : 'On the mug'}</p>
              <div className="grid grid-cols-2 gap-2">
                {[m.pet, m.text].filter(Boolean).map((src, i) => (
                  <div key={src} className={`aspect-square w-full overflow-hidden rounded-xl ring-1 ring-gray-200 ${mugLoaded.has(src as string) ? 'bg-white' : 'animate-pulse bg-gray-100'}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={i === 0 ? 'The mug, pet side' : 'The mug, back'} className={`h-full w-full object-cover transition-opacity ${mugLoaded.has(src as string) ? 'opacity-100' : 'opacity-0'}`} loading="lazy" draggable={false} onContextMenu={e => e.preventDefault()}
                      ref={el => { if (el?.complete && el.naturalWidth) markMugLoaded(src as string); }}
                      onLoad={() => markMugLoaded(src as string)} onError={() => markMugLoaded(src as string)} />
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* CHOOSE — the design page (spec: docs/specs/customer-ux-round-1.md) */}
        {step === 'choose' && (
          <>
            <div className="mt-4">
              {breedName && (catalogImage.breed?.id
                ? <Link href={breedBrowseHref(catalogImage.breed.id, catalogImage.breed.animalType)} aria-label={`See all ${breedName} designs`} className="text-sm text-gray-600 underline-offset-2 hover:text-purple-700 hover:underline">
                    {breedName} <span className="font-semibold text-purple-700">· See all ›</span>
                  </Link>
                : <p className="text-sm text-gray-600">{breedName}</p>)}
              <h1 className="mt-0.5 text-[1.7rem] font-bold leading-tight text-gray-900" style={lifeSavers}>
                {fromQr ? 'Love this one?' : title}
              </h1>
              {!stallFlow && <DesignChips data={chips} />}
            </div>

            {catalogImage.frame && (
              <div className="mt-3">
                <FrameToggle value={withFrame ? 'on' : 'off'} onChange={v => setWithFrame(v === 'on')} />
                <p className="mt-1 text-xs text-gray-500">{withFrame ? 'Framed cards come as a print with a bonus digital copy, or as a digital download.' : 'Without the frame it is an ordinary picture: your own painting, as a print, download, mug or phone case.'}</p>
              </div>
            )}

            <TeamPicker imageId={catalogImage.id} />

            {stallOffer?.available && (
              <p className="mt-2 text-sm text-purple-800">
                Pay on your phone and take this {SIZE_LABEL[stallOffer.size || 'M'].toLowerCase()} print home now —
                no queue for the card reader, and a bonus digital copy too.
              </p>
            )}

            {!stallFlow && putPetBlock}

            {buyTarget && !(catalogImage.frame?.on && !withFrame) && (
              <BuyOptionsSheet inline open onClose={() => {}} target={buyTarget}
                stallOffer={stallOffer} scannedSize={scannedSize}
                stallSlots={stallFlow ? {
                  middle: putPetBlock,
                  footer: ({ buyNote }) => (
                    <>
                      <section aria-labelledby="about-heading" className="mt-8 border-t border-gray-200 pt-4">
                        <h2 id="about-heading" className="text-lg font-bold text-gray-900">About this design</h2>
                        <DesignChips data={chips} />
                        <p className="mt-3 text-sm text-gray-600">{buyNote}</p>
                        {aboutText && <p className="mt-2 text-sm leading-relaxed text-gray-600">{aboutText}</p>}
                      </section>
                      {moreLikeThis}
                    </>
                  ),
                } : undefined} />
            )}
            {catalogImage.frame?.on && !withFrame && (
              <p className="mt-4 rounded-2xl bg-gray-100 p-4 text-sm text-gray-800">The design as it stands is sold framed. To have it without the frame, add your pet&apos;s photo above: we paint your own picture, and then you choose a size.</p>
            )}

            {!stallFlow && aboutText && (
              <details className="mt-8 border-y border-gray-200">
                <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between font-semibold text-gray-900">
                  About this design <ChevronDown className="h-5 w-5 text-gray-500" />
                </summary>
                <p className="pb-4 text-sm leading-relaxed text-gray-600">{aboutText}</p>
              </details>
            )}

            {!stallFlow && moreLikeThis}

            <div className="h-24 md:hidden" aria-hidden />
            <BasketDock />
          </>
        )}

        {/* PHOTO */}
        {step === 'photo' && (
          <div ref={photoSectionRef} className="pt-4 scroll-mt-4">
            <h2 className="text-xl font-bold text-gray-900" style={lifeSavers}>
              {subjectCount > 1 ? `Add a photo for each of the ${subjectCount} pets` : 'Add a photo of your pet'}
            </h2>
            <p className="mt-1 text-sm text-gray-600">
              {subjectCount > 1
                ? 'One pet per photo, face on, good light. They don’t all have to be yours: add a friend’s or family pet too.'
                : 'Face on, good light, whole head in the picture. Pawcasso does the rest.'}
            </p>

            <div className="mt-4 space-y-4">
              {subjects.map((s, idx) => (
                <div key={idx}>
                  {subjectCount > 1 && (() => {
                    const slot = catalogImage.slots?.[idx];
                    const now = slot && (slot.breedName || slot.animalType) ? `currently ${/^[aeiou]/i.test(slot.pose || slot.breedName || slot.animalType || '') ? 'an' : 'a'} ${slot.pose ? `${slot.pose} ` : ''}${slot.breedName || slot.animalType}` : null;
                    return (
                      <p className="mb-2 text-sm text-gray-800">
                        <span className="font-semibold">{slot?.label || `Pet ${idx + 1}`}</span>
                        {now && <span className="text-gray-600"> · {now}</span>}
                      </p>
                    );
                  })()}
                  {s.preview ? (
                    <div className="relative flex items-center gap-3 rounded-2xl border-2 border-purple-500 bg-purple-50 p-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={s.preview} alt="" className="h-20 w-20 rounded-xl object-cover bg-purple-100"
                        onError={e => { (e.currentTarget as HTMLImageElement).src = 'data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect width=%2280%22 height=%2280%22 fill=%22%23ede9fe%22/><text x=%2240%22 y=%2250%22 font-size=%2232%22 text-anchor=%22middle%22>🐾</text></svg>'; }} />
                      <div className="flex-1">
                        <p className="font-semibold text-purple-900 flex items-center gap-1"><Check className="h-4 w-4" /> {s.pet ? s.pet.name : 'Photo added'}</p>
                        <button onClick={() => clearSubject(idx)} className="mt-1 text-sm text-purple-700 underline">Change photo</button>
                      </div>
                      <button onClick={() => clearSubject(idx)} aria-label="Remove photo" className="p-2 text-gray-500"><X className="h-5 w-5" /></button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <label className="flex h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl bg-purple-600 text-white active:scale-[0.99]">
                        <Camera className="h-7 w-7" />
                        <span className="font-semibold">Take a photo</span>
                        <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={e => onFile(e, idx)} />
                      </label>
                      <label className="flex h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-purple-300 bg-white text-purple-800 active:scale-[0.99]">
                        <ImagePlus className="h-7 w-7" />
                        <span className="font-semibold">From my photos</span>
                        <input type="file" accept="image/*,.heic,.heif" className="sr-only" onChange={e => onFile(e, idx)} />
                      </label>
                    </div>
                  )}

                  {s.warning && <p role="alert" className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{s.warning}</p>}

                  {!s.preview && signedIn && pets.length > 0 && (
                    <div className="mt-3">
                      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">Or pick one of your pets</p>
                      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 snap-x">
                        {pets.map(p => (
                          <button key={p.pet_id} onClick={() => choosePet(p, idx)} className="snap-start shrink-0 w-20 text-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {p.primary_photo_url
                              ? <img src={p.primary_photo_url} alt="" className="h-20 w-20 rounded-xl object-cover border" />
                              : <span className="flex h-20 w-20 items-center justify-center rounded-xl bg-gray-100 text-2xl">{p.animal_type === 'cat' ? '🐱' : '🐶'}</span>}
                            <span className="mt-1 block truncate text-xs text-gray-700">{p.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {subjectCount > 1 && idx < subjects.length - 1 && (subjects[idx].preview || subjects[idx + 1].preview) && (
                    <button onClick={() => swapSubjects(idx, idx + 1)} className="mx-auto mt-3 flex h-9 items-center gap-1.5 rounded-full border border-gray-300 px-4 text-sm font-medium text-gray-800 hover:border-purple-400">
                      <ArrowLeftRight className="h-4 w-4" aria-hidden /> Swap {catalogImage.slots?.[idx]?.label?.toLowerCase() || `pet ${idx + 1}`} and {catalogImage.slots?.[idx + 1]?.label?.toLowerCase() || `pet ${idx + 2}`}
                    </button>
                  )}
                </div>
              ))}
            </div>
            {compoundInfo && (
              <div className="mt-5 rounded-2xl border border-purple-200 bg-purple-50/50 p-4">
                <p className="font-semibold text-gray-900">The words on the picture</p>
                <div className="mt-3">
                  <CompoundOptions variables={compoundInfo.variables} values={compoundValues} onChange={setCompoundValues} />
                </div>
              </div>
            )}
            {hasKit && (
              <div className="mt-5 rounded-2xl border border-purple-200 bg-purple-50/50 p-4">
                <p className="font-semibold text-gray-900">Their name and number on the shirt</p>
                <p className="mt-0.5 text-sm text-gray-600">Painted on the back, just like a real match shirt.</p>
                <div className="mt-3 flex gap-3">
                  <label className="min-w-0 flex-1 text-sm font-medium text-gray-800">Name
                    <input value={kitName} onChange={e => setKitName(e.target.value.toUpperCase().replace(/[^A-Z '‘’\-]/g, '').slice(0, 12))}
                      placeholder="BISCUIT" autoCapitalize="characters" autoComplete="off" maxLength={12}
                      className="mt-1 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-lg font-semibold uppercase tracking-wide placeholder:font-normal placeholder:text-gray-400" />
                  </label>
                  <label className="w-24 text-sm font-medium text-gray-800">Number
                    <input value={kitNumber} onChange={e => setKitNumber(e.target.value.replace(/\D/g, '').slice(0, 2))}
                      inputMode="numeric" placeholder="–" maxLength={2}
                      className="mt-1 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-center text-lg font-semibold" />
                  </label>
                </div>
                <p className="mt-2 text-xs text-gray-500">Up to 12 letters. Leave the number empty for just the name.</p>
                {kitName.trim() && !cleanKitName(kitName) && <p role="alert" className="mt-1 text-sm text-red-700">Letters only please (spaces, hyphens and apostrophes are fine), and nothing rude.</p>}
                {showSlogan && (
                  <div className="mt-4">
                    <label className="block text-sm font-medium text-gray-800">The big words on the right
                      <input value={slogan} onChange={e => { setSlogan(e.target.value.toUpperCase().slice(0, SLOGAN_MAX)); setSloganTouched(true); }}
                        maxLength={SLOGAN_MAX} autoCapitalize="characters" autoComplete="off"
                        className="mt-1 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-base font-semibold uppercase tracking-wide" />
                    </label>
                    <p className="mt-1 text-xs text-gray-500">
                      That&apos;s the team&apos;s motto. Keep it, or write your own (up to {SLOGAN_MAX} characters).
                      {sloganTouched && slogan.trim() !== String(catalogImage.kit?.motto ?? '').replace(/\n/g, ' ') && (
                        <button type="button" onClick={() => { setSlogan(String(catalogImage.kit?.motto ?? '').replace(/\n/g, ' ')); setSloganTouched(false); }} className="ml-1 text-purple-700 underline">Use the team motto</button>
                      )}
                    </p>
                    {!sloganOk && <p role="alert" className="mt-1 text-sm text-red-700">Letters, numbers and simple punctuation only, and nothing rude.</p>}
                  </div>
                )}
              </div>
            )}
            {catalogImage.frame && (() => {
              // Worded for their pet: a saved pet's animal, else the design's (an uploaded photo is checked after)
              const animal = subjects[0]?.pet?.animal_type ?? catalogImage.frame.designAnimal;
              const c = catalogImage.frame[animal] ?? catalogImage.frame.dog ?? catalogImage.frame.cat;
              const preview = catalogImage.frame.previews[animal] ?? catalogImage.frame.previews.dog;
              if (!c) return null;
              const max = catalogImage.frame.nameMax || 14;
              return (
                <div className="mt-5 rounded-2xl border border-purple-200 bg-purple-50/50 p-4">
                  <p className="font-semibold text-gray-900">Your card</p>
                  <div className="mt-2"><FrameToggle value={withFrame ? 'on' : 'off'} onChange={v => setWithFrame(v === 'on')} /></div>
                  {withFrame ? (<>
                  <p className="mt-3 text-sm text-gray-700">It comes in this frame: “{frameTitle(c.title, frameName).toUpperCase()}”{c.tagline ? <> · <em>{c.tagline}</em></> : null}</p>
                  <label className="mt-3 block text-sm font-medium text-gray-900" htmlFor="frame-name">Pet&apos;s name on the card</label>
                  <input id="frame-name" value={frameName} onChange={e => setFrameName(e.target.value.slice(0, max))} maxLength={max}
                    placeholder="Optional" className="mt-1 h-12 w-full rounded-xl border border-gray-300 px-3 text-base text-gray-900" />
                  <p className="mt-1 text-xs text-gray-500">Up to {max} letters. You can leave it empty: the card then shows just its title.</p>
                  {frameName.trim() && !cleanPetName(frameName) && <p role="alert" className="mt-1 text-sm text-red-700">Letters only please (spaces, hyphens and apostrophes are fine), and nothing rude.</p>}
                  {!subjects[0]?.pet && <p className="mt-1 text-xs text-gray-500">Worded for a {animal}; we match it to your pet&apos;s photo.</p>}
                  {preview && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview} alt="How the card will look" className="mt-3 w-40 rounded-lg border border-purple-200" />
                  )}
                  </>) : (
                    <p className="mt-3 text-sm text-gray-700">Without the frame, you get an ordinary portrait with no card wording. You can add the frame again once it is ready.</p>
                  )}
                </div>
              );
            })()}
            {catalogImage.caption && (() => {
              // Worded for their pet: a saved pet's animal, else the design's (an uploaded photo is checked after)
              const animal = subjects[0]?.pet?.animal_type ?? catalogImage.caption.designAnimal;
              const c = catalogImage.caption[animal] ?? catalogImage.caption.dog ?? catalogImage.caption.cat;
              const preview = catalogImage.caption.previews[animal] ?? catalogImage.caption.previews.dog;
              if (!c) return null;
              return (
                <div className="mt-5 rounded-2xl border border-purple-200 bg-purple-50/50 p-4">
                  <label className="flex items-start gap-3">
                    <input type="checkbox" checked={captionOn} onChange={e => setCaptionOn(e.target.checked)} className="mt-1 h-5 w-5 accent-purple-600" />
                    <span>
                      <span className="block font-semibold text-gray-900">Add the name plate</span>
                      <span className="block text-sm text-gray-700">“{c.title}”{c.tagline ? <> · <em>{c.tagline}</em></> : null}</span>
                      {!subjects[0]?.pet && <span className="block text-xs text-gray-500">Worded for a {animal}; we match it to your pet&apos;s photo.</span>}
                    </span>
                  </label>
                  {captionOn && preview && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview} alt="How the name plate will look" className="mt-3 w-40 rounded-lg border border-purple-200" />
                  )}
                </div>
              );
            })()}
            {hasWords && catalogImage.words && (
              <div className="mt-5 rounded-2xl border border-purple-200 bg-purple-50/50 p-4">
                <p className="font-semibold text-gray-900">The words on the picture</p>
                <div className="mt-2 flex gap-2" role="radiogroup" aria-label="What the words say">
                  {(['name', 'breed'] as const).map(m => (
                    <button key={m} type="button" role="radio" aria-checked={wordsMode === m} onClick={() => setWordsMode(m)}
                      className={`h-10 flex-1 rounded-xl border text-sm font-semibold ${wordsMode === m ? 'border-purple-600 bg-purple-600 text-white' : 'border-gray-300 bg-white text-gray-800'}`}>
                      {m === 'name' ? 'Their name' : 'Their breed'}
                    </button>
                  ))}
                </div>
                {wordsMode === 'name' ? (
                  <label className="mt-3 block text-sm font-medium text-gray-800">Their name
                    <input value={wordsName} onChange={e => setWordsName(e.target.value.slice(0, PET_NAME_MAX))}
                      placeholder="Biscuit" autoCapitalize="words" autoComplete="off" maxLength={PET_NAME_MAX}
                      className="mt-1 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-lg font-semibold placeholder:font-normal placeholder:text-gray-400" />
                  </label>
                ) : (
                  <p className="mt-3 text-sm text-gray-600">
                    {subjects[0]?.pet?.breed_name ? `It will say “the ${subjects[0].pet.breed_name}”.` : 'We’ll work out their breed from the photo (or say “the dog” if they’re a lovely mix).'}
                  </p>
                )}
                {wordsMode === 'name' && wordsName.trim() && !cleanPetName(wordsName) && <p role="alert" className="mt-1 text-sm text-red-700">Letters only please (spaces, hyphens and apostrophes are fine), and nothing rude.</p>}
                <p className="mt-3 text-sm italic text-gray-700">“{fillWords(catalogImage.words.template, wordsPhrase)}”</p>
                {wordsPreview && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={wordsPreview} alt="How the words will look" className="mt-2 w-40 rounded-lg border border-purple-200" />
                )}
              </div>
            )}
            {preparing && <p className="mt-3 text-sm text-gray-500">Getting your photo ready…</p>}
            <p className="mt-4 text-xs text-gray-500">
              Your photo is used to make your portrait. We may show favourites on our website and Instagram with your pet’s first name only (<Link href="/terms" className="underline">terms</Link>). {!signedIn && <>No account needed — <Link href={`/auth/login?returnTo=/customise/${imageId}`} className="underline">sign in</Link> to use your saved pets.</>}
            </p>

            <StickyActionBar>
              {catalogImage.compound?.available === false ? (
                <p className="rounded-2xl bg-gray-100 p-4 text-center text-sm text-gray-800">You can’t make this one with your own pet just yet.</p>
              ) : (
              <button onClick={generate} disabled={!allReady || preparing}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-purple-600 text-lg font-semibold text-white shadow-lg disabled:bg-purple-300">
                <Sparkles className="h-5 w-5" /> {allReady ? 'Create my free preview' : !subjects.every(s => s.pet || s.file) ? (subjectCount > 1 ? 'Add all photos to continue' : 'Add a photo to continue') : !kitNameOk ? 'Add their name for the shirt' : !wordsOk ? 'Add their name for the picture' : !frameOk ? 'Check the name for the card' : !compoundOk ? (subjectCount > 1 ? 'Add each pet’s name' : 'Add your pet’s name') : 'Check the words'}
              </button>
              )}
              <button onClick={() => setStep('choose')} className="h-10 w-full text-sm text-gray-600">Back</button>
            </StickyActionBar>
          </div>
        )}

        {/* GENERATING */}
        {step === 'generating' && (
          <div className="pt-2 text-center">
            <div className="relative mx-auto w-full max-w-sm overflow-hidden rounded-2xl">
              <div className="flex transition-transform duration-700 ease-in-out" style={{ transform: `translateX(-${progressIndex * 100}%)` }}>
                {PROGRESS_IMAGES.map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={src} alt="" className="w-full shrink-0" />
                ))}
              </div>
            </div>
            <p className="mt-6 text-xl text-gray-800" style={lifeSavers}>
              {[
                'Pawcasso is contemplating his canvas…',
                'Capturing the essence of his new muse…',
                'Getting that personality just right…',
                'Final flourishes — nearly there!',
              ][progressIndex]}
            </p>
            <div className="mx-auto mt-5 h-2 w-56 overflow-hidden rounded-full bg-purple-100">
              <div className="h-full rounded-full bg-purple-600 transition-all duration-[12000ms] ease-linear" style={{ width: `${25 + progressIndex * 25}%` }} />
            </div>
            <p className="mt-4 text-sm text-gray-500">Usually under a minute. Keep this page open.</p>
          </div>
        )}

        {/* RESULT */}
        {step === 'result' && customImage && (
          <>
            <h2 className="mt-4 text-2xl font-bold text-gray-900" style={lifeSavers}>Ta-da! 🎨</h2>
            <p className="mt-1 text-gray-600">Love it? Get it as a print, or a high-res download for your phone.</p>

            <div className="mt-4 rounded-2xl bg-purple-50 p-4 text-center">
              <p className="text-sm font-medium text-purple-900">How did Pawcasso do?</p>
              <div className="mt-2 flex justify-center gap-1">
                {[1, 2, 3, 4, 5].map(n => (
                  <button key={n} onClick={() => rate(n)} aria-label={`${n} hearts`}
                    className={`h-11 w-11 text-2xl transition ${n <= rating ? 'scale-110' : 'opacity-40 grayscale'}`}>❤️</button>
                ))}
              </div>
              {rating > 0 && <p className="mt-1 text-xs text-purple-700">Thanks — he’s blushing.</p>}
            </div>

            {customImage && <EmailPreviewCard imageId={customImage.id} signedIn={signedIn} />}

            {customImage.purchased && (
              <ShareReferral className="mt-4" placement="custom_portrait" petName={customImage.pet_name} designId={catalogImage.id} imageUrl={customImage.generated_image_url} />
            )}

            {customImage.compound && compoundInfo && draftWords && (
              <section className="mt-4 rounded-2xl border border-purple-200 bg-white p-4" aria-labelledby="change-words-heading">
                <h3 id="change-words-heading" className="text-lg font-bold text-gray-900">Change the words</h3>
                <div className="mt-3">
                  <CompoundOptions variables={wordsVariables} values={draftWords} onChange={setCompoundDraft} disabled={!customImage.compound.canChange || updatingWords} />
                </div>
                {!customImage.compound.canChange ? (
                  <p className="mt-3 text-sm text-gray-700">These words can no longer be changed. Make a new picture to try other words.</p>
                ) : (
                  <button type="button" onClick={updateWords} disabled={!wordsChanged || !valuesReady(wordsVariables, draftWords) || updatingWords}
                    className="mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-purple-600 font-semibold text-white disabled:bg-purple-300">
                    {updatingWords ? 'Updating your Pawtrait…' : 'Update picture'}
                  </button>
                )}
                {updateError && <p role="alert" className="mt-2 text-sm text-red-700">{updateError}</p>}
              </section>
            )}

            {customImage?.frameChoice && <FrameSwitch key={`${customImage.id}:${customImage.frameChoice.state}`} imageId={customImage.id} choice={customImage.frameChoice} onChanged={refreshCustomImage} />}

            <StickyActionBar>
              <BasketBar />
              {wordsPending ? (
                <p className="rounded-2xl bg-purple-50 p-3 text-center text-sm text-purple-900">Press “Update picture” to see your new words before you buy.</p>
              ) : (
              <button onClick={buyCustom} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-purple-600 text-lg font-semibold text-white shadow-lg">
                <ShoppingBag className="h-5 w-5" /> Buy this portrait
              </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button onClick={tryAgain} className="flex h-11 items-center justify-center gap-1 rounded-xl border border-gray-300 text-sm font-medium text-gray-800"><RotateCcw className="h-4 w-4" /> Try another photo</button>
                <button onClick={share} className="flex h-11 items-center justify-center gap-1 rounded-xl border border-gray-300 text-sm font-medium text-gray-800"><Share2 className="h-4 w-4" /> Share</button>
              </div>
            </StickyActionBar>
          </>
        )}

        {/* FAILED */}
        {step === 'failed' && (
          <div className="pt-4 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={FAIL_IMAGE} alt="" className="mx-auto w-full max-w-sm rounded-2xl" />
            <p className="mt-5 text-lg text-gray-800" style={lifeSavers}>Pawcasso is a perfectionist and he isn’t happy with that one. He’d love a second go.</p>
            <p className="mt-2 text-sm text-gray-500">A clear, front-on photo in good light works best.</p>
            <StickyActionBar>
              <button onClick={tryAgain} className="h-14 w-full rounded-2xl bg-purple-600 text-lg font-semibold text-white">Try again</button>
            </StickyActionBar>
          </div>
        )}

        {/* LIMIT */}
        {step === 'limit' && (
          <div className="pt-8 text-center">
            <div className="text-5xl">🎨</div>
            <h2 className="mt-3 text-xl font-bold text-gray-900">Pawcasso needs a breather</h2>
            <p className="mt-2 text-gray-600">{limitMessage}</p>
            <div className="mt-6 space-y-2">
              <Link href="/signup/user" className="flex h-14 w-full items-center justify-center rounded-2xl bg-purple-600 text-lg font-semibold text-white">Create a free account</Link>
              <button onClick={buyThisPrint} className="h-12 w-full rounded-2xl border-2 border-purple-600 font-semibold text-purple-800">Buy this print instead</button>
            </div>
          </div>
        )}
      </div>
      {buyTarget && step !== 'choose' && !wordsPending && (
        <BuyOptionsSheet
          open={!!buySheet}
          onClose={() => setBuySheet(null)}
          target={buyTarget}
          stallOffer={buySheet === 'catalog' ? stallOffer : null}
          scannedSize={scannedSize}
        />
      )}
    </Shell>
  );
}

/** Basket shortcut pinned to the bottom on phones once something is in the basket */
function BasketDock() {
  const { totalItems } = useHybridCart();
  if (!totalItems) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur md:static md:mt-6 md:border-0 md:bg-transparent md:p-0">
      <div className="mx-auto max-w-xl"><BasketBar /></div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <CountryProvider>
      <div className="min-h-[100dvh] bg-gray-50">
        <UserAwareNavigation />
        <ReferralBanner />
        {children}
      </div>
    </CountryProvider>
  );
}
