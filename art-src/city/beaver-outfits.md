# Outfits for the town's beavers (for later)

**Status:** designed, not built. The beavers on the City tab wear nothing for now (the owner's choice, 2026-12-30, while working on #354). There is no GitHub issue for this yet.

**The idea:** beavers wear different hats and scarves, so a town looks like it's full of different neighbours. Some wear only a hat, some only a scarf, some both, and some nothing.

![All 16 outfits](beaver-outfits.svg)

The drawing has one column per outfit, numbered from the left. Rows: standing, walking to the front, walking to the back.

| # | Hat | Scarf |
|---|---|---|
| 1 | – | Orange |
| 2 | Red beanie | Red and white stripes |
| 3 | Straw hat, blue band | – |
| 4 | – | Blue and white stripes |
| 5 | Green cap | – |
| 6 | Purple beret | Yellow |
| 7 | Yellow hard hat | – |
| 8 | – | Red with white dots |
| 9 | Teal beanie | – |
| 10 | Pink flower | Green |
| 11 | Navy cap | Yellow with orange dots |
| 12 | Straw hat, red band | Pink |
| 13 | – | Purple and yellow stripes |
| 14 | Yellow beanie | Blue |
| 15 | Red beret | – |
| 16 | White flower | Teal with white dots |

## When we build it

- **Same beaver, same outfit.** Choose it from the beaver's `id` (`logic/residents.ts`), never with a random number at start. Otherwise a beaver changes clothes each time the app opens.
- **Drawing:** `components/city/beaverSheet.ts` holds the 13 pictures of the plain beaver in one image. Give each outfit a row of its own there. A stamp's outfit then only changes the row it's taken from, so it adds no draw calls.
- **Room for hats:** a picture there has just enough room for a beaver without a hat. The room above the head has to grow, and straw hats are wide.
- **Left and right:** the drawing only has beavers walking to the right. An `Atlas` can't mirror a stamp, so the ones walking to the left need pictures too, as now.
- **Memory:** 16 outfits and the plain beaver are 17 × 13 = 221 pictures. Draw only the outfits a town uses, or make the pictures smaller, if that gets too big.
- **Colours** in the drawing are fixed values. In the app they belong in `src/theme/tokens.json`.
- **Check** the frame time while panning a full town again (PR #415 has the numbers and how they were measured), and how the outfits look at 20 dp.

## Still to decide

- How many beavers wear nothing.
- Whether an outfit means something, such as scarves in winter or a hat as a reward, or is only for looks.
