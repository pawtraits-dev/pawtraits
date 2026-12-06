/** Compound designs: checking a template definition and a design's overrides. Pure and client-safe. */
import { applyPatch, masterLayout, patchIds, resolveLayouts } from './patch';
import { FONT_KEYS, MAX_SLOTS, SHAPES, derivedShapeOf, masterShapeOf, type DesignCompound, type Layout, type Shape, type TemplateDefinition } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const HEX = /^#[0-9a-f]{6}$/i;
const SLOT_ID = /^[a-z][a-z0-9_]{0,19}$/;
const COLOUR_KEY = /^[a-z][a-z0-9_]{0,19}$/;
const VAR_KEY = /^[a-z][a-z0-9_]{0,30}$/;
const ITEM_ID = /^[a-z][a-z0-9_]{0,39}$/;
const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;
export const NO_BACKGROUND_WARNING = 'No background picture yet';

interface Ctx {
  slotIds: string[]; colourKeys: string[]; varKeys: string[]; hasName1: boolean;
  errors: string[]; warnings: string[];
}

function layoutIds(layout: Layout): string[] {
  const ids: string[] = [];
  const visit = (o: unknown) => {
    if (!isObj(o)) return;
    if (typeof o.id === 'string') ids.push(o.id);
    if (Array.isArray(o.items)) o.items.forEach(visit);
    if (Array.isArray(o.cells)) o.cells.forEach(visit);
  };
  if (Array.isArray(layout?.layers)) layout.layers.forEach(visit);
  return ids;
}

function validateLayout(layout: unknown, path: string, ctx: Ctx) {
  const err = (p: string, msg: string) => ctx.errors.push(`${p} ${msg}`);
  const num = (v: unknown, p: string, lo: number, hi: number, opts: { loExcl?: boolean; hiExcl?: boolean } = {}) => {
    const ok = typeof v === 'number' && Number.isFinite(v) && (opts.loExcl ? v > lo : v >= lo) && (opts.hiExcl ? v < hi : v <= hi);
    if (!ok) err(p, `must be between ${lo} and ${hi}${opts.loExcl ? ' (above ' + lo + ')' : ''}`);
    return ok;
  };
  const colour = (v: unknown, p: string) => {
    if (typeof v !== 'string' || !(HEX.test(v) || ctx.colourKeys.includes(v))) err(p, 'must be a #RRGGBB colour or one of the template colours');
  };
  const box = (v: unknown, p: string) => {
    if (!isObj(v)) { err(p, 'must be a box'); return; }
    for (const k of ['x', 'y', 'w', 'h']) num(v[k], `${p}.${k}`, 0, 1);
  };
  const focus = (v: unknown, p: string) => {
    if (v === undefined) return;
    if (!isObj(v)) { err(p, 'must be { x, y }'); return; }
    num(v.x, `${p}.x`, 0, 1); num(v.y, `${p}.y`, 0, 1);
  };
  const nudge = (v: unknown, p: string) => {
    if (v === undefined) return;
    if (!isObj(v)) { err(p, 'must be { x, y }'); return; }
    num(v.x, `${p}.x`, -1, 1); num(v.y, `${p}.y`, -1, 1);
  };
  const texture = (v: unknown, p: string) => {
    if (v === undefined) return;
    if (!isObj(v) || (v.type !== 'chalk' && v.type !== 'worn_ink')) { err(`${p}.type`, 'must be chalk or worn_ink'); return; }
    if (v.seed !== undefined && typeof v.seed !== 'number') err(`${p}.seed`, 'must be a number');
  };
  const border = (v: unknown, p: string) => {
    if (v === undefined) return;
    if (!isObj(v)) { err(p, 'must be a border'); return; }
    colour(v.colour, `${p}.colour`);
    num(v.width, `${p}.width`, 0, 0.02, { loExcl: true });
    num(v.offset, `${p}.offset`, 0, 10);
    texture(v.texture, `${p}.texture`);
  };
  const effects = (v: unknown, p: string) => {
    if (v === undefined) return;
    if (!Array.isArray(v)) { err(p, 'must be a list'); return; }
    let sawDuotone = false;
    v.forEach((e, i) => {
      const ep = `${p}[${i}]`;
      if (!isObj(e)) { err(ep, 'must be an effect'); return; }
      if (e.type === 'duotone') {
        sawDuotone = true;
        if (e.autocontrast !== undefined) num(e.autocontrast, `${ep}.autocontrast`, 0, 20);
        colour(e.black, `${ep}.black`); colour(e.white, `${ep}.white`);
        if (e.mid !== undefined) colour(e.mid, `${ep}.mid`);
      } else if (e.type === 'spot_colour') {
        if (!sawDuotone) err(ep, 'spot_colour must come after a duotone effect');
        const d = e.detect;
        if (!isObj(d)) err(`${ep}.detect`, 'must be a detect rule');
        else if (d.method === 'hue') {
          num(d.hue, `${ep}.detect.hue`, 0, 255); num(d.width, `${ep}.detect.width`, 0, 64);
          num(d.feather, `${ep}.detect.feather`, 0, 255, { loExcl: true });
          for (const k of ['minSat', 'minVal']) num(d[k], `${ep}.detect.${k}`, 0, 1);
          for (const k of ['satFeather', 'valFeather']) num(d[k], `${ep}.detect.${k}`, 0, 1, { loExcl: true });
        } else if (d.method === 'key') {
          if (typeof d.colour !== 'string' || !HEX.test(d.colour)) err(`${ep}.detect.colour`, 'must be #RRGGBB');
          num(d.tolerance, `${ep}.detect.tolerance`, 0, 1);
          num(d.feather, `${ep}.detect.feather`, 0, 1000, { loExcl: true });
        } else err(`${ep}.detect.method`, 'must be hue or key');
        if (e.zone !== undefined) {
          if (!isObj(e.zone)) err(`${ep}.zone`, 'must be { fromY, feather }');
          else { num(e.zone.fromY, `${ep}.zone.fromY`, 0, 1); num(e.zone.feather, `${ep}.zone.feather`, 0, 1); }
        }
        colour(e.black, `${ep}.black`); colour(e.white, `${ep}.white`);
        if (e.mid !== undefined) colour(e.mid, `${ep}.mid`);
      } else if (e.type === 'vignette') {
        num(e.start, `${ep}.start`, 0, 2); num(e.strength, `${ep}.strength`, 0, 10); num(e.floor, `${ep}.floor`, 0, 1);
      } else err(`${ep}.type`, 'is not a known effect');
    });
  };
  const blend = (v: unknown, p: string) => { if (v !== undefined && v !== 'normal' && v !== 'multiply') err(p, 'must be normal or multiply'); };

  if (!isObj(layout)) { err(path, 'must be a layout'); return; }
  const seenIds = new Set<string>();
  const id = (v: unknown, p: string) => {
    if (typeof v !== 'string' || !ITEM_ID.test(v)) { err(`${p}.id`, 'must be lower-case letters, digits and underscores, starting with a letter'); return; }
    if (seenIds.has(v)) err(`${p}.id`, `"${v}" is used twice`);
    seenIds.add(v);
  };

  // background
  const bg = layout.background;
  if (bg !== null && bg !== undefined) {
    if (!isObj(bg)) err(`${path}.background`, 'must be null or a background');
    else if (bg.kind === 'colour') colour(bg.colour, `${path}.background.colour`);
    else if (bg.kind === 'image') {
      if (typeof bg.publicId !== 'string') err(`${path}.background.publicId`, 'must be text');
      else if (bg.publicId === '' && !ctx.warnings.includes(NO_BACKGROUND_WARNING)) ctx.warnings.push(NO_BACKGROUND_WARNING);
      for (const k of ['width', 'height']) if (!(Number.isInteger(bg[k]) && (bg[k] as number) > 0)) err(`${path}.background.${k}`, 'must be a positive whole number');
      if (bg.fit !== 'stretch' && bg.fit !== 'cover') err(`${path}.background.fit`, 'must be stretch or cover');
      if (bg.contentBox !== undefined) box(bg.contentBox, `${path}.background.contentBox`);
      if (bg.adjust !== undefined) {
        if (!isObj(bg.adjust)) err(`${path}.background.adjust`, 'must be { brightness, contrast }');
        else for (const k of ['brightness', 'contrast']) if (bg.adjust[k] !== undefined) num(bg.adjust[k], `${path}.background.adjust.${k}`, 0.5, 2);
      }
    } else err(`${path}.background.kind`, 'must be colour or image');
  }
  // safe
  const safe = layout.safe;
  if (!isObj(safe)) err(`${path}.safe`, 'must be { top, right, bottom, left }');
  else for (const k of ['top', 'right', 'bottom', 'left']) num(safe[k], `${path}.safe.${k}`, 0, 1);

  if (!Array.isArray(layout.layers)) { err(`${path}.layers`, 'must be a list'); return; }
  const drawn: string[] = [];          // slots drawn by an earlier top-level picture layer
  const allDrawn = new Set<string>();  // slots drawn by any picture layer or cell

  const frameRef = (v: unknown, p: string) => {
    if (v === 'canvas' || v === 'content') return;
    if (typeof v === 'string' && v.startsWith('slot:')) {
      const sid = v.slice(5);
      if (!ctx.slotIds.includes(sid)) err(p, `names the slot "${sid}", which the template does not have`);
      else if (!drawn.includes(sid)) err(p, `needs a picture layer for slot "${sid}" before it`);
      return;
    }
    err(p, 'must be canvas, content or slot:<id>');
  };
  const slotCheck = (v: unknown, p: string) => {
    if (typeof v !== 'string' || !ctx.slotIds.includes(v)) { err(`${p}.slot`, 'must be one of the template slots'); return; }
    allDrawn.add(v);
  };
  const textItem = (t: Record<string, unknown>, p: string, inRow: boolean) => {
    void inRow;
    if (typeof t.content !== 'string') err(`${p}.content`, 'must be text');
    else {
      for (const m of Array.from(t.content.matchAll(PLACEHOLDER))) {
        const k = m[1];
        if (!(ctx.varKeys.includes(k) || (k === 'name' && ctx.hasName1))) err(`${p}.content`, `uses {${k}}, which is not a variable`);
      }
    }
    if (typeof t.font !== 'string' || !(FONT_KEYS as string[]).includes(t.font)) err(`${p}.font`, 'is not a known font');
    colour(t.colour, `${p}.colour`);
    if (t.case !== undefined && t.case !== 'upper' && t.case !== 'none') err(`${p}.case`, 'must be upper or none');
    if (t.align !== undefined && t.align !== 'center' && t.align !== 'left' && t.align !== 'right') err(`${p}.align`, 'must be center, left or right');
    num(t.width, `${p}.width`, 0, 1);
    if (!isObj(t.size)) err(`${p}.size`, 'must be { max, minPt }');
    else { num(t.size.max, `${p}.size.max`, 0, 0.5, { loExcl: true }); num(t.size.minPt, `${p}.size.minPt`, 4, 72); }
    if (t.lines !== undefined) {
      if (!isObj(t.lines)) err(`${p}.lines`, 'must be { max, wrap }');
      else { num(t.lines.max, `${p}.lines.max`, 1, 40); if (typeof t.lines.wrap !== 'boolean') err(`${p}.lines.wrap`, 'must be true or false'); }
    }
    if (t.lineGap !== undefined) num(t.lineGap, `${p}.lineGap`, 0, 2);
    texture(t.texture, `${p}.texture`);
    if (t.gapAfter !== undefined) num(t.gapAfter, `${p}.gapAfter`, 0, 1);
    nudge(t.nudge, `${p}.nudge`);
  };

  layout.layers.forEach((layer, li) => {
    const lp = `${path}.layers[${li}]`;
    if (!isObj(layer)) { err(lp, 'must be a layer'); return; }
    id(layer.id, lp);
    if (layer.type === 'picture') {
      slotCheck(layer.slot, lp);
      if (layer.fit !== 'cover') err(`${lp}.fit`, 'must be cover');
      if (layer.bleed !== true) {
        if (layer.frame === undefined) err(`${lp}.frame`, 'is needed when the picture does not bleed');
        else frameRef(layer.frame, `${lp}.frame`);
        if (layer.box === undefined) err(`${lp}.box`, 'is needed when the picture does not bleed'); else box(layer.box, `${lp}.box`);
      }
      focus(layer.focus, `${lp}.focus`); effects(layer.effects, `${lp}.effects`); blend(layer.blend, `${lp}.blend`); border(layer.border, `${lp}.border`);
      if (typeof layer.slot === 'string') drawn.push(layer.slot);
    } else if (layer.type === 'stack') {
      frameRef(layer.frame, `${lp}.frame`);
      box(layer.box, `${lp}.box`);
      if (layer.valign !== 'top' && layer.valign !== 'center') err(`${lp}.valign`, 'must be top or center');
      if (!Array.isArray(layer.items)) { err(`${lp}.items`, 'must be a list'); return; }
      let pictureRows = 0;
      layer.items.forEach((item, ii) => {
        const ip = `${lp}.items[${ii}]`;
        if (!isObj(item)) { err(ip, 'must be an item'); return; }
        id(item.id, ip);
        if (item.type === 'text') textItem(item, ip, false);
        else if (item.type === 'rule') {
          colour(item.colour, `${ip}.colour`); num(item.width, `${ip}.width`, 0, 1);
          num(item.thickness, `${ip}.thickness`, 0, 0.05, { loExcl: true });
          texture(item.texture, `${ip}.texture`);
          if (item.gapAfter !== undefined) num(item.gapAfter, `${ip}.gapAfter`, 0, 1);
          nudge(item.nudge, `${ip}.nudge`);
        } else if (item.type === 'spacer') num(item.height, `${ip}.height`, 0, 0.5);
        else if (item.type === 'row') {
          num(item.gap, `${ip}.gap`, 0, 1);
          if (item.gapAfter !== undefined) num(item.gapAfter, `${ip}.gapAfter`, 0, 1);
          if (!Array.isArray(item.cells) || item.cells.length === 0) { err(`${ip}.cells`, 'needs at least one cell'); return; }
          let hasPicture = false;
          item.cells.forEach((cell, ci) => {
            const cp = `${ip}.cells[${ci}]`;
            if (!isObj(cell)) { err(cp, 'must be a cell'); return; }
            id(cell.id, cp);
            if (cell.type === 'picture') {
              hasPicture = true;
              slotCheck(cell.slot, cp);
              num(cell.width, `${cp}.width`, 0, 1); num(cell.aspect, `${cp}.aspect`, 0.2, 5);
              if (cell.minHeight !== undefined) num(cell.minHeight, `${cp}.minHeight`, 0, 1);
              focus(cell.focus, `${cp}.focus`); effects(cell.effects, `${cp}.effects`); blend(cell.blend, `${cp}.blend`); border(cell.border, `${cp}.border`);
              nudge(cell.nudge, `${cp}.nudge`);
            } else if (cell.type === 'text') textItem(cell, cp, true);
            else err(`${cp}.type`, 'must be picture or text');
          });
          if (hasPicture) pictureRows++;
        } else err(`${ip}.type`, 'is not a known item type');
      });
      if (pictureRows > 1) err(`${lp}.items`, 'may hold only one row with pictures');
    } else err(`${lp}.type`, 'must be picture or stack');
  });

  for (const s of ctx.slotIds) if (!allDrawn.has(s)) err(path, `never draws the slot "${s}"`);
}

export type ValidateDefinitionResult = { ok: true; definition: TemplateDefinition; warnings: string[] } | { ok: false; errors: string[] };

export function validateDefinition(raw: unknown, choiceListKeys: string[]): ValidateDefinitionResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const err = (m: string) => errors.push(m);
  if (!isObj(raw)) return { ok: false, errors: ['The definition must be an object.'] };
  if (raw.schema !== 1) err('schema must be 1');

  // shapes
  const shapes = raw.shapes;
  let landscape = false;
  if (!Array.isArray(shapes) || shapes.length === 0) err('shapes must list at least one shape');
  else {
    const known = shapes.every(s => (SHAPES as unknown[]).includes(s));
    const hasLandscape = shapes.some(s => s === '3:2' || s === '4:3');
    const hasPortrait = shapes.some(s => s === '2:3' || s === '3:4');
    if (!known || (hasLandscape && hasPortrait)) err('shapes may only hold 2:3 and 3:4, or 3:2 and 4:3');
    else {
      landscape = hasLandscape;
      if (!shapes.includes(landscape ? '3:2' : '2:3')) err('shapes must include 2:3 (portrait) or 3:2 (landscape)');
    }
    if (new Set(shapes).size !== shapes.length) err('shapes lists a shape twice');
  }
  // slots
  const slotIds: string[] = [];
  const petsOfSlot: Record<string, number> = {};   // pets per slot id (1 for a slot without a valid pets list)
  let totalPetCount = 0;
  if (!Array.isArray(raw.slots) || raw.slots.length < 1 || raw.slots.length > MAX_SLOTS) err(`slots must hold 1 to ${MAX_SLOTS} slots`);
  else raw.slots.forEach((s, i) => {
    if (!isObj(s)) { err(`slots[${i}] must be a slot`); return; }
    if (typeof s.id !== 'string' || !SLOT_ID.test(s.id)) err(`slots[${i}].id must be lower-case letters, digits and underscores`);
    else if (slotIds.includes(s.id)) err(`slots[${i}].id "${s.id}" is used twice`);
    else slotIds.push(s.id);
    if (typeof s.label !== 'string' || !s.label.trim()) err(`slots[${i}].label must not be empty`);
    let count = 1;
    if (s.pets !== undefined) {
      if (!Array.isArray(s.pets) || s.pets.length < 2 || s.pets.length > MAX_SLOTS
        || !s.pets.every(l => typeof l === 'string' && l.trim() !== '' && l.length <= 40)) err(`slots[${i}].pets must list 2 to 4 pet labels`);
      else count = s.pets.length;
    }
    totalPetCount += count;
    if (typeof s.id === 'string') petsOfSlot[s.id] = petsOfSlot[s.id] ?? count;
  });
  if (totalPetCount > MAX_SLOTS) err(`the slots hold more than ${MAX_SLOTS} pets`);
  // colours
  const colourKeys: string[] = [];
  if (!isObj(raw.colours)) err('colours must be an object');
  else for (const k of Object.keys(raw.colours)) {
    if (!COLOUR_KEY.test(k)) err(`colours.${k} is not a valid colour name`);
    else colourKeys.push(k);
    if (typeof raw.colours[k] !== 'string' || !HEX.test(raw.colours[k] as string)) err(`colours.${k} must be #RRGGBB`);
  }
  // variables
  const varKeys: string[] = [];
  const nameCount: Record<string, number> = {};
  const petNameCount: Record<string, number> = {};   // `${slot}#${pet}`
  if (!Array.isArray(raw.variables)) err('variables must be a list');
  else raw.variables.forEach((v, i) => {
    const p = `variables[${i}]`;
    if (!isObj(v)) { err(`${p} must be a variable`); return; }
    if (typeof v.key !== 'string' || !VAR_KEY.test(v.key)) err(`${p}.key must be lower-case letters, digits and underscores`);
    else if (varKeys.includes(v.key)) err(`${p}.key "${v.key}" is used twice`);
    else varKeys.push(v.key);
    if (typeof v.label !== 'string' || !v.label.trim()) err(`${p}.label must not be empty`);
    if (v.kind === 'name') {
      if (typeof v.slot !== 'string' || !slotIds.includes(v.slot)) err(`${p}.slot must be one of the template slots`);
      else {
        nameCount[v.slot] = (nameCount[v.slot] ?? 0) + 1;
        const count = petsOfSlot[v.slot] ?? 1;
        if (v.pet !== undefined && !(Number.isInteger(v.pet) && (v.pet as number) >= 1 && (v.pet as number) <= count)) err(`${p}.pet must be a whole number from 1 to ${count}`);
        else { const k = `${v.slot}#${v.pet ?? 1}`; petNameCount[k] = (petNameCount[k] ?? 0) + 1; }
      }
      if (!(Number.isInteger(v.maxLength) && (v.maxLength as number) >= 1 && (v.maxLength as number) <= 16)) err(`${p}.maxLength must be between 1 and 16`);
    } else if (v.kind === 'choice') {
      if (typeof v.list !== 'string' || !choiceListKeys.includes(v.list)) err(`${p}.list "${String(v.list)}" is not a choice list that exists`);
    } else if (v.kind === 'date') {
      if (v.format !== 'long-upper') err(`${p}.format must be long-upper`);
    } else err(`${p}.kind must be name, choice or date`);
  });
  slotIds.forEach(s => {
    const count = petsOfSlot[s] ?? 1;
    if (count === 1) { if (nameCount[s] !== 1) err(`slot "${s}" must have exactly one name variable`); }
    else for (let n = 1; n <= count; n++) if (petNameCount[`${s}#${n}`] !== 1) err(`slot "${s}" pet ${n} must have exactly one name variable`);
  });

  const ctx: Ctx = {
    slotIds, colourKeys, varKeys, hasName1: varKeys.includes('name_1'), errors, warnings,
  };
  // layouts
  const layouts = raw.layouts;
  const m: Shape = landscape ? '3:2' : '2:3';
  const d: Shape = landscape ? '4:3' : '3:4';
  const orientation = landscape ? 'landscape' : 'portrait';
  if (!isObj(layouts) || !isObj(layouts[m])) err(`layouts.${m} is needed`);
  else {
    validateLayout(layouts[m], `layouts.${m}`, ctx);
    const pd = layouts[d];
    if (pd !== undefined) {
      if (!isObj(pd)) err(`layouts.${d} must be a patch`);
      else {
        const ids = layoutIds(layouts[m] as unknown as Layout);
        for (const pid of patchIds(pd as never)) if (!ids.includes(pid)) err(`layouts.${d}.items.${pid} names an id the ${m} layout does not have`);
        if (pd.items !== undefined && !isObj(pd.items)) err(`layouts.${d}.items must be an object`);
        else validateLayout(applyPatch(layouts[m] as unknown as Layout, pd as never), `layouts.${d}`, ctx);
      }
    }
  }
  if (isObj(layouts)) {
    for (const k of landscape ? ['2:3', '3:4'] : ['3:2', '4:3']) {
      if (layouts[k] !== undefined) err(`layouts.${k} does not belong in a ${orientation} template`);
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, definition: raw as unknown as TemplateDefinition, warnings };
}

/** Errors in a design's overrides (empty = fine). */
export function validateOverrides(def: TemplateDefinition, overrides: unknown): string[] {
  if (overrides === undefined || overrides === null) return [];
  if (!isObj(overrides)) return ['overrides must be an object'];
  const errors: string[] = [];
  const m = masterShapeOf(def.shapes), d = derivedShapeOf(def.shapes);
  for (const k of Object.keys(overrides)) if (k !== 'all' && k !== m && k !== d) errors.push(`overrides.${k} is not allowed (use all, ${m} or ${d})`);
  const ids = layoutIds(masterLayout(def));
  for (const k of ['all', m, d]) {
    const p = overrides[k];
    if (p === undefined) continue;
    if (!isObj(p)) { errors.push(`overrides.${k} must be a patch`); continue; }
    if (p.items !== undefined && !isObj(p.items)) { errors.push(`overrides.${k}.items must be an object`); continue; }
    for (const pid of patchIds(p as never)) if (!ids.includes(pid)) errors.push(`overrides.${k}.items.${pid} names an id the template does not have`);
  }
  if (errors.length > 0) return errors;
  const ctx: Ctx = {
    slotIds: def.slots.map(s => s.id), colourKeys: Object.keys(def.colours), varKeys: def.variables.map(v => v.key),
    hasName1: def.variables.some(v => v.key === 'name_1'), errors, warnings: [],
  };
  const resolved = resolveLayouts(def, overrides as DesignCompound['overrides']);
  for (const shape of def.shapes) validateLayout(resolved[shape], `overrides (resolved ${shape} layout)`, ctx);
  return errors;
}
