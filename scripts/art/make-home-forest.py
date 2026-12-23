"""Home's hero with pine ridges where the office towers were.

Reads assets/beaver-long-stride-city-card-clean.svg and writes
assets/beaver-long-stride-forest-card.svg: only the far skyline changes, the
houses, park, promenade and beaver are copied as they are.
"""
import random
import re
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[2] / 'assets'
SRC = ASSETS / 'beaver-long-stride-city-card-clean.svg'
OUT = ASSETS / 'beaver-long-stride-forest-card.svg'

# The hero's colours are a little dustier than the app's, so the pines are too.
FAR, MID, NEAR = '#c0e4d6', '#9dd2bd', '#79bda2'
LEFT, RIGHT, FOOT = -405, 1665, 760
# Above CARD_TOP the card is narrower (see its `card-outline` clip): trees past these ends stay below it.
CARD_TOP, POP_LEFT, POP_RIGHT = 524, -254, 1508
TIERS = 4


def pine(x, top, foot, half):
    h = foot - top
    right, left = [], []
    for i in range(1, TIERS + 1):
        y = top + h * i / TIERS
        w = half * (0.3 + 0.7 * i / TIERS)
        right += [(x + w, y), (x + w * 0.5, y - h * 0.04)]
        left = [(x - w * 0.5, y - h * 0.04), (x - w, y)] + left
    return 'M' + 'L'.join(f'{round(a)} {round(b)}' for a, b in [(x, top), *right, *left]) + 'z'


def row(seed, color, gap, ridge, height, half):
    """Trees from edge to edge; `ridge` = where they stand, `height` = shortest and tallest."""
    rnd = random.Random(seed)
    d = [f'M{LEFT} {ridge}H{RIGHT}V{FOOT}H{LEFT}z']
    x = LEFT
    while x < RIGHT:
        at = x + rnd.uniform(-0.3, 0.3) * gap
        size = rnd.random()
        h = height[0] + (height[1] - height[0]) * size
        w = half * (0.8 + 0.35 * size)
        top = ridge - h
        # Ease down to the card's shoulders instead of being cut off by them.
        inside = min(at - w - POP_LEFT, POP_RIGHT - at - w)
        top = max(top, CARD_TOP + 8 - max(0, inside) * 1.1)
        if ridge - top > 30:
            d.append(pine(at, top, ridge + 12, w))
        x += gap
    return f'<path d="{"".join(d)}" fill="{color}"/>'


svg = SRC.read_text(encoding='utf-8')
start = svg.index('<g id="neighborhood-extensions">')
end = svg.index('<g id="promenade">')
town = svg[start:end]
# The skyline: its silhouettes, then the two towers with their windows.
for colour in ('#b5d4ce', '#a8cbc5', '#89b8b5', '#acceca', '#a7c9c3', '#8eb4af', '#b0cdc3', '#a9c7bf'):
    town, n = re.subn(rf'<(?:path|rect)[^>]*fill="{colour}"[^>]*/>\s*', '', town)
    assert n, f'no shape in {colour}: did the artwork change?'
pines = (
    '<g id="pine-ridges">'
    + row(3, FAR, 62, 600, (120, 215), 40)
    + row(8, MID, 84, 640, (120, 200), 50)
    + row(5, NEAR, 118, 690, (110, 175), 56)
    + '</g>'
)
svg = svg[:start] + pines + town + svg[end:]
svg = svg.replace('along a city promenade', 'past a town at the edge of a pine forest')
OUT.write_text(svg, encoding='utf-8', newline='\n')
print(f'{OUT.name}: {OUT.stat().st_size:,} bytes (was {SRC.stat().st_size:,})')
