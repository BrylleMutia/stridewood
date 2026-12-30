import { createPicture, drawAsImageFromPicture, PaintStyle, Skia, StrokeCap, StrokeJoin, type SkImage } from '@shopify/react-native-skia';

import { HEART, STANDING, STRIDES } from '../../logic/strolls';
import { colors } from '../../theme/tokens';

/**
 * The town's beavers as stamps: one small picture per direction and step, all in one image,
 * like the forest (forestSheet.ts). The same character as Timber (mascot/Beaver.tsx) with a
 * bigger head, so its face reads at about 20 dp. Outfits for them are in
 * `art-src/city/beaver-outfits.svg`, not used yet.
 */

const m = colors.mascot;

/** Pixels per unit of the drawing: about life size at the closest zoom. */
const PX = 2;
/** The room for one beaver in drawing units, and where its feet are in it. */
const ROOM = { w: 68, h: 66, x: 34, y: 58 };
export const CELL_W = ROOM.w * PX;
export const CELL_H = ROOM.h * PX;
/** The feet's place in a cell, in pixels. */
export const FEET_X = ROOM.x * PX;
export const FEET_Y = ROOM.y * PX;
/** Drawing units of the map per pixel of the sheet: a beaver is 3.3 units tall, 20 dp at the zoom for building. */
export const STAMP_SCALE = 3.3 / 56 / PX;

export interface Mark {
  d: string;
  color: string;
  /** Drawn as a line this wide. */
  line?: number;
}

/** `turn` in degrees. */
function oval(x: number, y: number, rx: number, ry: number, color: string, turn = 0): Mark {
  const a = (turn * Math.PI) / 180;
  const [dx, dy] = [Math.cos(a) * rx, Math.sin(a) * rx];
  const arc = `A${rx} ${ry} ${turn} 1 0`;
  return { d: `M${x - dx} ${y - dy} ${arc} ${x + dx} ${y + dy} ${arc} ${x - dx} ${y - dy} Z`, color };
}

/**
 * The head with its middle at (0, `hy`), turned a little to the right by `turned` (0 or 1): `shape` is
 * what the outline runs around, `face` goes on top.
 */
function headAt(hy: number, turned: number): { shape: Mark[]; face: Mark[] } {
  const ears = [-16 + turned, 16 - turned];
  const face = turned * 5.5;
  const eyes = [face - 8.6, face + 8.6];
  // Two short, rounded teeth.
  const teeth = [face - 3, face].flatMap((x): Mark[] => {
    const edge = `v2.3 q0 1.5 1.5 1.5 q1.5 0 1.5 -1.5 v-2.3`;
    return [
      { d: `M${x} ${hy + 6.7} ${edge} Z`, color: colors.card },
      { d: `M${x} ${hy + 6.7} ${edge}`, color: m.fur, line: 0.7 },
    ];
  });
  return {
    shape: [...ears.map((x) => oval(x, hy - 10, 3.9, 3.9, m.furDark)), oval(0, hy, 18.5, 16, m.fur)],
    face: [
      ...ears.map((x) => oval(x, hy - 10, 1.9, 1.9, m.belly)),
      oval(face, hy + 6, 11.5, 7.4, m.belly),
      ...teeth,
      oval(face, hy + 3.2, 4, 3, colors.ink.DEFAULT),
      ...eyes.map((x) => oval(x, hy - 2.2, 2.6, 3.1, colors.ink.DEFAULT)),
      ...eyes.map((x) => oval(x + 0.8, hy - 3.4, 0.9, 0.9, colors.card)),
      oval(face - 12, hy + 3.4, 2.4, 1.6, m.blush),
      oval(face + 11.4, hy + 3.4, 2, 1.6, m.blush),
    ],
  };
}

const outlined = (shape: readonly Mark[]): Mark[] => [...shape.map(({ d }) => ({ d, color: m.tail, line: 3.4 })), ...shape];

/** The face of a beaver that looks at the player, around (0, 0): about 40 wide and 36 tall. */
export function beaverFace(): Mark[] {
  const { shape, face } = headAt(0, 0);
  return [...outlined(shape), ...face];
}

type Side = 'front' | 'back' | 'standing';

/**
 * A beaver with its feet at (0, 0), walking to the right. `body` is what the outline runs around,
 * `details` goes on top. `step`: -1 left foot forward, 0 feet together, 1 right foot.
 */
function beaver(side: Side, step: number): { body: Mark[]; details: Mark[] } {
  const back = side === 'back';
  /** Turned to where it walks; not turned while it stands and looks at the player. */
  const turned = side === 'standing' ? 0 : 1;
  const lift = step === 0 ? -1.5 : 0;
  const [by, hy] = [-14 + lift, -36 + lift];
  const [strideX, strideY] = [turned * step * 5, (back ? -1 : 1) * turned * step * 2.6];
  const swing = step * 7;

  const tail = back
    ? oval(-7, by + 7, 8, 12.5, m.tail, 12 + swing)
    : oval(turned ? -18 : -17, by + 5, 7.5, 13, m.tail, (turned ? -52 : -46) + swing);
  const { shape: headShape, face } = headAt(hy, turned);
  const head = headShape[headShape.length - 1];
  const body = [
    ...(back ? [] : [tail]),
    oval(-7 + strideX, -2.5 + strideY, 6.5, 3.8, m.furDark),
    oval(7 - strideX, -2.5 - strideY, 6.5, 3.8, m.furDark),
    oval(0, by, 13.5, 12.5, m.fur),
    ...headShape,
  ];

  const swingArm = (back ? 1 : -1) * step * 12;
  const arms = [oval(-12.5, by - 1, 3.4, 7.5, m.fur, 14 + swingArm), oval(12.5, by - 1, 3.4, 7.5, m.fur, -14 + swingArm)];
  if (back) {
    const hatch = `M-10 ${by + 2} L-4 ${by + 12} M-4 ${by + 2} L-11 ${by + 12}`;
    return { body, details: [...arms, head, tail, { d: hatch, color: m.furDark, line: 1.6 }] };
  }

  return { body, details: [oval(4 * turned, by + 2, 8.4, 9.2, m.belly), ...arms, head, ...face] };
}

/** The heart of a beaver that moves in, its tip at (0, 0). */
const HEART_SHAPE = 'M0 0 C-16 -11 -12 -24 -4.5 -23.5 C-1.5 -23.5 0 -21 0 -19 C0 -21 1.5 -23.5 4.5 -23.5 C12 -24 16 -11 0 0 Z';

/** The sheet's pictures in the order of `pictureOf`. An Atlas can't mirror a stamp, so left and right are both here. */
const PICTURES: { side: Side; mirrored: boolean; step: number }[] = [
  { side: 'back' as const, mirrored: false },
  { side: 'front' as const, mirrored: false },
  { side: 'front' as const, mirrored: true },
  { side: 'back' as const, mirrored: true },
].flatMap((facing) => Array.from({ length: STRIDES }, (_, i) => ({ ...facing, step: i - 1 })));
PICTURES[STANDING] = { side: 'standing', mirrored: false, step: 0 };

let sheet: SkImage | null = null;

/** All pictures side by side, drawn once per app run. */
export function beaverSheet(): SkImage | null {
  sheet ??= drawAsImageFromPicture(
    createPicture((canvas) => {
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      paint.setStrokeJoin(StrokeJoin.Round);
      paint.setStrokeCap(StrokeCap.Round);
      const draw = ({ d, color, line }: Mark) => {
        const path = Skia.Path.MakeFromSVGString(d);
        if (!path) return;
        paint.setColor(Skia.Color(color));
        paint.setStyle(line ? PaintStyle.Stroke : PaintStyle.Fill);
        if (line) paint.setStrokeWidth(line);
        canvas.drawPath(path, paint);
      };
      PICTURES.forEach(({ side, mirrored, step }, i) => {
        const { body, details } = beaver(side, step);
        canvas.save();
        canvas.translate(CELL_W * i + FEET_X, FEET_Y);
        canvas.scale(mirrored ? -PX : PX, PX);
        draw(oval(0, -1, 17, 6.5, 'rgba(30,40,20,0.2)'));
        outlined(body).forEach(draw);
        details.forEach(draw);
        canvas.restore();
      });
      canvas.save();
      canvas.translate(CELL_W * HEART + FEET_X, FEET_Y);
      canvas.scale(PX, PX);
      draw({ d: HEART_SHAPE, color: colors.card, line: 5 });
      draw({ d: HEART_SHAPE, color: m.heart });
      canvas.restore();
    }),
    { width: CELL_W * (HEART + 1), height: CELL_H },
  );
  return sheet;
}
