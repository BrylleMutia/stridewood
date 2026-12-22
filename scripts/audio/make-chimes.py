"""Synthesise the game's sounds: the reveal chimes (assets/sounds/reveal-<rarity>.wav),
a foil card's shimmer on top of them (foil-shimmer.wav), the wrapper tear
(tear-grain-1..3.wav, tear-open.wav), the Legendary meter's pip tick in the pack
summary (pity-tick.wav), a foil's Wood paying out (payout-<rarity>.wav) and the
City's build sounds (build-place.wav, build-tile-1..3.wav).

Original sounds made from sine partials with simple envelopes (no samples, no
third-party audio). Each rarity is one step richer than the last:
  common     soft paper tick
  uncommon   two-note pluck
  rare       three-note bell
  epic       four-note arpeggio with a shimmer
  legendary  arpeggio into a held major chord with sparkles

The tear is granular: the app plays one short rip grain each time the tear line
moves on under the finger (three variants, rotated), so the sound follows the
drag's speed, and tear-open when the wrapper comes free.

Building in the City sounds physical, not musical: build-place is a wooden frame
landing (thud, knock, a small bounce, dust) with a quiet pluck under it as the
'done'; build-tile-1..3 are paving stones set into sand (a gritty slide, then a
hard tock) at rising pitches, played once for one path tile and as a quick ripple
for a line.

Run: python scripts/audio/make-chimes.py   (stdlib only; keep this file ASCII)
"""

import math
import os
import random
import struct
import wave

RATE = 22050
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "assets", "sounds")

C5, E5, G5, A5, C6, E6, G4 = 523.25, 659.25, 783.99, 880.0, 1046.5, 1318.5, 392.0


def buffer(seconds):
    return [0.0] * int(RATE * seconds)


def add_tone(buf, start, freq, amp, decay, partials=((1.0, 1.0),), attack=0.004):
    """A struck tone: fast attack, exponential decay. partials = (ratio, gain)."""
    s0 = int(start * RATE)
    length = int(min(len(buf) - s0, RATE * decay * 6))
    for n in range(max(0, length)):
        t = n / RATE
        env = min(1.0, t / attack) * math.exp(-t / decay)
        v = 0.0
        for ratio, gain in partials:
            v += gain * math.sin(2 * math.pi * freq * ratio * t)
        buf[s0 + n] += amp * env * v


def add_swell(buf, start, freq, amp, rise, hold, fall):
    """A held tone that swells in and fades out (the legendary chord)."""
    s0 = int(start * RATE)
    total = rise + hold + fall
    for n in range(int(min(len(buf) - s0, RATE * total))):
        t = n / RATE
        if t < rise:
            env = math.sin(0.5 * math.pi * t / rise)
        elif t < rise + hold:
            env = 1.0
        else:
            env = math.cos(0.5 * math.pi * (t - rise - hold) / fall)
        # A slow, gentle vibrato keeps the chord alive.
        vib = 1 + 0.002 * math.sin(2 * math.pi * 5 * t)
        v = math.sin(2 * math.pi * freq * vib * t) + 0.25 * math.sin(4 * math.pi * freq * t)
        buf[s0 + n] += amp * env * v


def add_noise(buf, start, amp, decay, seed):
    """A soft, lowpassed noise burst (paper)."""
    rnd = random.Random(seed)
    s0 = int(start * RATE)
    prev = 0.0
    for n in range(int(min(len(buf) - s0, RATE * decay * 6))):
        t = n / RATE
        prev = prev * 0.6 + (rnd.random() * 2 - 1) * 0.4
        buf[s0 + n] += amp * math.exp(-t / decay) * prev


def add_crackle(buf, start, length, density, amp, bright, seed, decay_share=0.35):
    """Paper fibres giving way: random tiny impulses over a faint noise bed,
    smoothed by a one-pole lowpass (bright: 0 dull .. 1 crisp)."""
    rnd = random.Random(seed)
    s0 = int(start * RATE)
    prev = 0.0
    for n in range(int(min(len(buf) - s0, RATE * length))):
        t = n / RATE
        env = min(1.0, t / 0.003) * math.exp(-t / (length * decay_share))
        x = (rnd.random() * 2 - 1) * 0.45
        if rnd.random() < density:
            x += (rnd.random() * 2 - 1) * 1.1
        prev = prev * (1 - bright) + x * bright
        buf[s0 + n] += amp * env * prev


def add_sparkles(buf, start, span, count, amp, seed):
    rnd = random.Random(seed)
    for _ in range(count):
        at = start + rnd.random() * span
        f = 2200 + rnd.random() * 2200
        add_tone(buf, at, f, amp * (0.5 + rnd.random() * 0.5), 0.05)


BELL = ((1.0, 1.0), (2.0, 0.35), (3.01, 0.12), (4.2, 0.05))
PLUCK = ((1.0, 1.0), (2.0, 0.2))
GLASS = ((1.0, 1.0), (2.76, 0.18), (5.4, 0.05))


def common():
    b = buffer(0.25)
    add_noise(b, 0.0, 0.5, 0.018, seed=1)
    add_tone(b, 0.004, 1320, 0.25, 0.035)
    return b


def uncommon():
    b = buffer(0.7)
    add_tone(b, 0.0, E5, 0.6, 0.16, PLUCK)
    add_tone(b, 0.09, A5, 0.6, 0.2, PLUCK)
    return b


def rare():
    b = buffer(1.1)
    for i, f in enumerate((C5, E5, G5)):
        add_tone(b, i * 0.08, f, 0.5, 0.28, BELL)
    return b


def epic():
    b = buffer(1.4)
    for i, f in enumerate((C5, E5, G5, C6)):
        add_tone(b, i * 0.065, f, 0.45, 0.32, BELL)
    add_sparkles(b, 0.2, 0.7, 10, 0.12, seed=4)
    return b


def legendary():
    b = buffer(1.9)
    for i, f in enumerate((G4, C5, E5, G5, C6)):
        add_tone(b, i * 0.055, f, 0.42, 0.3, BELL)
    for f in (C5, E5, G5, C6):
        add_swell(b, 0.25, f, 0.13, rise=0.25, hold=0.55, fall=0.75)
    add_tone(b, 0.3, E6, 0.18, 0.5, BELL)
    add_sparkles(b, 0.3, 1.1, 22, 0.1, seed=5)
    return b


def foil_shimmer():
    """A foil card's own beat, played over its rarity's chime: a quick glassy run up
    the C major pentatonic, each note beating against a slightly sharp twin (light
    sliding over foil), into fine sparkles. It stays above ~1 kHz, clear of the
    chimes' body, and in their key, so it also sits on the held legendary chord."""
    b = buffer(0.95)
    run = (C6, 1174.7, E6, 1568.0, 1760.0, 2093.0)
    for i, f in enumerate(run):
        at = i * 0.042
        gain = 0.3 + 0.05 * i
        add_tone(b, at, f, gain, 0.11, GLASS, attack=0.003)
        add_tone(b, at, f * 1.006, gain * 0.6, 0.11, GLASS, attack=0.003)
    add_tone(b, 0.27, 2637.0, 0.22, 0.2, GLASS)
    add_sparkles(b, 0.16, 0.5, 14, 0.13, seed=31)
    return b


# One rip grain: ~60 ms of crackle. Variants differ in seed, length and brightness
# so a fast tear doesn't repeat one identical click.
def tear_grain(seed, length, bright):
    def make():
        b = buffer(length + 0.01)
        add_crackle(b, 0.0, length, 0.22, 1.0, bright, seed)
        return b
    return make


def tear_open():
    """The wrapper comes free: a last bright rip, a paper pop, a soft low thump."""
    b = buffer(0.3)
    add_crackle(b, 0.0, 0.11, 0.14, 0.8, 0.75, seed=21, decay_share=0.5)
    add_noise(b, 0.085, 0.9, 0.012, seed=22)
    # 160 Hz, not lower: phone speakers barely play anything under ~150 Hz.
    add_tone(b, 0.085, 160.0, 0.5, 0.06, attack=0.002)
    return b


def pity_tick():
    """One pip of the Legendary meter filling: a short, soft wooden blip, well
    under the common chime so a row of them stays in the background."""
    b = buffer(0.12)
    add_tone(b, 0.0, 1568.0, 0.5, 0.022, PLUCK, attack=0.002)
    add_tone(b, 0.0, 784.0, 0.25, 0.03, attack=0.002)
    return b


# A foil's Wood paying out like a slot machine: a coin tick per log, then an ending
# sized to the prize. All in the chimes' key (C major), since they follow one.
# One track per rarity: starting a sound holds the app's JS thread, too long for up
# to 14 ticks in a row. So the landing times live here too: keep them identical to
# src/logic/foilPayout.ts (its test reads these files and checks every tick).
FLIGHT_MS = 320
SPEED_UP = 2.2


def land_at(logs, length_ms):
    gaps = [SPEED_UP + (1 - SPEED_UP) * i / (logs - 2) for i in range(logs - 1)]
    unit = (length_ms - FLIGHT_MS) / sum(gaps)
    return [FLIGHT_MS + unit * sum(gaps[:i]) for i in range(logs)]


def mix(buf, start, samples, peak):
    """Adds a finished sound at its own peak level."""
    top = max(abs(v) for v in samples)
    s0 = int(start * RATE)
    for i, v in enumerate(samples):
        if s0 + i < len(buf):
            buf[s0 + i] += v / top * peak


COIN = ((1.0, 1.0), (1.51, 0.4), (2.76, 0.3), (5.4, 0.12))


def payout_tick(freq):
    """One log landing in the Wood pill: a small, bright coin clink."""
    b = buffer(0.13)
    add_tone(b, 0.0, freq, 0.5, 0.022, COIN, attack=0.001)
    add_tone(b, 0.0, freq * 1.007, 0.25, 0.028, attack=0.001)
    return b


def payout_ding():
    """A small prize is in: one clear counter bell."""
    b = buffer(0.55)
    add_tone(b, 0.0, 2093.0, 0.5, 0.12, GLASS, attack=0.002)
    add_tone(b, 0.0, C6, 0.3, 0.1, BELL, attack=0.002)
    return b


def payout_win():
    """A rare foil: two rising bells, the second ringing on."""
    b = buffer(0.95)
    add_tone(b, 0.0, G5, 0.45, 0.14, BELL)
    add_tone(b, 0.0, 1568.0, 0.25, 0.1, GLASS)
    add_tone(b, 0.12, C6, 0.55, 0.24, BELL)
    add_tone(b, 0.12, 2093.0, 0.3, 0.2, GLASS)
    add_sparkles(b, 0.16, 0.35, 6, 0.08, seed=71)
    return b


def payout_jackpot():
    """Epic and legendary: a machine's bell hammering between two notes while it
    climbs, then a bright chord with coins still falling."""
    b = buffer(1.7)
    for i in range(12):
        f = (C6, E6)[i % 2] * (1.5 if i >= 8 else 1.0)
        add_tone(b, i * 0.055, f, 0.32 + 0.012 * i, 0.07, BELL, attack=0.002)
    for f in (C5, G5, C6, E6, 1568.0):
        add_tone(b, 0.68, f, 0.3, 0.32, BELL)
    add_sparkles(b, 0.5, 0.85, 20, 0.12, seed=72)
    return b


def payout(logs, length_ms, ending, peak):
    """The whole payout: ticks rising through three pitches, then the ending as the
    last log lands."""
    def make():
        end = ending()
        b = [0.0] * (int(length_ms / 1000 * RATE) + len(end))
        times = land_at(logs, length_ms)
        for i, at in enumerate(times[:-1]):
            mix(b, at / 1000, payout_tick((E6, 1568.0, 2093.0)[i * 3 // logs]), 0.3)
        mix(b, times[-1] / 1000, end, peak)
        return b
    return make


# The build sounds are physical, not musical: an object landing is a contact
# transient (band-passed noise), the body's inharmonic modes each dying at its own
# rate, a low thump whose pitch drops as the weight lands, then grit settling.


def band_pass(xs, f, q):
    """RBJ band-pass biquad (constant peak gain)."""
    w = 2 * math.pi * f / RATE
    a = math.sin(w) / (2 * q)
    a0, a1, a2 = 1 + a, -2 * math.cos(w), 1 - a
    y1 = y2 = x1 = x2 = 0.0
    out = []
    for x in xs:
        y = (a * x - a * x2 - a1 * y1 - a2 * y2) / a0
        x2, x1, y2, y1 = x1, x, y1, y
        out.append(y)
    return out


def add_click(buf, start, amp, length, centre, q, seed):
    """Contact: a few ms of band-passed noise, the 'tk' of two surfaces meeting."""
    rnd = random.Random(seed)
    n = int(RATE * length)
    noise = [(rnd.random() * 2 - 1) * math.exp(-i / (n / 4)) for i in range(n)]
    s0 = int(start * RATE)
    for i, v in enumerate(band_pass(noise, centre, q)):
        if s0 + i < len(buf):
            buf[s0 + i] += amp * v * 3


def add_modes(buf, start, f0, amp, modes):
    """A struck body: inharmonic modes (ratio, gain, decay). Higher modes die
    faster, which is what makes wood or stone sound like a material, not a note."""
    s0 = int(start * RATE)
    longest = max(d for _, _, d in modes)
    for n in range(int(min(len(buf) - s0, RATE * longest * 6))):
        t = n / RATE
        v = 0.0
        for ratio, gain, decay in modes:
            v += gain * math.exp(-t / decay) * math.sin(2 * math.pi * f0 * ratio * t)
        buf[s0 + n] += amp * min(1.0, t / 0.0008) * v


def add_thump(buf, start, f_hi, f_lo, amp, decay):
    """Weight: a low knock whose pitch drops fast as it lands. f_lo stays at 150 Hz
    or above: phone speakers barely play anything lower."""
    s0 = int(start * RATE)
    phase = 0.0
    for n in range(int(min(len(buf) - s0, RATE * decay * 6))):
        t = n / RATE
        phase += 2 * math.pi * (f_lo + (f_hi - f_lo) * math.exp(-t / 0.012)) / RATE
        buf[s0 + n] += amp * min(1.0, t / 0.001) * math.exp(-t / decay) * math.sin(phase)


def add_grit(buf, start, length, count, amp, centre, seed):
    """Sparse grains, fading out: dust, sand or gravel shifting as something settles."""
    rnd = random.Random(seed)
    for k in range(count):
        at = start + rnd.random() * length
        fade = 1 - (at - start) / length
        add_click(buf, at, amp * fade * (0.4 + rnd.random() * 0.6), 0.004,
                  centre * (0.7 + rnd.random() * 0.6), 2.0, seed * 100 + k)


WOOD_MODES = ((1.0, 1.0, 0.055), (2.57, 0.5, 0.032), (4.18, 0.28, 0.018), (6.35, 0.12, 0.01))
STONE_MODES = ((1.0, 1.0, 0.016), (1.83, 0.6, 0.011), (2.97, 0.35, 0.007), (4.4, 0.15, 0.004))


def build_place():
    """A building set down: a wooden frame lands (contact, thud, knock), bounces
    once, dust settles; a quiet two-note pluck under it says 'done'."""
    b = buffer(0.42)
    add_click(b, 0.0, 0.5, 0.006, 2600, 0.9, seed=51)
    add_thump(b, 0.0, 240, 150, 0.9, 0.07)
    add_modes(b, 0.0, 300, 0.55, WOOD_MODES)
    add_click(b, 0.078, 0.22, 0.004, 3000, 1.0, seed=52)
    add_modes(b, 0.078, 318, 0.2, WOOD_MODES)
    add_thump(b, 0.078, 220, 150, 0.25, 0.04)
    add_grit(b, 0.03, 0.22, 14, 0.09, 3800, seed=53)
    add_tone(b, 0.11, G5, 0.07, 0.07, PLUCK)
    add_tone(b, 0.16, C6, 0.07, 0.09, PLUCK)
    return b


def build_tile(f0, seed):
    """One paving stone set into sand: a short gritty slide, then a hard 'tock'.
    The variants rise in pitch so a laid line ripples upwards."""
    def make():
        b = buffer(0.1)
        add_grit(b, 0.0, 0.022, 5, 0.12, 2400, seed)
        add_click(b, 0.022, 0.45, 0.003, 3200, 1.2, seed + 1)
        add_modes(b, 0.022, f0, 0.5, STONE_MODES)
        add_thump(b, 0.022, 380, 260, 0.35, 0.015)
        return b
    return make


# Peak level per file: commons stay quiet, the legendary is the loudest; the foil
# shimmer sits under the chime it plays over; the tear
# stays under the chimes so a fast rip never drowns out a reveal, and building
# stays under the reveals so a placement never sounds bigger than a pull.
SOUNDS = {
    "reveal-common": (common, 0.35),
    "reveal-uncommon": (uncommon, 0.55),
    "reveal-rare": (rare, 0.7),
    "reveal-epic": (epic, 0.8),
    "reveal-legendary": (legendary, 0.9),
    "foil-shimmer": (foil_shimmer, 0.5),
    "tear-grain-1": (tear_grain(11, 0.055, 0.55), 0.4),
    "tear-grain-2": (tear_grain(12, 0.065, 0.65), 0.4),
    "tear-grain-3": (tear_grain(13, 0.06, 0.45), 0.4),
    "tear-open": (tear_open, 0.6),
    "pity-tick": (pity_tick, 0.28),
    "payout-common": (payout(3, 500, payout_ding, 0.36), 0.36),
    "payout-uncommon": (payout(4, 600, payout_ding, 0.42), 0.42),
    "payout-rare": (payout(6, 800, payout_win, 0.55), 0.55),
    "payout-epic": (payout(9, 1200, payout_jackpot, 0.55), 0.55),
    "payout-legendary": (payout(14, 1800, payout_jackpot, 0.75), 0.75),
    "build-place": (build_place, 0.5),
    "build-tile-1": (build_tile(1350.0, 61), 0.32),
    "build-tile-2": (build_tile(1510.0, 63), 0.32),
    "build-tile-3": (build_tile(1700.0, 65), 0.32),
}


def write(name, samples, peak):
    top = max(1e-9, max(abs(v) for v in samples))
    # 3 ms fade-out so no file ends in a click.
    fade = int(RATE * 0.003)
    for i in range(fade):
        samples[-1 - i] *= i / fade
    frames = b"".join(struct.pack("<h", int(max(-1, min(1, v / top * peak)) * 32767)) for v in samples)
    path = os.path.join(OUT, "%s.wav" % name)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(frames)
    print("%s  %d bytes" % (os.path.normpath(path), os.path.getsize(path)))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, (make, peak) in SOUNDS.items():
        write(name, make(), peak)
