/** Compound designs: types shared by the engine, renderer, admin, customer flow and print files. Client-safe. */
export type Shape = '2:3' | '3:4' | '3:2' | '4:3';
export type MasterShape = '2:3' | '3:2';
export type DerivedShape = '3:4' | '4:3';
export const PORTRAIT_SHAPES: Shape[] = ['2:3', '3:4'];
export const LANDSCAPE_SHAPES: Shape[] = ['3:2', '4:3'];
export const SHAPES: Shape[] = ['2:3', '3:4', '3:2', '4:3'];
/** width ÷ height */
export const SHAPE_ASPECT: Record<Shape, number> = { '2:3': 2 / 3, '3:4': 3 / 4, '3:2': 3 / 2, '4:3': 4 / 3 };
/** Height of the smallest print sold in each shape (2:3 Medium 20×30; 3:4 Small 15×20): minimum text sizes are checked there.
 *  Landscape Medium 30×20 and Small 20×15 are the portrait products turned. */
export const SMALLEST_PRINT_HEIGHT_CM: Record<Shape, number> = { '2:3': 30, '3:4': 20, '3:2': 20, '4:3': 15 };
/** True for 3:2 and 4:3 */
export function isLandscapeShape(s: Shape): boolean { return s === '3:2' || s === '4:3'; }
/** The master shape of a template: 3:2 when its shapes include a landscape shape, else 2:3 */
export function masterShapeOf(shapes: readonly Shape[]): MasterShape {
  return shapes.includes('3:2') || shapes.includes('4:3') ? '3:2' : '2:3';
}
/** The derived (patch) shape of a template: 4:3 for a landscape template, else 3:4 */
export function derivedShapeOf(shapes: readonly Shape[]): DerivedShape {
  return masterShapeOf(shapes) === '3:2' ? '4:3' : '3:4';
}
/** The master shape of the orientation a shape belongs to */
export function masterShapeFor(s: Shape): MasterShape { return isLandscapeShape(s) ? '3:2' : '2:3'; }
/** True for 3:4 and 4:3 */
export function isDerivedShape(s: Shape): boolean { return s === '3:4' || s === '4:3'; }
/** The master shape of a render spec, read from the layouts it holds */
export function specMasterShape(spec: { layouts: Partial<Record<Shape, unknown>> }): MasterShape {
  return spec.layouts['3:2'] || spec.layouts['4:3'] ? '3:2' : '2:3';
}
/** The suffix of a rendered shape's public id: 2:3 gives 2x3, 4:3 gives 4x3 */
export function shapeIdSuffix(s: Shape): string { return s.replace(':', 'x'); }
/** The orientation of a render spec */
export function specOrientation(spec: { layouts: Partial<Record<Shape, unknown>> }): 'portrait' | 'landscape' {
  return specMasterShape(spec) === '3:2' ? 'landscape' : 'portrait';
}
export const MAX_SLOTS = 4;
/** Tag put on every compound design in image_catalog.tags (code that must skip them reads tags, not the new column) */
export const COMPOUND_TAG = 'compound-design';

export type FontKey = 'cabin-sketch-bold' | 'rye' | 'special-elite';
export const FONT_KEYS: FontKey[] = ['cabin-sketch-bold', 'rye', 'special-elite'];
/** '#RRGGBB' or a key of TemplateDefinition.colours */
export type ColourRef = string;

/** Fractions (0..1) of a frame */
export interface Box { x: number; y: number; w: number; h: number }
/** canvas = the trim box; content = the background's contentBox (the paper); slot:<id> = that slot's picture as drawn by a top-level picture layer */
export type FrameRef = 'canvas' | 'content' | `slot:${string}`;

export interface TextureDef { type: 'chalk' | 'worn_ink'; seed?: number }

export type SpotDetect =
  | { method: 'hue'; hue: number; width: number; feather: number; minSat: number; satFeather: number; minVal: number; valFeather: number }
  | { method: 'key'; colour: string; tolerance: number; feather: number };

export type PictureEffect =
  | { type: 'duotone'; autocontrast?: number; black: ColourRef; mid?: ColourRef; white: ColourRef }
  | { type: 'spot_colour'; detect: SpotDetect; zone?: { fromY: number; feather: number }; black: ColourRef; mid?: ColourRef; white: ColourRef }
  | { type: 'vignette'; start: number; strength: number; floor: number };

/** width: fraction of the canvas width (drawn at least 3 px); gap between picture and border = offset × border width */
export interface BorderDef { colour: ColourRef; width: number; offset: number; texture?: TextureDef }

export interface PictureLayer {
  id: string; type: 'picture'; slot: string;
  /** true: covers the whole canvas including bleed (frame and box ignored) */
  bleed?: boolean;
  frame?: FrameRef; box?: Box;
  fit: 'cover'; focus?: { x: number; y: number };
  effects?: PictureEffect[]; blend?: 'normal' | 'multiply'; border?: BorderDef;
}
export interface TextItem {
  id: string; type: 'text'; content: string; font: FontKey; colour: ColourRef;
  case?: 'upper' | 'none'; align?: 'center' | 'left' | 'right';
  /** fraction of the stack box width */
  width: number;
  /** max: fraction of the frame height; minPt: smallest allowed letter size on the smallest print of the shape */
  size: { max: number; minPt: number };
  /** default { max: 1, wrap: false } */
  lines?: { max: number; wrap: boolean; clip?: boolean };
  /** extra space between lines as a fraction of the letter size (default 0.15) */
  lineGap?: number;
  texture?: TextureDef;
  /** fraction of the frame height */
  gapAfter?: number;
  /** Moves only this item after its stack is laid out; nothing else moves. Fractions of the stack's frame width (x)
   *  and height (y), each -1..1. Absent = { x: 0, y: 0 }. Written whole by the editor. */
  nudge?: { x: number; y: number };
}
export interface RuleItem {
  id: string; type: 'rule'; colour: ColourRef; width: number; thickness: number; texture?: TextureDef; gapAfter?: number;
  /** Moves only this item after its stack is laid out; nothing else moves. Fractions of the stack's frame width (x)
   *  and height (y), each -1..1. Absent = { x: 0, y: 0 }. Written whole by the editor. */
  nudge?: { x: number; y: number };
}
export interface SpacerItem { id: string; type: 'spacer'; height: number }
export interface PictureCell {
  id: string; type: 'picture'; slot: string;
  /** fraction of the stack box width; aspect = width ÷ height of the picture box */
  width: number; aspect: number;
  focus?: { x: number; y: number };
  /** fraction of the frame height; below this the layout fails */
  minHeight?: number;
  effects?: PictureEffect[]; blend?: 'normal' | 'multiply'; border?: BorderDef;
  /** Moves only this item after its stack is laid out; nothing else moves. Fractions of the stack's frame width (x)
   *  and height (y), each -1..1. Absent = { x: 0, y: 0 }. Written whole by the editor. */
  nudge?: { x: number; y: number };
}
export interface RowItem { id: string; type: 'row'; gap: number; cells: Array<PictureCell | TextItem>; gapAfter?: number }
export type StackItem = TextItem | RuleItem | SpacerItem | RowItem;
export interface StackLayer { id: string; type: 'stack'; frame: FrameRef; box: Box; valign: 'top' | 'center'; items: StackItem[] }
export type LayerDef = PictureLayer | StackLayer;

export type BackgroundDef =
  | { kind: 'colour'; colour: ColourRef }
  | { kind: 'image'; publicId: string; width: number; height: number; fit: 'stretch' | 'cover'; contentBox?: Box; adjust?: { brightness?: number; contrast?: number } };

export interface Safe { top: number; right: number; bottom: number; left: number }
export interface Layout { background: BackgroundDef | null; safe: Safe; layers: LayerDef[] }

/** Only differences. items: keyed by a layer, item or cell id; each value is shallow-merged into that object
 *  (box, size, focus, lines and zone are merged key by key). background and safe are merged key by key. */
export interface LayoutPatch { background?: Record<string, unknown> | null; safe?: Partial<Safe>; items?: Record<string, Record<string, unknown>> }

export type VariableDef =
  | { key: string; kind: 'name'; label: string; maxLength: number; slot: string;
      /** which pet of the slot, 1 = leftmost; absent = 1 */
      pet?: number }
  | { key: string; kind: 'choice'; label: string; list: string; default?: string }
  | { key: string; kind: 'date'; label: string; format: 'long-upper' };

export interface SlotDef {
  id: string; label: string;
  /** Labels of the pets this slot's picture holds, left to right (2 to 4), e.g. ['Left pet', 'Right pet']. Absent: one pet, labelled by `label`. */
  pets?: string[];
}

export interface TemplateDefinition {
  schema: 1;
  /** portrait: 2:3 (and optionally 3:4); landscape: 3:2 (and optionally 4:3); never mixed */
  shapes: Shape[];
  slots: SlotDef[];
  variables: VariableDef[];
  /** named colours, '#RRGGBB' */
  colours: Record<string, string>;
  layouts: { '2:3'?: Layout; '3:4'?: LayoutPatch; '3:2'?: Layout; '4:3'?: LayoutPatch };
}

export interface SlotPicture { slot: string; publicId: string; width: number; height: number }

/** Everything needed to draw one picture; stored on customer_custom_images.generation_metadata.compound.spec and order_items.render_spec */
export interface RenderSpec {
  schema: 1;
  templateId: string; templateKey: string; templateVersionId: string;
  designId: string;
  /** validated values, including system values such as the date */
  values: Record<string, string>;
  colours: Record<string, string>;
  /** in template slot order */
  slots: SlotPicture[];
  /** fully resolved (template shape patch and design overrides applied) for every enabled shape */
  layouts: Partial<Record<Shape, Layout>>;
}

/** image_catalog.compound */
export interface DesignCompound {
  schema: 1;
  templateId: string;
  /** image_catalog ids of the (hidden) designs whose clean pictures fill the slots, in slot order */
  slotSources: string[];
  overrides?: { all?: LayoutPatch } & Partial<Record<Shape, LayoutPatch>>;
  /** values shown on the catalogue picture */
  example: Record<string, string>;
  baked?: { versionId: string; spec: RenderSpec; renders: Partial<Record<Shape, string>>; at: string } | null;
}

/** customer_custom_images.generation_metadata.compound (metadata.compound holds { values } from the request) */
export interface CompoundStored {
  spec: RenderSpec;
  renders: Partial<Record<Shape, string>>;
  slotPaintings: SlotPicture[];
  slotMasters?: Record<string, SlotPicture>;
  changes?: number;
}

export interface ChoiceList { key: string; label: string; options: string[]; maxLength: number }

export type ProblemCode = 'too_small' | 'no_room' | 'outside_safe_area' | 'unknown_variable' | 'missing_value' | 'missing_slot' | 'bad_definition';
export interface Problem { code: ProblemCode; itemId?: string; message: string }
