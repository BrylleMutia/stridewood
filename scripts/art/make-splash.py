"""Draws the launch splash images: assets/splash-icon.png and splash-icon-dark.png.

The word "Stridewood" on transparency, centred in a square. Android 12+ crops the splash
image to a circle 192 dp across, so the name spans the whole square and app.json's
`imageWidth` (176) keeps it inside that circle.

The font is the ExtraBold the app loads (@expo-google-fonts/plus-jakarta-sans), and the
colour is `pine.ink` in src/theme/tokens.json.

The dark one is for phones in dark mode, where Android may turn the mint behind it dark
green (AGENTS.md §5 "Dark mode"). It adds an outline in `mint`, which can't be seen on the
mint splash and keeps the name readable on the dark one. It is the finished Android picture,
288 dp at 4 px per dp, which plugins/withDarkSplash.js copies into the build as it is.

Run from the project root:  python scripts/art/make-splash.py
Needs Pillow. Re-running it writes the same files. The splash is native: a change shows
only in a new build, never in Expo Go.
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONT = ROOT / "node_modules/@expo-google-fonts/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf"
TOKENS = ROOT / "src/theme/tokens.json"
OUT = ROOT / "assets/splash-icon.png"
OUT_DARK = ROOT / "assets/splash-icon-dark.png"

NAME = "Stridewood"
SIZE = 1024
SUPERSAMPLE = 2
TRACKING = -0.03  # in ems, like the tight headings in the app
WIDTH_DP = 176  # app.json's `imageWidth`
CANVAS_DP = 288  # Android's size for a splash picture
OUTLINE_DP = 4


def main() -> None:
    colors = json.loads(TOKENS.read_text(encoding="utf-8"))["colors"]
    ink, mint = colors["pine"]["ink"], colors["mint"]["DEFAULT"]

    image = Image.new("RGBA", (SIZE, SIZE), ink)
    image.putalpha(name_masks(SIZE)[0])
    save(image, OUT)

    name, outline = name_masks(WIDTH_DP * 4, OUTLINE_DP * 4)
    corner = (CANVAS_DP - WIDTH_DP) * 4 // 2
    # Mint under the transparent pixels too: scaling mixes them in, and black would leave a grey edge.
    image = Image.new("RGBA", (CANVAS_DP * 4, CANVAS_DP * 4), mint + "00")
    square = Image.new("RGB", name.size, mint)
    square.paste(ink, mask=name)
    square.putalpha(outline)
    image.paste(square, (corner, corner))
    save(image, OUT_DARK)


def name_masks(size: int, outline: int = 0) -> tuple[Image.Image, Image.Image]:
    """The name, and the name with its outline. Together they span a square of that size."""
    width = size * SUPERSAMPLE
    outline *= SUPERSAMPLE

    # Measure at a known size, then pick the size that spans the square.
    em = 1000
    probe = ImageFont.truetype(str(FONT), em)
    font = ImageFont.truetype(str(FONT), int(em * (width - 2 * outline) / ink_box(probe, em)[2]))
    left, top, right, bottom = ink_box(font, font.size)
    x = (width - (right - left)) / 2 - left
    y = (width - (bottom - top)) / 2 - top

    def draw(stroke: int) -> Image.Image:
        mask = Image.new("L", (width, width), 0)
        pen = ImageDraw.Draw(mask)
        for letter, dx in letters(font, font.size):
            pen.text((x + dx, y), letter, font=font, fill=255, stroke_width=stroke)
        if stroke:
            # Closes the specks the outline leaves inside the o's and d's.
            mask = mask.filter(ImageFilter.MaxFilter(13)).filter(ImageFilter.MinFilter(13))
        return mask.resize((size, size), Image.LANCZOS)

    return draw(0), draw(outline)


def save(image: Image.Image, path: Path) -> None:
    image.save(path, optimize=True)
    print(f"{path.relative_to(ROOT)}: {path.stat().st_size} bytes")


def letters(font: ImageFont.FreeTypeFont, size: float) -> list[tuple[str, float]]:
    """Each letter with its x offset, kerned and tracked."""
    return [(c, font.getlength(NAME[: i + 1]) - font.getlength(c) + i * TRACKING * size) for i, c in enumerate(NAME)]


def ink_box(font: ImageFont.FreeTypeFont, size: float) -> tuple[float, float, float, float]:
    """The box the drawn name fills, from the text origin."""
    boxes = [(dx, font.getbbox(c)) for c, dx in letters(font, size)]
    return (
        min(dx + b[0] for dx, b in boxes),
        min(b[1] for _, b in boxes),
        max(dx + b[2] for dx, b in boxes),
        max(b[3] for _, b in boxes),
    )


if __name__ == "__main__":
    main()
