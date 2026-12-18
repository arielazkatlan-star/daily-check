# Realistic Ball and Switch-on-Request Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The ball follows real-world physics with no hidden helpers, and the juggling foot changes only when the player asks.

**Architecture:** Rules live in `keepy-up/core.js` (pure, tested in Node); input, drawing and the demo live in `keepy-up/game.js`; markup and CSS in `keepy-up/index.html`. Physics changes are all in `collideCapsule`/`stepBall`; switching moves out of `followBody` into an explicit game action.

**Tech Stack:** Plain JS, Canvas 2D, `node --test`, Playwright smoke test.

**Spec:** `docs/superpowers/specs/2026-12-17-keepy-up-design.md`, section "v5".

## Global Constraints

- Gravity: real for his size, 9.81 m/s² × (614 units / 1.8 m) ≈ 3350 units/s².
- No guaranteed pop and no fixed sideways push; restitution and boot speed decide the kick.
- Air drag (`C.AIR`) and Magnus (`C.MAGNUS`) keep their values.
- Screen edges bounce the ball back more softly than now (`WALL_E` 0.8 → 0.5).
- Feet change only on: the switch button, a second-finger tap on the field, or the space bar. The home demo may switch by itself.
- User-facing copy: plain, sentence case.

## Review Focus

- A second finger landing while the first drags must switch feet without moving the foot or stealing the drag.
- Switch before the ball is released (waiting ball): feet switch, the ball stays waiting.
- Rapid repeated switches: feet alternate each press, the body never jumps more than a foot's reach.
- Switch while paused or after the run ends: ignored.
- Space pressed while the switch button has focus: exactly one switch.

---

### Task 1: Realistic ball (core)

**Files:**
- Modify: `keepy-up/core.js` (`C`, `makeBall`, `stepBall`, `collideCapsule`)
- Test: `keepy-up/tests/core.test.js`

**Interfaces:**
- Produces: `C.G = 3350`, `C.INSTEP` (rad, instep tilt at the toe/heel end, 0.14), `C.FOOT_VMAX = 2200`, `C.MAX_UP = 4500`, `C.MAX_SIDE = 2500`, `C.WALL_E = 0.5`; removes `C.MIN_KICK`, `C.LIFT`. Ball gains `roll` (backspin, rad/s, visual: the ball's top turns away from you) and `rollAng`; `stepBall` advances `rollAng += roll*dt`, decays `roll` like `spin`. A foot hit sets `roll = 0.2 * |Δvy| / r`.

- [ ] **Step 1: Write the failing tests** (replace "a deliberate lift gets the minimum kick", "kick never exceeds MAX_UP" keeps its name, "a slow lift no longer pops the ball" becomes "a soft touch gives a soft bounce")
  - `gravity is real for his size`: `Math.abs(C.G / (9.81 * 614 / 1.8) - 1) < 0.02`.
  - `a soft touch gives a soft bounce`: still boot, ball vy 400 straight down on the middle → `-300 < vy < -100`.
  - `a faster swipe kicks harder`: boot vy −800 vs −2000, ball vy 1500 → second ball's vy < first's by more than 600, both ≥ `-C.MAX_UP`.
  - `a ball landing near the toe glances off toward the toe`: still flat boot at x 300, ball falling (vy 1500) at x 320 → vx > 60; at x 280 → vx < −60; at x 300 → |vx| < 1e-6.
  - `glancing off the instep scales with the landing speed`: ball at x 320 with vy 600 and vy 1800 → `vx/|vy|` equal within 10%.
  - `a kick gives the ball backspin you can see`: after a kick `b.roll > 0`; after `stepBall(b, 0.1, W)` `b.rollAng > 0`.
  - `screen edges bounce the ball back softly`: ball past the right edge with vx 1000 → vx −500 after `stepBall`.

- [ ] **Step 2: Run** `node --test 'keepy-up/tests/*.test.js'` — expect the new tests to fail.

- [ ] **Step 3: Implement.** In `collideCapsule`: keep the geometric normal for pushing the ball out; for the impulse, rotate the normal by `u * C.INSTEP` (u clamped to ±1 on the end caps, so it is continuous at the ends). Remove the toe push, the pop and `lifted` (`counts` becomes `ny < -0.2 && -vn > C.TOUCH_MIN`). Set `ball.roll` on hits whose normal points up.

- [ ] **Step 4: Run tests** — all pass.

- [ ] **Step 5: Commit** "Keepy Up: real gravity, no hidden kick helpers, rounded instep".

### Task 2: Feet switch only on request

**Files:**
- Modify: `keepy-up/core.js` (`BODY` loses `SWITCH`; `newBody` loses `switched`, `cool`; `followBody(body, foot, dt, world)`)
- Modify: `keepy-up/game.js` (`moveFoot`, `settleBody`, input, `switchFeet()`, `demoUpdate`)
- Modify: `keepy-up/index.html` (`#footBtn` in `#hud`, hint copy)
- Test: `keepy-up/tests/core.test.js`, `keepy-up/tests/smoke.mjs`

**Interfaces:**
- Produces: `followBody(body, foot, dt, world)` keeps the boot within its own foot's reach on both sides by stepping the body, never changes `body.side`. Game action `switchFeet()` (flips `G.body.side`, swaps boots; ignored unless playing and not over, or in the demo). Exposed for tests as `KUdebug.switchFeet`.

- [ ] **Step 1: Write the failing tests**
  - core `the same foot keeps juggling across his middle; he steps along`: body at 300, side −1, boot at `inner + 30` → side −1, body.x 330.
  - core: update `he hops after a foot that goes past his reach` to the new signature; delete the auto-switch, flicker and shuffle tests.
  - smoke `dragging across his middle keeps the same foot` (side unchanged after sweeping 150→300 px).
  - smoke `the switch button changes feet` (click `#footBtn` → side flips, body.x unchanged).
  - smoke `a second finger changes feet and leaves the foot where it was` (pointer 1 drags, pointer 2 down/up → side flips, `G.target` unchanged).
  - smoke `space changes feet once, even with the button focused`.
  - smoke `switching before the ball is released keeps it waiting` (`run.started` stays false).

- [ ] **Step 2: Run** unit + smoke — expect failures.

- [ ] **Step 3: Implement.**
  - `followBody`: `x = clamp(x, foot.x - s*(HIP_W - IN) …)` both limits (s<0: `[f−29, f+116]`; s>0: `[f−116, f+29]`), then the field clamp.
  - Input: second pointerdown on the canvas while a first is held → `switchFeet()`, no capture, no target change. `#footBtn` pointerdown → `switchFeet()` + `preventDefault`; its `click` with `detail === 0` (keyboard) → `switchFeet()`. Global `keydown` `' '` → `switchFeet()` unless the event target is a button.
  - `#footBtn`: round 60px in `#hud`, bottom-right inside safe areas, `pointer-events:auto`, two-way arrow icon, `aria-label="Switch foot"`, small "Switch" label.
  - Hint small line: "Switch feet with the button or a second finger".
  - Demo: when not `coming` and the predicted landing is more than 30 px past his middle on the other foot's side, `switchFeet()`.

- [ ] **Step 4: Run** unit + smoke three times — all pass.

- [ ] **Step 5: Commit** "Keepy Up: feet switch only when you ask".

### Task 3: Ball you can feel (drawing) and the demo

**Files:**
- Modify: `keepy-up/game.js` (`drawBall` takes `roll`; squash on touch; demo lift)

**Interfaces:**
- Consumes: `ball.rollAng` (Task 1).
- Produces: `G.squash = { t, nx, ny, amt }` set on every boot hit, drawn for 90 ms: scale `1 + amt*0.5` across the normal, `1 - amt` along it, `amt = min(0.18, |Δv| / 16000)`.

- [ ] **Step 1:** `drawBall(g, look, x, y, r, ang, rollAng = 0)` multiplies `rotAxis([1, 0, 0], rollAng)` into its rotation; play view passes `b.rollAng`.
- [ ] **Step 2:** squash transform around the ball's centre in the play view.
- [ ] **Step 3:** demo: retune its lift so it keeps the ball up with real gravity and no pop — check with the 15 s demo script: 0–1 drops, ball stays on screen.
- [ ] **Step 4:** screenshots of a touch (squash) and mid-air (roll); unit + smoke pass.
- [ ] **Step 5: Commit** "Keepy Up: ball squashes and spins visibly"; push; update the artifact.
