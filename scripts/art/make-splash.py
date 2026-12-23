"""Draws the launch splash image: assets/splash-icon.png.

The word "Stridewood" on transparency, centred in a square. Android 12+ crops the splash
image to a circle 192 dp across, so the name spans the whole square and app.json's
`imageWidth` (176) keeps it inside that circle.

The font is the ExtraBold the app loads (@expo-google-fonts/plus-jakarta-sans), and the
colour is `pine.ink` in src/theme/tokens.json.

Run from the project root:  python scripts/art/make-splash.py
Needs Pillow. Re-running it writes the same file. The splash is native: a change shows
only in a new build, never in Expo Go.
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONT = ROOT / "node_modules/@expo-google-fonts/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf"
TOKENS = ROOT / "src/theme/tokens.json"
OUT = ROOT / "assets/splash-icon.png"

NAME = "Stridewood"
SIZE = 1024
SUPERSAMPLE = 2
TRACKING = -0.03  # in ems, like the tight headings in the app


def main() -> None:
    ink = json.loads(TOKENS.read_text(encoding="utf-8"))["colors"]["pine"]["ink"]
    width = SIZE * SUPERSAMPLE

    # Measure at a known size, then pick the size that spans the square.
    em = 1000
    probe = ImageFont.truetype(str(FONT), em)
    font = ImageFont.truetype(str(FONT), int(em * width / ink_box(probe, em)[2]))
    left, top, right, bottom = ink_box(font, font.size)

    mask = Image.new("L", (width, width), 0)
    draw = ImageDraw.Draw(mask)
    x = (width - (right - left)) / 2 - left
    y = (width - (bottom - top)) / 2 - top
    for letter, dx in letters(font, font.size):
        draw.text((x + dx, y), letter, font=font, fill=255)
    mask = mask.resize((SIZE, SIZE), Image.LANCZOS)

    image = Image.new("RGBA", (SIZE, SIZE), ink)
    image.putalpha(mask)
    image.save(OUT, optimize=True)
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size} bytes")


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
