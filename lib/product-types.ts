// Physical Products System Types

export interface Format {
  id: string;
  name: string;
  slug: string;
  description?: string;
  width?: number;
  height?: number;
  is_landscape: boolean;
  is_portrait: boolean;
  aspect_ratio_decimal: number;
  display_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}


export interface Media {
  id: string;
  name: string;
  slug: string;
  description?: string;
  category: string; // print, canvas, acrylic, metal, etc.
  
  // Material properties
  material_type?: string; // canvas, paper, acrylic, metal, wood
  finish_type?: string; // matte, gloss, satin, textured
  thickness_mm?: number;
  
  // Durability and care
  indoor_outdoor?: 'indoor' | 'outdoor' | 'both';
  uv_resistant: boolean;
  water_resistant: boolean;
  care_instructions?: string;
  
  // Availability and pricing
  is_active: boolean;
  is_featured: boolean;
  gelato_category?: string;
  base_cost_multiplier: number;
  
  // SEO and display
  meta_title?: string;
  meta_description?: string;
  preview_image_url?: string;
  display_order: number;
  
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  
  // Relations (medium + format combination)
  medium_id: string;
  format_id: string;
  medium?: Media;
  format?: Format;
  
  // Product identification
  sku: string; // e.g., "CANVAS-SQUARE-S"
  name: string; // e.g., "Canvas Print Square Small (20x20cm)"
  description?: string;
  
  // Size attributes (specific to this product)
  size_name?: string; // "Small", "Medium", "Large"
  size_code?: string; // "S", "M", "L"
  width_cm?: number;
  height_cm?: number;
  width_inches?: number;
  height_inches?: number;
  
  // Gelato integration
  gelato_sku?: string; // Gelato's exact SKU for this combination
  
  // Availability
  is_active: boolean;
  is_featured: boolean;
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock' | 'discontinued';
  
  // Pricing (will be loaded separately)
  pricing?: ProductPricing[];
  current_pricing?: ProductPricing; // For current country
  
  created_at: string;
  updated_at: string;
}

export interface ProductPricing {
  id: string;
  product_id: string;
  
  // Geographic pricing
  country_code: string;
  currency_code: string;
  currency_symbol: string;
  country?: Country;
  
  // Direct costs and pricing (in minor currency units: pence/cents)
  product_cost: number; // What Gelato charges me for the product
  shipping_cost: number; // What Gelato charges me for shipping
  sale_price: number; // What I charge customers
  
  // Optional discounts
  discount_price?: number; // Optional discounted customer price
  is_on_sale: boolean;
  sale_start_date?: string;
  sale_end_date?: string;
  
  // Auto-calculated margins
  profit_amount: number; // sale_price - (product_cost + shipping_cost)
  profit_margin_percent: number; // (profit / sale_price) * 100
  markup_percent: number; // (profit / cost) * 100
  
  created_at: string;
  updated_at: string;
}

export interface Country {
  code: string; // ISO 3166-1 alpha-2
  name: string;
  currency_code: string; // ISO 4217
  currency_symbol: string;
  is_supported: boolean;
  shipping_zone?: string;
  tax_rate_percent: number;
  display_order: number;
  created_at: string;
}

// Create/Update DTOs
export interface MediaCreate {
  name: string;
  slug: string;
  description?: string;
  category: string;
  material_type?: string;
  finish_type?: string;
  thickness_mm?: number;
  indoor_outdoor?: 'indoor' | 'outdoor' | 'both';
  uv_resistant?: boolean;
  water_resistant?: boolean;
  care_instructions?: string;
  is_active?: boolean;
  is_featured?: boolean;
  gelato_category?: string;
  base_cost_multiplier?: number;
  meta_title?: string;
  meta_description?: string;
  preview_image_url?: string;
  display_order?: number;
}

export interface MediaUpdate extends Partial<MediaCreate> {
  id: string;
}

export interface ProductCreate {
  medium_id: string;
  format_id: string;
  description?: string;
  size_name: string; // "Small", "Medium", "Large"
  size_code: string; // "S", "M", "L"
  width_cm: number;
  height_cm: number;
  width_inches?: number;
  height_inches?: number;
  gelato_sku?: string;
  is_active?: boolean;
  is_featured?: boolean;
  stock_status?: 'in_stock' | 'low_stock' | 'out_of_stock' | 'discontinued';
}


export interface ProductUpdate extends Partial<ProductCreate> {
  id: string;
}

export interface ProductPricingCreate {
  product_id: string;
  country_code: string;
  product_cost: number; // What Gelato charges me
  shipping_cost: number; // What Gelato charges for shipping
  sale_price: number; // What I charge customers
  discount_price?: number;
  is_on_sale?: boolean;
  sale_start_date?: string;
  sale_end_date?: string;
}

export interface ProductPricingUpdate extends Partial<ProductPricingCreate> {
  id: string;
}

// Utility types for product combinations
export interface ProductWithPricing extends Product {
  pricing: ProductPricing[];
  current_pricing: ProductPricing;
}

export interface ProductCatalogItem {
  id: string;
  name: string;
  sku: string;
  medium_name: string;
  format_name: string;
  size_code?: string;
  dimensions?: string; // e.g., "30x30cm"
  price_display: string; // e.g., "£29.99"
  sale_price_display?: string;
  is_on_sale: boolean;
  is_featured: boolean;
  stock_status: string;
  preview_image_url?: string;
}

// Utility functions
export function formatPrice(amountInMinorUnits: number, currencyCode: string, symbol: string): string {
  const amount = amountInMinorUnits / 100; // Convert pence to pounds, cents to dollars, etc.
  return `${symbol}${amount.toFixed(2)}`;
}

export function calculateProfitMargin(cost: number, price: number): number {
  if (price === 0) return 0;
  return ((price - cost) / price) * 100;
}

export function calculateMarkup(cost: number, price: number): number {
  if (cost === 0) return 0;
  return ((price - cost) / cost) * 100;
}

export function formatDimensions(width_cm?: number, height_cm?: number): string {
  if (!width_cm || !height_cm) return '';
  return `${width_cm}x${height_cm}cm`;
}

export function formatProductDimensions(product: Product): string {
  if (!product.width_cm || !product.height_cm) return '';
  return `${product.width_cm}x${product.height_cm}cm`;
}

export function formatProductDimensionsWithInches(product: Product): string {
  const cm = formatProductDimensions(product);
  if (product.width_inches && product.height_inches) {
    return `${cm} (${product.width_inches}"x${product.height_inches}")`;
  }
  return cm;
}

export function generateProductName(medium: Media, format: Format, sizeName: string, widthCm: number, heightCm: number): string {
  const dimensions = `${widthCm}x${heightCm}cm`;
  return `${medium.name} ${format.name} ${sizeName} (${dimensions})`;
}

export function generateProductSKU(medium: Media, format: Format, sizeCode: string): string {
  const mediumSlug = medium.slug.toUpperCase();
  const formatSlug = format.name.toUpperCase().replace(/\s+/g, '-');
  return `${mediumSlug}-${formatSlug}-${sizeCode}`;
}

export function generateProductSku(mediumSlug: string, formatName: string, sizeCode?: string): string {
  let sku = `${mediumSlug.toUpperCase()}-${formatName.toUpperCase().replace(/\s+/g, '-')}`;
  if (sizeCode) {
    sku += `-${sizeCode.toUpperCase()}`;
  }
  return sku;
}

// ============================================================
// Mug Product Types
// ============================================================

export interface MugColour {
  id: string;
  name: string;
  slug: string;
  hex: string;       // e.g. 'FDD26E' (no hash)
  text_hex: string;  // contrast text ON mug body
  overlay_hex: string; // text colour IN composite image
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

export interface MugCatalogEntry {
  id: string;
  type: 'zodiac' | 'breed';
  slug: string;
  name: string;
  sub_heading: string;
  description: string;
  description_short?: string;
  catalog_image_url: string;
  catalog_image_public_id: string;
  variation_prompt_template?: string | null;  // composition template (Claude analysis), made on first use: lib/mugs/painting.ts
  animal_type?: 'dog' | 'cat' | 'both';
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface MugGeneration {
  id: string;
  customer_id?: string;
  session_id?: string;
  mug_catalog_id?: string;
  mug_colour_id?: string;
  pet_name: string;
  pet_photo_url: string;
  pet_photo_public_id: string;
  personalised_image_url?: string;
  personalised_image_public_id?: string;
  composite_preview_url?: string;
  composite_print_url?: string;
  status: 'pending' | 'generating' | 'complete' | 'failed' | 'purchased';
  gemini_prompt?: string;
  error_message?: string;
  generation_time_ms?: number;
  created_at: string;
  updated_at: string;
  // Joined fields (admin view)
  mug_catalog?: MugCatalogEntry;
  mug_colour?: MugColour;
}

export interface MugCatalogCreate {
  type: 'zodiac' | 'breed';
  slug: string;
  name: string;
  sub_heading: string;
  description: string;
  description_short?: string;
  catalog_image_url: string;
  catalog_image_public_id: string;
  animal_type?: 'dog' | 'cat' | 'both';
  is_active?: boolean;
  sort_order?: number;
}

export interface MugCatalogUpdate extends Partial<MugCatalogCreate> {
  id: string;
}
// ===== QR STICKERS & STOCK LOCATIONS (docs/specs/qr-stickers.md) =====

export type StockLocationType = 'studio' | 'stall' | 'partner' | 'other';

export interface StockLocation {
  id: string;
  code: string; // ^[A-Z0-9]{2,8}$ — printed in sticker QR codes
  name: string;
  location_type: StockLocationType;
  partner_id?: string | null;
  at_market_discount_pct: number;
  address?: string | null;
  notes?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface QrScan {
  id: string;
  image_id: string | null;
  stock_ref: number;
  size_code: 'S' | 'M' | 'L' | 'XL' | null;
  location_id: string | null;
  location_code: string | null;
  visitor_id: string;
  is_repeat: boolean;
  is_bot: boolean;
  user_agent?: string | null;
  referer?: string | null;
  ip_hash?: string | null;
  order_id?: string | null;
  converted_at?: string | null;
  created_at: string;
}

export interface QrLocationDaily {
  location_id: string | null;
  location_code: string;
  day: string;
  scans: number;
  unique_visitors: number;
  orders: number;
  revenue_pence: number;
}

export interface StockLocationCreate {
  code: string;
  name: string;
  location_type: StockLocationType;
  address?: string | null;
  notes?: string | null;
  at_market_discount_pct?: number;
}

export interface StockLocationUpdate extends Partial<Omit<StockLocation, 'id' | 'code' | 'created_at' | 'updated_at'>> {
  id: string; // code is immutable — it is printed on stickers
}

export interface ImageQrInfo {
  imageId: string;
  stockRef: number;
  size: 'S' | 'M' | 'L' | 'XL' | null;
  locationCode: string | null;
  url: string;
}

export interface StickerImage {
  id: string;
  stock_ref: number;
  description: string | null;
  public_url: string | null;
  is_public: boolean;
}

export interface StickerSheetRequest {
  items: Array<{ imageId: string; size?: 'S' | 'M' | 'L' | 'XL'; quantity: number }>;
  locationCode?: string;
  startPosition?: number;
  showGuides?: boolean;
  includeThumbnails?: boolean;
  cta?: string;
  subCta?: string;
}

export interface QrReportLocationRow {
  location_code: string;
  scans: number;
  unique_visitors: number;
  orders: number;
  revenue_pence: number;
}

export interface QrReport {
  from: string;
  to: string;
  locations: QrReportLocationRow[];
  daily: QrLocationDaily[];
  topImages: Array<{ stock_ref: number; image_id: string | null; scans: number; orders: number; title: string | null; thumb: string | null; breed: string | null; animal: string | null }>;
  byBreed?: Array<{ breed: string; animal: string | null; designs: number; scans: number; orders: number; card_scans?: number; card_visitors?: number }>;
  /** Breed divider card scans in range (non-bot); absent when the table does not exist yet */
  cardScans?: { total: number; byBreed: Array<{ breed_id: string | null; breed: string; animal: string | null; scans: number; visitors: number; last_at: string | null }>; byDay: Array<{ day: string; scans: number }>; truncated: boolean } | null;
  /** True when divider_scans is missing (migration not run) */
  cardScansMissing?: boolean;
  totalScans?: number;
  scansTruncated?: boolean;
}

export type AppSettingsMap = Record<string, { value: any; description: string | null; updated_at: string | null }>;

// ===== ORDER FULFILMENT (self-print default, optional Gelato) =====

export type FulfilmentProvider = 'self_print' | 'gelato';
export type FulfilmentMode = FulfilmentProvider | 'split';
export type SelfPrintStatus = 'to_print' | 'printed' | 'packed' | 'posted';
export type FulfilmentStage = 'on_hold' | 'needs_routing' | SelfPrintStatus | 'gelato';
export type PostageServiceId = 'rm_tracked_48' | 'rm_tracked_24' | 'rm_2nd' | 'rm_1st' | 'rm_special' | 'other';

export interface FulfilmentOrderItem {
  id: string;
  image_id: string;
  image_title: string;
  image_url: string | null;
  print_image_url: string | null;
  /** Same crop as print_image_url plus 1.5 mm bleed, for self-printing onto pre-cut blanks */
  self_print_file_url?: string | null;
  print_file_meta?: PrintFileMeta | null;
  /** Split mode: who makes this line. null/absent = follows the order (orders made before the split) */
  fulfillment_provider?: FulfilmentProvider | null;
  quantity: number;
  unit_price: number | null;
  product_data: any;
}

export interface PrintFileMeta {
  version: number;
  uncropped?: boolean;
  reason?: string;
  source_px?: [number, number];
  print_mm?: [number, number];
  orientation?: 'portrait' | 'landscape' | 'square';
  output_px?: [number, number];
  bleed_mm?: number;
  crop?: { x: number; y: number; width: number; height: number; kept: number; trims: 'none' | 'top_bottom' | 'left_right' };
  effective_dpi?: number;
  /** Cloudinary AI upscale (4×) applied because the source was too small */
  ai_upscaled?: boolean;
  /** Resolution of the finished file after any upscale (capped at 300) */
  final_dpi?: number;
  source?: 'print_master' | 'preview' | 'catalogue';
  /** 4K re-render for large prints: being made, ready, or failed */
  print_master?: 'pending' | 'ready' | 'failed';
  quality?: 'good' | 'ok' | 'low';
  mismatch?: string | null;
}

export interface FulfilmentOrder {
  id: string;
  order_number: string;
  status: string;
  created_at: string;
  customer_email: string;
  shipping_first_name: string;
  shipping_last_name: string;
  shipping_address: string;
  shipping_address_line_1?: string | null;
  shipping_address_line_2?: string | null;
  shipping_city: string;
  shipping_postcode: string;
  shipping_country: string;
  shipping_amount: number;
  total_amount: number;
  metadata?: Record<string, any> | null;
  fulfillment_type?: string | null;
  fulfillment_provider?: FulfilmentProvider | null;
  self_print_status?: SelfPrintStatus | null;
  printed_at?: string | null;
  packed_at?: string | null;
  shipped_at?: string | null;
  carrier?: string | null;
  tracking_code?: string | null;
  tracking_url?: string | null;
  shipped_email_sent_at?: string | null;
  fulfillment_notes?: string | null;
  gelato_order_id?: string | null;
  gelato_status?: string | null;
  gelato_tracking_code?: string | null;
  gelato_tracking_url?: string | null;
  gelato_shipped_at?: string | null;
  error_message?: string | null;
  /** Royal Mail (2026-11-09 migration): Click & Drop order and tracking */
  rm_order_identifier?: number | null;
  tracking_status?: string | null;
  tracking_status_text?: string | null;
  tracking_checked_at?: string | null;
  tracking_error?: string | null;
  delivered_at?: string | null;
  order_items: FulfilmentOrderItem[];
  fulfilment_stage: FulfilmentStage | null;
}

export interface FulfilmentQueue {
  orders: FulfilmentOrder[];
  counts: Partial<Record<FulfilmentStage, number>>;
  defaultProvider: FulfilmentMode;
  selfPrintMaterials: string[];
  splitReady: boolean;
  returnAddress: string;
}

export type FulfilmentActionRequest =
  | { action: 'mark_printed' | 'mark_packed' | 'undo' | 'use_self_print' | 'send_to_gelato' | 'release' | 'resend_posted_email' | 'rebuild_print_files' }
  | { action: 'mark_posted'; service: PostageServiceId; carrier?: string; trackingCode?: string; trackingUrl?: string; notify?: boolean }
  | { action: 'save_notes'; notes: string };


// ===== PRODUCT CATALOGUE (self-print, shape families, UK price) =====

export type ShapeFamilyId = 'rect_2x3' | 'square' | 'wide' | 'any' | 'phone';

export interface CatalogueProductInput {
  product_type: 'physical_print' | 'digital_download';
  medium_id: string;
  shape_family: ShapeFamilyId;
  size_name: string;
  size_code: string;
  width_cm?: number | null;
  height_cm?: number | null;
  description?: string | null;
  price_pence: number;
  unit_cost_pence?: number;
  postage_cost_pence?: number;
  gelato_sku?: string | null;
  gelato_sku_landscape?: string | null;
  is_active?: boolean;
  is_featured?: boolean;
  display_order?: number;
}

export interface CatalogueProduct {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  medium_id: string;
  medium: { id: string; name: string; slug: string; description: string | null; category: string | null } | null;
  format_id: string | null;
  format_ids: string[];
  shape_family: ShapeFamilyId | null;
  size_name: string | null;
  size_code: string | null;
  width_cm: number | null;
  height_cm: number | null;
  product_type: 'physical_print' | 'digital_download' | 'hybrid';
  fulfillment_method: string | null;
  gelato_sku: string | null;
  gelato_sku_landscape: string | null;
  is_active: boolean;
  is_featured: boolean;
  display_order: number | null;
  price_pence: number | null;
  unit_cost_pence: number;
  postage_cost_pence: number;
  card_fee_pence: number;
  margin_pence: number | null;
  margin_percent: number | null;
  price_history_count: number;
}
