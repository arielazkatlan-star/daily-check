# Keepy Up — design

## Intent

The owner plays a soccer juggling game (The Real Juggle: Soccer) that is
full of ads. They want their own version that plays the same way, with no
ads, that they can open on their phone. "As close as you can" on mechanics.

It is an original game: own name, own drawings, own levels. Only the kind
of gameplay is shared. No copied art, characters, names, levels or look.

## Goals

- Juggling that feels physical: you drag to move a foot, the ball falls with
  gravity and bounces off the foot. The run ends when the ball hits the ground.
- Endless mode: count touches, keep a best score.
- Tricks: around the world (foot circles the ball between touches), double
  around the world, sky kick (ball leaves the top of the screen), plus a
  streak multiplier.
- Levels mode with objectives: juggle N times, hit targets, break blocks,
  do tricks. Stars per level and coin rewards.
- Coins and a shop: balls (some play differently), shoes, kits, backgrounds.
- Daily missions with coin rewards.
- Progress saved on the device. Sound and vibration with toggles.

## Non-goals

- Ads, purchases, accounts, online leaderboards.
- Real player names, real club or brand logos.

## Anti-goals

- Controls that feel floaty or random. If juggling isn't fun, the rest
  doesn't matter.
- Anything that needs a network connection to play.

## Constraints

- One HTML file, plain JS + canvas, no libraries, no build step.
- Must work with touch (portrait phone) and mouse; held finger must not hide
  the foot or the ball.
- Published as a private claude.ai page; also saved in this repo at
  `keepy-up/index.html`.

## Approaches

1. **Single-file canvas game, hand-written physics (picked).** Small, works
   offline, nothing to load, easy to change later.
2. Physics library (e.g. Matter.js) from a CDN. More realistic stacking, but
   we only have one ball and one foot; the library adds weight and makes the
   kick feel harder to tune.
3. Game engine (Phaser). Far more than needed for one screen.

Picked 1: the feel depends on tuning one ball-vs-foot collision, which is
easiest to control by hand.

## Decisions (builder's calls)

- Relative drag: the foot moves by how far the finger moves, so the finger can
  be anywhere on screen and never covers the action. Mouse: foot follows the
  pointer directly.
- Foot is a capsule (rounded shoe) at the end of a drawn leg from the bottom
  edge; it tilts slightly with sideways speed. Collision uses the capsule
  normal, foot velocity, restitution, and a small upward assist so a gentle
  lift keeps the ball going.
- Touches only count after a short cooldown so one contact can't count twice.
- Side walls bounce the ball; no ceiling (an arrow shows the ball when it is
  above the screen).
- Coins per run = touches + trick bonuses (levels pay a fixed reward on first
  clear and per new star).
- 30 handcrafted levels built from four objective types.
- Ball variants: normal, beach (floaty, big), tennis (small, bouncy), heavy
  (falls fast), and cosmetic ones.
</content>
</invoke>
