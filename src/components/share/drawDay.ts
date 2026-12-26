import {
  createPicture,
  PaintStyle,
  Skia,
  StrokeCap,
  StrokeJoin,
  TileMode,
  vec,
  type SkCanvas,
  type SkPicture,
  type SkTypefaceFontProvider,
} from '@shopify/react-native-skia';

import { dayTexts, fitSize, frameTown, PICTURE, type Day } from '../../logic/dayPicture';
import { TILE } from '../../logic/cityGeometry';
import { colors, fonts } from '../../theme/tokens';
import { buildGround, CLEARING, GRASS_A, GRASS_B, townForest, townObjects } from '../city/townScene';
import { project, type Shape } from '../items/iso';
import { itemMapArt, pen } from '../items/ItemArt';

/** Room at the picture's left and right. */
const SIDE = 72;
const ROOM = PICTURE.width - 2 * SIDE;
/** Baselines. */
const NAME_Y = 113;
const STEPS_Y = 317;
/** The town's far side fades into the mint here, so no text stands on trees. */
const FADE = { from: 408, to: 588 };
const CHIP = { top: 370, height: 78, pad: 36, icon: 45, gap: 24 };
const FOOTER = { top: 1200, radius: 66 };

/** Feather's `check` and MaterialCommunityIcons' `fire`, both on a 24 × 24 box. */
const CHECK = 'M20 6L9 17L4 12';
const FIRE =
  'M17.67 11.2Q17.48 10.97 17.02 10.5L16.88 10.36Q16.59 10.12 15.94 9.66Q15.19 9.05 14.81 8.72Q13.69 7.64 13.45 6.02Q13.22 4.41 13.97 3Q12.75 3.28 11.44 4.31Q9.52 5.91 8.84 8.39Q8.16 10.88 9.05 13.22Q9.14 13.41 9.14 13.55Q9.14 13.92 8.79 14.06Q8.44 14.2 8.16 13.92Q8.06 13.88 8.02 13.78Q7.17 12.7 7.03 11.3Q6.89 9.89 7.45 8.62Q6.23 9.66 5.58 11.25Q4.92 12.84 5.02 14.48Q5.11 15.47 5.3 15.98Q5.48 16.78 6 17.72Q6.8 18.98 8.13 19.85Q9.47 20.72 10.97 20.91Q12.66 21.14 14.2 20.77Q15.84 20.39 17.02 19.31Q18.42 18.05 18.84 16.24Q19.27 14.44 18.56 12.7L18.42 12.47Q18.23 12 17.67 11.2ZM14.48 17.48Q13.97 17.95 13.41 18.09Q12.61 18.38 11.77 18.09Q11.06 17.86 10.5 17.3Q11.34 17.06 11.88 16.5Q12.42 15.94 12.61 15.23Q12.75 14.67 12.47 13.64L12.33 12.98Q12.14 11.86 12.52 10.92Q12.84 11.67 13.12 12Q13.41 12.33 14.02 12.87Q14.62 13.41 14.86 13.73Q15.23 14.2 15.38 14.81Q15.42 15 15.42 15.23Q15.47 15.84 15.21 16.48Q14.95 17.11 14.48 17.48Z';

/** One line of text. Letters our font doesn't have (a town can be named in any script) come from the phone's own. */
function line(
  provider: SkTypefaceFontProvider,
  text: string,
  { font, size, color, spacing = 0 }: { font: keyof typeof fonts; size: number; color: string; spacing?: number },
) {
  const paragraph = Skia.ParagraphBuilder.Make({ maxLines: 1, ellipsis: '…' }, provider)
    .pushStyle({ color: Skia.Color(color), fontFamilies: [fonts[font]], fontSize: size, letterSpacing: spacing * size })
    .addText(text)
    .pop()
    .build();
  paragraph.layout(10_000);
  // Rounded up: laid out at exactly its own width, the last letter can still be cut.
  const width = Math.ceil(paragraph.getLongestLine()) + 1;
  return {
    width,
    /** `y` is the baseline; past `room` the text ends in "…". */
    draw(canvas: SkCanvas, x: number, y: number, room = Infinity) {
      paragraph.layout(Math.min(width, room));
      paragraph.paint(canvas, x, y - paragraph.getLineMetrics()[0].baseline);
    },
  };
}

function drawTown(canvas: SkCanvas, day: Day) {
  const { scale, x, y } = frameTown(day);
  const { draw } = pen(canvas);
  const inTown = (paint: () => void) => {
    canvas.save();
    canvas.translate(x, y);
    canvas.scale(scale, scale);
    paint();
    canvas.restore();
  };
  const at = (lotX: number, lotY: number, picture: SkPicture) => {
    const [ox, oy] = project(lotX * TILE, lotY * TILE, 0);
    canvas.save();
    canvas.translate(ox, oy);
    canvas.drawPicture(picture);
    canvas.restore();
  };
  const { paths, objects } = townObjects(day.placed);

  inTown(() => {
    const forest = townForest([day.bounds]);
    for (const f of forest.floor) draw(f.path, f.color);
    draw(forest.clearing, CLEARING);
    if (forest.sheet) canvas.drawAtlas(forest.sheet, forest.sprites, forest.transforms, Skia.Paint());
    const ground = buildGround(day.bounds);
    draw(ground.a, GRASS_A);
    draw(ground.b, GRASS_B);
    // A town has hundreds of path tiles in a few shapes: each shape is parsed once.
    const tiles = new Map<Shape[], SkPicture>();
    for (const p of paths) {
      const known = tiles.get(p.shapes);
      const tile = known ?? createPicture((c) => p.shapes.forEach((s) => pen(c).draw(s.d, s.color)), TILE_BOX);
      if (!known) tiles.set(p.shapes, tile);
      at(p.x, p.y, tile);
    }
  });

  const mist = Skia.Paint();
  mist.setShader(
    Skia.Shader.MakeLinearGradient(
      vec(0, FADE.from),
      vec(0, FADE.to),
      [Skia.Color(colors.mint.soft), Skia.Color(`${colors.mint.soft}00`)],
      null,
      TileMode.Clamp,
    ),
  );
  canvas.drawRect(Skia.XYWHRect(0, 0, PICTURE.width, FADE.to), mist);

  // After the mist: a tall building at the back stays whole.
  inTown(() => objects.forEach((o) => at(o.x, o.y, itemMapArt(o.itemId, o.piece).picture)));
}

/** A recording needs its bounds: a tile lies on both sides of its 0,0. */
const TILE_BOX = Skia.XYWHRect(-2 * TILE, -TILE, 4 * TILE, 3 * TILE);

/**
 * The picture of a day, PICTURE.width × PICTURE.height. Everything it shows comes in
 * through `day`; `provider` holds our fonts under their names in `fonts`.
 */
export function drawDay(day: Day, provider: SkTypefaceFontProvider): SkPicture {
  return createPicture((canvas) => {
    const { draw, paint } = pen(canvas);
    const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
      paint.setColor(Skia.Color(color));
      canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(x, y, w, h), r, r), paint);
    };
    canvas.clipRect(Skia.XYWHRect(0, 0, PICTURE.width, PICTURE.height), 1, true);
    box(0, 0, PICTURE.width, PICTURE.height, 0, colors.mint.soft);
    drawTown(canvas, day);

    const texts = dayTexts(day);
    const name = (size: number) => line(provider, day.town, { font: 'strong', size, color: colors.ink.DEFAULT });
    name(fitSize(51, name(51).width, ROOM, 39)).draw(canvas, SIDE, NAME_Y, ROOM);

    const unit = line(provider, 'steps today', { font: 'semi', size: 54, color: colors.ink.soft });
    const count = (size: number) =>
      line(provider, texts.steps, { font: 'heavy', size, color: colors.ink.DEFAULT, spacing: -0.035 });
    const steps = count(fitSize(186, count(186).width, ROOM - 27 - unit.width));
    steps.draw(canvas, SIDE, STEPS_Y);
    unit.draw(canvas, SIDE + steps.width + 27, STEPS_Y);

    const chip = (x: number, text: string, color: string, icon: () => void) => {
      const label = line(provider, text, { font: 'strong', size: 39, color: colors.ink.DEFAULT });
      const width = CHIP.pad * 2 + CHIP.icon + 9 + label.width;
      box(x, CHIP.top, width, CHIP.height, CHIP.height / 2, color);
      canvas.save();
      canvas.translate(x + CHIP.pad - 6, CHIP.top + (CHIP.height - CHIP.icon) / 2);
      canvas.scale(CHIP.icon / 24, CHIP.icon / 24);
      icon();
      canvas.restore();
      label.draw(canvas, x + CHIP.pad + CHIP.icon + 9, CHIP.top + 54);
      return x + width + CHIP.gap;
    };
    const next = chip(SIDE, 'Goal reached', colors.card, () => {
      const stroke = paint.copy();
      stroke.setStyle(PaintStyle.Stroke);
      stroke.setStrokeWidth(2);
      stroke.setStrokeCap(StrokeCap.Round);
      stroke.setStrokeJoin(StrokeJoin.Round);
      stroke.setColor(Skia.Color(colors.primary.dark));
      const check = Skia.Path.MakeFromSVGString(CHECK);
      if (check) canvas.drawPath(check, stroke);
    });
    if (texts.streak) chip(next, texts.streak, colors.accent.soft, () => draw(FIRE, colors.accent.DEFAULT));

    // Taller than what shows: only its top corners are round.
    box(0, FOOTER.top, PICTURE.width, PICTURE.height - FOOTER.top + FOOTER.radius, FOOTER.radius, colors.card);
    line(provider, 'Stridewood', { font: 'heavy', size: 57, color: colors.pine.ink, spacing: -0.03 }).draw(canvas, SIDE, 1297);
    const tagline = line(provider, 'Build your town, one step at a time.', { font: 'semi', size: 33, color: colors.ink.soft });
    tagline.draw(canvas, PICTURE.width - SIDE - tagline.width, 1290);
  }, Skia.XYWHRect(0, 0, PICTURE.width, PICTURE.height));
}
