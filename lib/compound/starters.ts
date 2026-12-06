/** Compound designs: the starter templates as data. They reproduce the owner's prototypes (mugshot chalk board, wanted poster).
 *  Brief 03 checks them against his mockups. Client-safe. */
import type { BackgroundDef, BorderDef, Layout, PictureCell, PictureEffect, SlotDef, StackItem, TemplateDefinition, TextItem, TextureDef, VariableDef } from './types';

const DUOTONE: PictureEffect = { type: 'duotone', autocontrast: 1.5, black: '#190e06', mid: '#8c623a', white: '#fff8e8' };
const SPOT_RED: PictureEffect = {
  type: 'spot_colour',
  detect: { method: 'hue', hue: 0, width: 8, feather: 5, minSat: 0.25, satFeather: 0.15, minVal: 0.05, valFeather: 0.10 },
  zone: { fromY: 0.48, feather: 0.08 }, black: '#280604', mid: 'accent', white: '#eb9682',
};
const VIGNETTE: PictureEffect = { type: 'vignette', start: 0.85, strength: 1.2, floor: 0.75 };
const INK: TextureDef = { type: 'worn_ink', seed: 3 };
const RED_INK: TextureDef = { type: 'worn_ink', seed: 4 };
const CHALK: TextureDef = { type: 'chalk', seed: 7 };
const PAPER: BackgroundDef = {
  kind: 'image', publicId: '', width: 1792, height: 2688, fit: 'stretch',
  contentBox: { x: 0.06, y: 0.035, w: 0.88, h: 0.93 }, adjust: { brightness: 1.08, contrast: 1.05 },
};
const BORDER: BorderDef = { colour: 'ink', width: 0.00333, offset: 2, texture: INK };

const SHAPES: Array<'2:3' | '3:4'> = ['2:3', '3:4'];
const PET1: SlotDef = { id: 'pet1', label: 'Your pet' };

const mugshotLayout: Layout = {
  background: null,
  safe: { top: 0.03, right: 0.03, bottom: 0.07, left: 0.03 },
  layers: [
    { id: 'photo', type: 'picture', slot: 'pet1', bleed: true, fit: 'cover', focus: { x: 0.5, y: 0.5 } },
    {
      id: 'board', type: 'stack', frame: 'slot:pet1', box: { x: 0.27, y: 0.708, w: 0.45, h: 0.26 }, valign: 'top',
      items: [
        { id: 'name', type: 'text', content: '{name_1}', font: 'cabin-sketch-bold', colour: 'chalk', case: 'upper', width: 0.92, size: { max: 0.075, minPt: 12 }, texture: CHALK, gapAfter: 0.02 },
        { id: 'rule', type: 'rule', colour: 'chalk', width: 0.76, thickness: 0.004, texture: CHALK, gapAfter: 0.026 },
        { id: 'charge_label', type: 'text', content: 'CHARGE:', font: 'cabin-sketch-bold', colour: 'chalk', width: 0.95, size: { max: 0.028, minPt: 8 }, texture: CHALK, gapAfter: 0.018 },
        { id: 'charge', type: 'text', content: '{charge}', font: 'cabin-sketch-bold', colour: 'chalk', case: 'upper', width: 0.95, size: { max: 0.065, minPt: 12 }, texture: CHALK },
      ],
    },
  ],
};

const MUGSHOT: TemplateDefinition = {
  schema: 1, shapes: SHAPES, slots: [PET1], colours: { chalk: '#f2f0ea' },
  variables: [
    { key: 'name_1', kind: 'name', label: 'Your pet’s name', maxLength: 16, slot: 'pet1' },
    { key: 'charge', kind: 'choice', label: 'The charge', list: 'charges' },
  ],
  // 3:4 shows more of the board's lower edge: a short charge at full size ends at ~0.936 of the height, so the bottom
  // safe margin is 5% there (brief 03, golden renders with the real fonts)
  layouts: { '2:3': mugshotLayout, '3:4': { safe: { bottom: 0.05 } } },
};

/** "Mugshot, two pets" (landscape): ONE picture slot that holds two pets, each holding a blank black board. Sizes are
 *  fractions of the slot picture's height, widths fractions of the stack box, as in the single Mugshot. Each box keeps the
 *  single Mugshot's proportions on its board (15% side margins, the box 71% of the board's width) and starts 0.04 of the
 *  height below the board's top; the lettering is three quarters of the single Mugshot's because these boards are lower
 *  and wider. Minimum 10 pt (the owner may change it). The 4:3 shape crops about 5.6% off each side (focus centre), which
 *  keeps both boards, ears and paws in. */
const pairBoardItems = (n: '1' | '2'): StackItem[] => [
  { id: 'name' + n, type: 'text', content: '{name_' + n + '}', font: 'cabin-sketch-bold', colour: 'chalk', case: 'upper', width: 0.92, size: { max: 0.056, minPt: 10 }, texture: CHALK, gapAfter: 0.015 },
  { id: 'rule' + n, type: 'rule', colour: 'chalk', width: 0.76, thickness: 0.003, texture: CHALK, gapAfter: 0.0195 },
  { id: 'charge_label' + n, type: 'text', content: 'CHARGE:', font: 'cabin-sketch-bold', colour: 'chalk', width: 0.95, size: { max: 0.021, minPt: 8 }, texture: CHALK, gapAfter: 0.0135 },
  { id: 'charge' + n, type: 'text', content: '{charge_' + n + '}', font: 'cabin-sketch-bold', colour: 'chalk', case: 'upper', width: 0.95, size: { max: 0.049, minPt: 10 }, texture: CHALK },
];

const MUGSHOT_PAIR: TemplateDefinition = {
  schema: 1, shapes: ['3:2', '4:3'], colours: { chalk: '#f2f0ea' },
  slots: [{ id: 'pets', label: 'Your pets', pets: ['Left pet', 'Right pet'] }],
  variables: [
    { key: 'name_1', kind: 'name', label: 'Left pet’s name', maxLength: 16, slot: 'pets', pet: 1 },
    { key: 'name_2', kind: 'name', label: 'Right pet’s name', maxLength: 16, slot: 'pets', pet: 2 },
    { key: 'charge_1', kind: 'choice', label: 'Left pet’s charge', list: 'charges' },
    { key: 'charge_2', kind: 'choice', label: 'Right pet’s charge', list: 'charges' },
  ],
  layouts: {
    '3:2': {
      background: null,
      safe: { top: 0.03, right: 0.03, bottom: 0.07, left: 0.03 },
      layers: [
        { id: 'photo', type: 'picture', slot: 'pets', bleed: true, fit: 'cover', focus: { x: 0.5, y: 0.5 } },
        { id: 'board1', type: 'stack', frame: 'slot:pets', box: { x: 0.185, y: 0.745, w: 0.227, h: 0.16 }, valign: 'top', items: pairBoardItems('1') },
        { id: 'board2', type: 'stack', frame: 'slot:pets', box: { x: 0.577, y: 0.767, w: 0.218, h: 0.16 }, valign: 'top', items: pairBoardItems('2') },
      ],
    },
    '4:3': {},
  },
};

const wantedText = (id: string, content: string, rest: Partial<TextItem>): TextItem => ({
  id, type: 'text', content, font: 'rye', colour: 'ink', texture: INK, width: 0.8, size: { max: 0.05, minPt: 10 }, ...rest,
});

function wantedLayout(photos: StackItem, names: StackItem, chargeContent: string): Layout {
  return {
    background: PAPER,
    safe: { top: 0.03, right: 0.03, bottom: 0.03, left: 0.03 },
    layers: [{
      id: 'poster', type: 'stack', frame: 'content', box: { x: 0, y: 0.06, w: 1, h: 0.88 }, valign: 'center',
      items: [
        wantedText('wanted', 'WANTED', { width: 0.82, size: { max: 0.15, minPt: 24 }, gapAfter: 0.03 }),
        photos,
        names,
        wantedText('charge', chargeContent, { case: 'upper', colour: 'accent', width: 0.84, size: { max: 0.048, minPt: 10 }, texture: RED_INK, gapAfter: 0.0225 }),
        { id: 'rule', type: 'rule', colour: 'ink', width: 0.56, thickness: 0.0024, texture: INK, gapAfter: 0.0225 },
        wantedText('reward', 'REWARD: {reward}', { case: 'upper', width: 0.80, size: { max: 0.046, minPt: 10 }, gapAfter: 0.022 }),
        wantedText('footer', 'Last seen near the fridge', { font: 'special-elite', width: 0.78, size: { max: 0.032, minPt: 8 } }),
      ],
    }],
  };
}

const photoCell = (id: string, slot: string, width: number, minHeight: number): PictureCell => ({
  id, type: 'picture', slot, width, aspect: 0.8, focus: { x: 0.5, y: 0.3 }, minHeight,
  effects: [DUOTONE, SPOT_RED, VIGNETTE], blend: 'multiply', border: BORDER,
});

const wantedVariables = (names: VariableDef[]): VariableDef[] => [
  ...names,
  { key: 'charge', kind: 'choice', label: 'Wanted for', list: 'charges' },
  { key: 'reward', kind: 'choice', label: 'Reward', list: 'rewards' },
];

const WANTED: TemplateDefinition = {
  schema: 1, shapes: SHAPES, slots: [PET1], colours: { ink: '#1c1008', accent: '#7a160e' },
  variables: wantedVariables([{ key: 'name_1', kind: 'name', label: 'Your pet’s name', maxLength: 16, slot: 'pet1' }]),
  layouts: {
    '2:3': wantedLayout(
      { id: 'photos', type: 'row', gap: 0, gapAfter: 0.025, cells: [photoCell('photo1', 'pet1', 0.58, 0.25)] },
      wantedText('name', '{name_1}', { case: 'upper', width: 0.80, size: { max: 0.08, minPt: 14 }, gapAfter: 0.035 }),
      'NOTORIOUS {charge}',
    ),
    '3:4': {},
  },
};

const WANTED_PAIR: TemplateDefinition = {
  schema: 1, shapes: SHAPES, slots: [{ id: 'pet1', label: 'Left' }, { id: 'pet2', label: 'Right' }], colours: { ink: '#1c1008', accent: '#7a160e' },
  variables: wantedVariables([
    { key: 'name_1', kind: 'name', label: 'Left pet’s name', maxLength: 16, slot: 'pet1' },
    { key: 'name_2', kind: 'name', label: 'Right pet’s name', maxLength: 16, slot: 'pet2' },
  ]),
  layouts: {
    '2:3': wantedLayout(
      { id: 'photos', type: 'row', gap: 0.05, gapAfter: 0.025, cells: [photoCell('photo1', 'pet1', 0.40, 0.18), photoCell('photo2', 'pet2', 0.40, 0.18)] },
      {
        id: 'names', type: 'row', gap: 0.058, gapAfter: 0.035,
        cells: [
          wantedText('name1', '{name_1}', { case: 'upper', width: 0.392, size: { max: 0.055, minPt: 12 } }),
          wantedText('name2', '{name_2}', { case: 'upper', width: 0.392, size: { max: 0.055, minPt: 12 } }),
        ],
      },
      'THE {charge} GANG',
    ),
    '3:4': {},
  },
};

export const STARTER_TEMPLATES: Array<{ key: string; name: string; definition: TemplateDefinition }> = [
  { key: 'mugshot', name: 'Mugshot', definition: MUGSHOT },
  { key: 'wanted', name: 'Wanted poster', definition: WANTED },
  { key: 'wanted-pair', name: 'Wanted poster, two pets', definition: WANTED_PAIR },
  { key: 'mugshot-pair', name: 'Mugshot, two pets', definition: MUGSHOT_PAIR },
];

const STORY =
  'A local postman has told reporters that a dog of no fixed address was seen at the garden gate on Tuesday morning, ' +
  'staring at him in what witnesses called a meaningful way. The postman said he had delivered the post as usual, ' +
  'but admitted that a parcel went missing shortly after the incident. The dog, who cannot be named for legal reasons, ' +
  'was last seen leaving the scene with a sausage and a look of great calm. Neighbours say the same dog has been ' +
  'involved in several earlier disputes over letters, hats and one very expensive umbrella. Police ask anyone with ' +
  'information to come forward, preferably with biscuits.';

/** Tests only, never seeded: proves the engine can express a newspaper. The real newspaper would only add a `halftone` picture effect. */
export const NEWSPAPER_FIXTURE: TemplateDefinition = {
  schema: 1, shapes: SHAPES, slots: [PET1], colours: { ink: '#151515' },
  variables: [
    { key: 'name_1', kind: 'name', label: 'Your pet’s name', maxLength: 16, slot: 'pet1' },
    { key: 'headline', kind: 'choice', label: 'Headline', list: 'headlines' },
    { key: 'date', kind: 'date', label: 'Date', format: 'long-upper' },
  ],
  layouts: {
    '2:3': {
      background: { ...(PAPER as Extract<BackgroundDef, { kind: 'image' }>), publicId: 'test/newsprint' },
      safe: { top: 0.03, right: 0.03, bottom: 0.03, left: 0.03 },
      layers: [{
        id: 'page', type: 'stack', frame: 'content', box: { x: 0.04, y: 0.03, w: 0.92, h: 0.94 }, valign: 'top',
        items: [
          wantedText('masthead', 'THE DAILY BARK', { colour: 'ink', width: 0.95, size: { max: 0.09, minPt: 24 }, gapAfter: 0.01 }),
          wantedText('date', '{date}', { font: 'special-elite', width: 0.6, size: { max: 0.02, minPt: 7 }, gapAfter: 0.01 }),
          { id: 'rule', type: 'rule', colour: 'ink', width: 1, thickness: 0.003, texture: INK, gapAfter: 0.02 },
          wantedText('headline', '{headline}', { case: 'upper', width: 0.96, size: { max: 0.075, minPt: 18 }, lines: { max: 2, wrap: true }, gapAfter: 0.02 }),
          {
            id: 'story', type: 'row', gap: 0.03,
            cells: [
              { id: 'photo1', type: 'picture', slot: 'pet1', width: 0.55, aspect: 0.8, minHeight: 0.25, effects: [DUOTONE], blend: 'multiply' },
              wantedText('column', STORY, { font: 'special-elite', width: 0.40, size: { max: 0.016, minPt: 7 }, lines: { max: 40, wrap: true, clip: true } }),
            ],
          },
        ],
      }],
    },
    '3:4': {},
  },
};
