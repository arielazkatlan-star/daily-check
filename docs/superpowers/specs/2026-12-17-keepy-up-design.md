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

## Visual style v2: realistic (owner's choice after v1 looked bad)

The owner rejected the flat cartoon look and picked "Realistic" over "Bright
cartoon" and "Clean minimal". Gameplay does not change.

- Ball: drawn as a real sphere. Panel patterns (truncated icosahedron, gores,
  seams) are rotated in 3D and projected, then lit from the floodlights
  (diffuse falloff, specular highlight, grass bounce light).
- Leg: side view of a real juggling pose — boot, shin in a long sock, bent
  knee, thigh into shorts, hip off screen to the left. Cylindrical shading.
- Boot: modern football boot profile with soleplate, studs, collar, tongue
  and laces, lit from above. No brand marks.
- Fields: night stadium under floodlights is the free default (old saves on
  the park move to it); park, street court, beach, rooftop and snow are
  repainted in the same lit, atmospheric style.
- Interface: broadcast-style condensed type (Saira Condensed + Saira),
  dark translucent panels, white primary buttons, gold only for coins and
  stars.

## v3: a whole player (2026-12-17)

**Why:** the user saw the close-up leg and said it isn't what they asked for: they want a player on the
pitch, the ability to control his leg, and a ball — like the original game. They asked us to just build
it ("not that difficult … do it better"), so no more questions.

**Approaches considered**
- *Whole player, body follows the foot (chosen).* The camera pulls back to show a full footballer side on.
  You drag his foot; hip, knee and ankle bend to follow (two-bone IK). When the foot goes past what the
  leg can reach, or too close to his body, he hops along to keep the ball in front of him, so the whole
  field stays playable and levels with targets and blocks still work.
- *Whole player standing still.* Simpler, but the foot could only reach a small half circle in front of
  him and any ball that drifts sideways is lost. Levels spread across the field would break.
- *Close-up leg (v2).* Rejected by the user.

**Decisions (our calls)**
- Player about 600 units tall in the 1000-unit field, standing on the ground at 940; ball sizes unchanged,
  so the ball is a little bigger than his head, as in real life.
- The ball bounces off his foot, thigh, chest and head. (The shin was tried and dropped: a ball this size
  resting on the boot always touched it and got flung sideways; a ball overlapping the shin reads as nearer
  the camera.) Every clean touch counts as a juggle. A
  header, a knee up and a chest touch are also small tricks (+2, +1, +2). Only a lifting foot or leg gives
  the extra "pop"; the head and chest just bounce, so nothing juggles by itself.
- The body keeps the ball in front: the foot stays far enough ahead of the hip that the knee never sits
  over the ball's path.
- Kits now include a shirt (and stripes or hoops for some), so the shop shows the whole player.
- Controls, levels, coins, missions and saves stay as they are.
- He turns round when you drag his foot past him, so the whole field is usable on a narrow phone screen.
- Targets and blocks are drawn in front of him so they are never hidden.

## v4: the player faces you (2026-12-17)

**Why:** the user liked the whole player but wants the camera in front of him ("like the player is in
front of you"), the game a little harder, and better physics.

**Decisions (our calls)**
- Front view: the player faces the camera, centred; the ball moves in a plane about 45 cm in front of
  him. Legs are solved in 3D (knee bends toward the camera) and drawn projected, so a raised thigh
  foreshortens like a real one.
- Two-footed: the foot on the ball's side juggles (his right foot on your left, his left foot on your
  right). Feet switch when you push the foot across his middle; he hops sideways only past either foot's reach.
- The foot reaches from the grass up to just above knee height, as a real juggling foot does.
- The ball bounces off the boot, the raised knee and the top of the head (from above only, since it is in
  front of him).
- Physics: spin-aware friction at every contact (a hollow ball, so spin and roll trade off properly),
  the Magnus effect (spin curves the ball), and air drag that grows with speed. Moving the foot sideways
  tilts the boot the same way, so the ball goes where you move.
- A little harder: narrower boot contact (80 wide, was 102), gravity 2750 (was 2600), softer foot bounce
  (0.5, was 0.55), and the minimum "pop" is smaller (900, was 1000) and needs a deliberate upward kick.
- Everything else (levels, shop, missions, saves) stays.

**Fixes after playing it (2026-12-17):** the user said the physics and the knee felt weird.
- Only the boot meets the ball. From the front his raised knee sits right above the boot, so it caught
  most falling balls about 200 px above the foot and threw them sideways; the waiting ball also landed on
  his head. The ball's plane is in front of him, so neither should touch it: knee and head touches (and
  their tricks) are gone.
- The thigh never rises past level: the foot comes forward earlier in the lift and its top is 745 (was 730).
  The knee bends straight toward you instead of out to the side, nearer parts are drawn a little bigger,
  and the knee has no outline.
- He no longer shuffles while the foot reaches across his middle before switching feet.
- The home-screen demo misjudged where the ball would land (wrong sign in the fall time).

## v5: a realistic ball, and feet switch when you ask (2026-12-18)

**Why:** the user wants the ball physics to feel more realistic, and found the automatic foot switching
weird: "i want the leg to switch only if i press it or smth". Approved as proposed ("do it").

**Ball (real physics, no hidden helpers)**
- Gravity at the real value for his size: he is about 614 units tall (1.8 m), so 9.81 m/s² is about 3350 units/s² (was 2750).
- No guaranteed pop: a soft touch gives a soft bounce; only restitution and the boot's speed decide the kick.
- No fixed sideways push from where the ball lands on the boot. The top of the boot is rounded like an
  instep instead, so a ball landing near the toe or heel glances off that way by itself.
- Speed caps raised to real kicking speeds, so a faster swipe kicks harder.
- Air drag and Magnus curve keep their real-football values.
- The ball squashes a little at each touch and its spin is easier to see.
- Screen edges still bounce the ball back, more softly, so it can't leave the screen.
- Accepted: this makes the game harder.

**Switching feet**
- Feet change only on request: a round switch button in the bottom corner, a tap with a second finger
  anywhere while the first drags, or the space bar on a computer.
- Otherwise the same foot keeps juggling wherever you drag it; he steps sideways to follow, even across his body.
- On a switch, the other foot rises from the grass to the finger, and the old one goes back down.
- Only the home-screen demo switches by itself (when the ball comes down on his other side).

**Approaches considered**
- Switching: (a) button + second-finger tap + space bar, picked: a deliberate press, works one-handed on a
  phone and on a computer; (b) tap on the resting foot: hard to hit while juggling; (c) keep automatic with a
  wider margin: still switches when you don't mean it, which is the complaint.
- Physics: (a) real-world constants and remove the assists, picked: it is what "realistic" means;
  (b) retune the current assists: keeps the parts that feel fake.
