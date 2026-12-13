# Lantern Pier — a fishing day

[![make.fun bounty](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/kongkong070/best-fishing-game-20261213-1200/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/kongkong070/best-fishing-game-20261213-1200/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)

A complete, original, offline fishing game for the desktop browser. You fish
one day on a little harbour pier, from dawn gold to the hour the lanterns are
lit, over a cross-section bay where every fish below the surface is visible.

## How it plays

- **Cast** — hold SPACE or the mouse to charge cast power (a landing ring
  shows where the bobber will fall), release to throw. The hook sinks to the
  depth your bait fishes.
- **Strike** — fish circle the bait and nibble; when the bobber dives and the
  "!" pops, press again. Strike in the first instant for a *perfect strike*
  head start; strike at a nibble and you scare it off.
- **Play the fish** — hold to reel, release to give line. Keep the tension
  needle in the green band: too hard and the line snaps, too slack and the
  hook shakes free. Fish surge sideways — lean with **A / D** against the
  surge to bleed off tension.
- **Counted catches** — every landed fish is counted ("Catch #N"), weighed,
  valued, and written into the catch log with its species, best weight and
  coin value.
- **Log & shop (L)** — sell the basket, buy four baits (Bread Crumb, Garden
  Worm, Pink Shrimp, Glow Moth — deeper and rarer fish as you go) and three
  rods (Willow Twig, Bamboo Rod, Lantern Rod), and chase six quests.
- **The day** — the clock runs 06:20 → 19:00; sky, sun, lighthouse beam and
  pier lantern all follow it, and dusk fish bite better. At lantern-light the
  day-end ledger shows exactly what the day was worth.

Twelve invented species live in the bay — Ember Guppy, Moon Minnow, Coral
Perch, Glass Darter, Harbour Mullet, Honey Bream, Reed Pikelet, Lantern
Catfish (its whiskers glow), Velvet Eel, Paper Koi, Old Bell Sturgeon and
the Aurora Trout — each with its own depth, rarity, fight and price.

Sound is fully procedural WebAudio (splashes, nibbles, reel ticks, strain,
catch fanfares, harbour ambience); **M** mutes. No network requests, no
libraries, no build step.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Or serve `game/` with any static file server. `main.ts` is the entry
program: it copies `game/` and `screenshots/` to the output directory and
writes `dossier.json` with the vendored make.fun library.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are real renders of the game staged with
`?shot=start|hook|catch|shop&seed=7` (see `shots.json`).

## License

MIT — see [LICENSE](LICENSE).
