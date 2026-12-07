/** Compound designs editor: the pure editing model (what can be selected, how an edit is written into the template or the
 *  design's own overrides, step sizes and clamping). No UI, no server code. Client-safe. */
import { validateDefinition, validateOverrides } from './definition';
import type { PlaceKind } from './layout';
import { masterLayout, resolveLayouts } from './patch';
import { derivedShapeOf, masterShapeOf, type DesignCompound, type Layout, type LayoutPatch, type Shape, type StackLayer, type TemplateDefinition } from './types';

export type Overrides = NonNullable<DesignCompound['overrides']>;
/** template mode: overrides = {} */
export interface EditDoc { mode: 'template' | 'design'; definition: TemplateDefinition; overrides: Overrides }
export type Scope = 'shape' | 'both';
export interface Block { id: string; kind: PlaceKind; label: string; parentId: string | null; movable: boolean; resizable: boolean }
export type Path = [string] | [string, string];
export interface Change { id: string; path: Path; compute: (current: unknown, item: Record<string, unknown>, shape: Shape) => unknown }
export const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}
function roundDeep(v: unknown): unknown {
  if (typeof v === 'number') return round4(v);
  if (isObj(v)) { const o: Obj = {}; for (const k of Object.keys(v)) o[k] = roundDeep(v[k]); return o; }
  return v;
}

// ---- finding things ----

/** The layer, stack item or row cell with that id, or null */
export function findItem(layout: Layout, id: string): Obj | null {
  let found: Obj | null = null;
  const visit = (o: unknown) => {
    if (found || !isObj(o)) return;
    if (o.id === id) { found = o; return; }
    if (Array.isArray(o.items)) o.items.forEach(visit);
    if (Array.isArray(o.cells)) o.cells.forEach(visit);
  };
  layout.layers.forEach(visit);
  return found;
}
/** The stack id containing the item or cell, else null */
export function parentOf(layout: Layout, id: string): string | null {
  for (const l of layout.layers) {
    if (l.type !== 'stack') continue;
    for (const it of l.items) {
      if (it.id === id) return l.id;
      if (it.type === 'row' && it.cells.some(c => c.id === id)) return l.id;
    }
  }
  return null;
}
/** The id of the row that holds the cell, else null */
export function parentRowOf(layout: Layout, cellId: string): string | null {
  for (const l of layout.layers) {
    if (l.type !== 'stack') continue;
    for (const it of l.items) if (it.type === 'row' && it.cells.some(c => c.id === cellId)) return it.id;
  }
  return null;
}
/** Ids of the stack's items and of the cells of its rows (rows and spacers included) */
export function descendantIds(layout: Layout, stackId: string): string[] {
  const s = layout.layers.find(l => l.id === stackId);
  if (!s || s.type !== 'stack') return [];
  const out: string[] = [];
  for (const it of s.items) {
    out.push(it.id);
    if (it.type === 'row') for (const c of it.cells) out.push(c.id);
  }
  return out;
}

export function resolved(doc: EditDoc): Partial<Record<Shape, Layout>> {
  return doc.mode === 'template' ? resolveLayouts(doc.definition) : resolveLayouts(doc.definition, doc.overrides);
}

// ---- blocks ----

export function variableTokens(def: TemplateDefinition): Array<{ token: string; label: string }> {
  return def.variables.map(v => ({ token: `{${v.key}}`, label: v.label }));
}

function textPreview(content: string, def: TemplateDefinition): string {
  const s = content.replace(/\{([^{}]+)\}/g, (m, key: string) => {
    const v = def.variables.find(x => x.key === key);
    return v ? `[${v.label}]` : m;
  });
  return s.length > 32 ? s.slice(0, 32) + '…' : s;
}

/** Everything that can be selected, in drawing order: each layer, then after a stack its items and row cells */
export function blocksOf(layout: Layout, def: TemplateDefinition): Block[] {
  const slotLabel = (slot: string) => def.slots.find(s => s.id === slot)?.label ?? slot;
  const out: Block[] = [];
  const textBlock = (t: { id: string; content: string }, parentId: string): Block =>
    ({ id: t.id, kind: 'text', label: `Words: ${textPreview(t.content, def)}`, parentId, movable: true, resizable: true });
  for (const l of layout.layers) {
    if (l.type === 'picture') {
      const fixed = l.bleed === true;
      out.push({ id: l.id, kind: 'picture', label: `Picture: ${slotLabel(l.slot)}`, parentId: null, movable: !fixed, resizable: !fixed });
      continue;
    }
    out.push({ id: l.id, kind: 'stack', label: `Group: ${l.id}`, parentId: null, movable: true, resizable: true });
    for (const it of l.items) {
      if (it.type === 'text') out.push(textBlock(it, l.id));
      else if (it.type === 'rule') out.push({ id: it.id, kind: 'rule', label: 'Line', parentId: l.id, movable: true, resizable: true });
      else if (it.type === 'row') {
        for (const c of it.cells) {
          if (c.type === 'text') out.push(textBlock(c, l.id));
          else out.push({ id: c.id, kind: 'cell-picture', label: `Picture: ${slotLabel(c.slot)}`, parentId: l.id, movable: true, resizable: true });
        }
      }
    }
  }
  return out;
}

// ---- applying changes ----

const DEFAULTS: Record<string, unknown> = { nudge: { x: 0, y: 0 }, focus: { x: 0.5, y: 0.5 } };

function checkPath(path: Path) {
  if (path.length === 1) {
    if (path[0] === 'box' || path[0] === 'size') throw new Error(`Path "${path[0]}" needs a second part (box and size are written one value at a time)`);
    return;
  }
  if (path.length === 2 && (path[0] === 'box' || path[0] === 'size')) return;
  throw new Error(`Unsupported edit path ${JSON.stringify(path)}`);
}
const getAt = (item: unknown, path: Path): unknown => {
  if (!isObj(item)) return undefined;
  if (path.length === 1) return item[path[0]];
  const o = item[path[0]];
  return isObj(o) ? o[path[1]] : undefined;
};
/** value at the path, or the engine's default for nudge and focus when absent */
const getOrDefault = (item: unknown, path: Path): unknown => {
  const v = getAt(item, path);
  return v === undefined && path.length === 1 ? DEFAULTS[path[0]] : v;
};
function setAt(target: Obj, path: Path, v: unknown) {
  if (path.length === 1) { target[path[0]] = copy(v); return; }
  if (!isObj(target[path[0]])) target[path[0]] = {};
  (target[path[0]] as Obj)[path[1]] = v;
}
function deleteAt(target: Obj, path: Path) {
  if (path.length === 1) { delete target[path[0]]; return; }
  const o = target[path[0]];
  if (isObj(o)) delete o[path[1]];
}
/** delete empty items[id][key] objects and empty items[id] for the ids given */
function tidyIds(items: Obj, ids: string[]) {
  for (const id of ids) {
    const it = items[id];
    if (!isObj(it)) continue;
    for (const k of Object.keys(it)) if (isObj(it[k]) && Object.keys(it[k] as Obj).length === 0) delete it[k];
    if (Object.keys(it).length === 0) delete items[id];
  }
}

export function applyChanges(doc: EditDoc, shape: Shape, scope: Scope, changes: Change[]): EditDoc {
  const out: EditDoc = copy(doc);
  const def = out.definition;
  const affected: Shape[] = scope === 'both' ? [...def.shapes] : def.shapes.includes(shape) ? [shape] : [];
  const before = resolved(doc);
  const touched: Array<{ shape: Shape; id: string; path: Path }> = [];

  const m = masterShapeOf(def.shapes), d = derivedShapeOf(def.shapes);
  const patchDerived = (create: boolean): LayoutPatch | null => {
    if (!create) return (def.layouts[d] as LayoutPatch | undefined) ?? null;
    if (!def.layouts[d]) def.layouts[d] = {};
    const p = def.layouts[d] as LayoutPatch;
    if (!isObj(p.items)) p.items = {};
    return p;
  };

  for (const ch of changes) {
    checkPath(ch.path);
    for (const s of affected) {
      const layoutBefore = before[s];
      if (!layoutBefore) continue;
      const item = findItem(layoutBefore, ch.id);
      if (!item) continue;
      const current = getAt(item, ch.path);
      const raw = ch.compute(current, item, s);
      if (raw === undefined) continue;
      const next = roundDeep(raw);
      if (deepEqual(next, current)) continue;

      if (out.mode === 'design') {
        const ov = (out.overrides[s] ??= {}) as LayoutPatch;
        if (!isObj(ov.items)) ov.items = {};
        const items = ov.items as Record<string, Obj>;
        if (!isObj(items[ch.id])) items[ch.id] = {};
        setAt(items[ch.id], ch.path, next);
        touched.push({ shape: s, id: ch.id, path: ch.path });
      } else if (s === m) {
        const target = findItem(masterLayout(def), ch.id);
        if (!target) continue;
        setAt(target, ch.path, next);
        if (def.shapes.includes(d) && !affected.includes(d)) {
          const p = patchDerived(false);
          const pi = p && isObj(p.items) ? (p.items as Record<string, Obj>)[ch.id] : undefined;
          if (getAt(pi, ch.path) === undefined) {
            const oldVal = getOrDefault(before[d] ? findItem(before[d]!, ch.id) : null, ch.path);
            if (oldVal !== undefined) {
              const q = patchDerived(true)!;
              const items = q.items as Record<string, Obj>;
              if (!isObj(items[ch.id])) items[ch.id] = {};
              setAt(items[ch.id], ch.path, oldVal);
              touched.push({ shape: d, id: ch.id, path: ch.path });
            }
          }
        }
      } else {
        const q = patchDerived(true)!;
        const items = q.items as Record<string, Obj>;
        if (!isObj(items[ch.id])) items[ch.id] = {};
        setAt(items[ch.id], ch.path, next);
        touched.push({ shape: d, id: ch.id, path: ch.path });
      }
    }
  }

  // tidy
  if (out.mode === 'design') {
    const base = resolveLayouts(def, { all: out.overrides.all });
    for (const t of touched) {
      const items = (out.overrides[t.shape]?.items ?? {}) as Record<string, Obj>;
      const baseItem = base[t.shape] ? findItem(base[t.shape]!, t.id) : null;
      if (items[t.id] && deepEqual(getAt(items[t.id], t.path), getOrDefault(baseItem, t.path))) deleteAt(items[t.id], t.path);
    }
    for (const s of affected) {
      const ov = out.overrides[s] as LayoutPatch | undefined;
      if (!ov) continue;
      const ids = Array.from(new Set(touched.filter(t => t.shape === s).map(t => t.id)));
      if (isObj(ov.items)) {
        tidyIds(ov.items, ids);
        if (Object.keys(ov.items).length === 0) delete ov.items;
      }
      if (Object.keys(ov).length === 0) delete out.overrides[s];
    }
  } else {
    const p = def.layouts[d] as LayoutPatch | undefined;
    if (p && isObj(p.items)) {
      const items = p.items as Record<string, Obj>;
      for (const t of touched) {
        if (t.shape !== d || !items[t.id]) continue;
        const master = findItem(masterLayout(def), t.id);
        if (deepEqual(getAt(items[t.id], t.path), getOrDefault(master, t.path))) deleteAt(items[t.id], t.path);
      }
      tidyIds(items, Array.from(new Set(touched.filter(t => t.shape === d).map(t => t.id))));
    }
  }
  return out;
}

// ---- change builders ----

export const setChange = (id: string, path: Path, value: unknown): Change[] => [{ id, path, compute: () => value }];

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const scaled = (lo: number, hi: number, f: number) => (cur: unknown) => { const n = num(cur); return n === null ? undefined : clamp(n * f, lo, hi); };
const boxChanges = (id: string, f: number): Change[] => {
  const b = (item: Obj) => (isObj(item.box) ? (item.box as Obj) : null);
  const dim = (k: 'w' | 'h') => (_c: unknown, item: Obj) => { const box = b(item); const v = box ? num(box[k]) : null; return v === null ? undefined : Math.min(1, v * f); };
  const pos = (k: 'x' | 'y', d: 'w' | 'h') => (_c: unknown, item: Obj) => {
    const box = b(item); if (!box) return undefined;
    const x = num(box[k]), size = num(box[d]);
    if (x === null || size === null) return undefined;
    const next = Math.min(1, size * f);
    return clamp(x + (size - next) / 2, 0, 1 - next); // the box stays inside the frame: x + w <= 1
  };
  return [
    { id, path: ['box', 'x'], compute: pos('x', 'w') },
    { id, path: ['box', 'y'], compute: pos('y', 'h') },
    { id, path: ['box', 'w'], compute: dim('w') },
    { id, path: ['box', 'h'], compute: dim('h') },
  ];
};
const nudgeScaled = (f: number) => (cur: unknown) => {
  if (!isObj(cur)) return undefined;
  const x = num(cur.x), y = num(cur.y);
  return x === null || y === null ? undefined : { x: clamp(x * f, -1, 1), y: clamp(y * f, -1, 1) };
};

/** dx, dy: fractions of the block's frame */
export function moveChanges(block: Block, dx: number, dy: number): Change[] {
  if (!block.movable) return [];
  if (block.kind === 'text' || block.kind === 'rule' || block.kind === 'cell-picture') {
    return [{
      id: block.id, path: ['nudge'],
      compute: cur => {
        const n = isObj(cur) ? cur : { x: 0, y: 0 };
        return { x: clamp((num(n.x) ?? 0) + dx, -1, 1), y: clamp((num(n.y) ?? 0) + dy, -1, 1) };
      },
    }];
  }
  const move = (k: 'x' | 'y', d: number): Change => ({ id: block.id, path: ['box', k], compute: cur => { const n = num(cur); return n === null ? undefined : clamp(n + d, 0, 1); } });
  return [move('x', dx), move('y', dy)];
}

/** layout: the active shape's resolved layout, used only to list a stack's descendants */
export function resizeChanges(block: Block, layout: Layout, f: number): Change[] {
  if (!block.resizable) return [];
  const id = block.id;
  switch (block.kind) {
    case 'text': return textResize(id, f);
    case 'rule': return [
      { id, path: ['width'], compute: scaled(0.02, 1, f) },
      { id, path: ['thickness'], compute: scaled(0.0005, 0.05, f) },
    ];
    case 'cell-picture': return [{ id, path: ['width'], compute: scaled(0.05, 1, f) }];
    case 'picture': return boxChanges(id, f);
    case 'stack': {
      const out = boxChanges(id, f);
      for (const did of descendantIds(layout, id)) {
        const it = findItem(layout, did);
        if (!it) continue;
        const gap: Change = { id: did, path: ['gapAfter'], compute: scaled(0, 1, f) };
        const nudge: Change = { id: did, path: ['nudge'], compute: nudgeScaled(f) };
        if (it.type === 'text') out.push({ id: did, path: ['size', 'max'], compute: scaled(0.002, 0.5, f) }, gap, nudge);
        else if (it.type === 'rule') out.push({ id: did, path: ['thickness'], compute: scaled(0.0005, 0.05, f) }, gap, nudge);
        else if (it.type === 'spacer') out.push({ id: did, path: ['height'], compute: scaled(0, 0.5, f) });
        else if (it.type === 'row') out.push(gap);
        else if (it.type === 'picture') out.push({ id: did, path: ['minHeight'], compute: scaled(0, 1, f) }, nudge);
      }
      return out;
    }
  }
}
const textResize = (id: string, f: number): Change[] => [
  { id, path: ['size', 'max'], compute: scaled(0.002, 0.5, f) },
  { id, path: ['width'], compute: scaled(0.05, 1, f) },
];

/** "Show more of the top" moves the visible part up */
export function focusChanges(block: Block, side: 'top' | 'bottom' | 'left' | 'right'): Change[] {
  if (block.kind !== 'picture' && block.kind !== 'cell-picture') return [];
  return [{
    id: block.id, path: ['focus'],
    compute: cur => {
      const f = isObj(cur) ? cur : { x: 0.5, y: 0.5 };
      let x = num(f.x) ?? 0.5, y = num(f.y) ?? 0.5;
      if (side === 'top') y -= 0.05; else if (side === 'bottom') y += 0.05; else if (side === 'left') x -= 0.05; else x += 0.05;
      return { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
    },
  }];
}

// ---- reset and checks ----

function affectedShapes(doc: EditDoc, shape: Shape, scope: Scope): Shape[] {
  return scope === 'both' ? [...doc.definition.shapes] : doc.definition.shapes.includes(shape) ? [shape] : [];
}

export function resetItem(doc: EditDoc, id: string, shape: Shape, scope: Scope): EditDoc {
  const out: EditDoc = copy(doc);
  if (out.mode === 'template') {
    const d = derivedShapeOf(out.definition.shapes);
    if (shape === d) {
      const p = out.definition.layouts[d];
      if (p && isObj(p.items)) delete (p.items as Obj)[id];
    }
    return out;
  }
  const keys: Array<Shape | 'all'> = [...affectedShapes(out, shape, scope)];
  if (scope === 'both') keys.push('all');
  for (const k of keys) {
    const ov = out.overrides[k] as LayoutPatch | undefined;
    if (!ov) continue;
    if (isObj(ov.items)) {
      delete (ov.items as Obj)[id];
      if (Object.keys(ov.items).length === 0) delete ov.items;
    }
    if (Object.keys(ov).length === 0) delete out.overrides[k];
  }
  return out;
}

export function hasOwnChanges(doc: EditDoc, id: string, shape: Shape): boolean {
  const has = (p: LayoutPatch | undefined) => !!p && isObj(p.items) && Object.prototype.hasOwnProperty.call(p.items, id);
  if (doc.mode === 'design') return has(doc.overrides[shape]) || has(doc.overrides.all);
  return shape === derivedShapeOf(doc.definition.shapes) && has(doc.definition.layouts[derivedShapeOf(doc.definition.shapes)] as LayoutPatch | undefined);
}

/** Error messages (empty = fine) */
export function checkDoc(doc: EditDoc, choiceListKeys: string[]): string[] {
  if (doc.mode === 'template') {
    const r = validateDefinition(doc.definition, choiceListKeys);
    return r.ok ? [] : r.errors;
  }
  return validateOverrides(doc.definition, doc.overrides);
}
