/* Keepy Up — game rules. Pure functions, no drawing.
   Loaded by the page (window.KU) and by Node tests (module.exports).
   World units: field height 1000, y points down. */
(function (root) {
  'use strict';

  const C = {
    G: 2600,            // gravity, units/s²
    FOOT_HALF: 50,      // half length of the shoe's contact capsule
    FOOT_R: 20,         // capsule radius
    E: 0.55,            // ball-foot restitution
    MIN_KICK: 1000,     // upward speed a clean touch always gives
    MAX_UP: 2900,       // fastest upward speed after a kick
    MAX_SIDE: 1400,     // fastest sideways speed after a kick
    FOOT_VMAX: 1400,    // foot speed used in a kick, capped
    SUBSTEPS: 4,        // minimum physics substeps per frame
    SUB_HZ: 240,        // substep rate
    TOUCH_COOLDOWN: 0.12,
    WALL_E: 0.8
  };

  // Ball types. g = gravity scale, bounce = restitution scale, drag = air drag per second.
  const BALLS = [
    { id: 'classic', name: 'Classic', price: 0, r: 42, g: 1, bounce: 1, drag: 0.05, look: { base: '#ffffff', patch: '#1d1d1f', style: 'panels' } },
    { id: 'street', name: 'Street', price: 150, r: 42, g: 1, bounce: 1, drag: 0.05, look: { base: '#ff7a1a', patch: '#3b1500', style: 'panels' } },
    { id: 'beach', name: 'Beach ball', price: 300, r: 56, g: 0.62, bounce: 1.05, drag: 0.6, note: 'Big and floaty', look: { base: '#ffffff', patch: '#ff4d6d', alt: '#2ec4f1', alt2: '#ffd23f', style: 'beach' } },
    { id: 'tennis', name: 'Tennis ball', price: 450, r: 30, g: 1.08, bounce: 1.18, drag: 0.08, note: 'Small and bouncy', look: { base: '#d8f046', patch: '#ffffff', style: 'seam' } },
    { id: 'volley', name: 'Volley', price: 600, r: 41, g: 0.88, bounce: 1, drag: 0.12, note: 'A little lighter', look: { base: '#ffffff', patch: '#1e5bd8', alt: '#ffd23f', style: 'volley' } },
    { id: 'basket', name: 'Hoops', price: 800, r: 46, g: 1.12, bounce: 0.95, drag: 0.04, note: 'A bit heavier', look: { base: '#e8742a', patch: '#2a1206', style: 'basket' } },
    { id: 'medicine', name: 'Medicine ball', price: 1200, r: 45, g: 1.35, bounce: 0.82, drag: 0.02, note: 'Heavy. Hard mode', look: { base: '#6b4a32', patch: '#2e1f15', style: 'medicine' } },
    { id: 'gold', name: 'Gold', price: 2000, r: 42, g: 1, bounce: 1, drag: 0.05, look: { base: '#ffcf3a', patch: '#a86b00', style: 'panels' } },
    { id: 'night', name: 'Night glow', price: 2500, r: 42, g: 1, bounce: 1, drag: 0.05, look: { base: '#1a1440', patch: '#58f0ff', style: 'glow' } },
    { id: 'lava', name: 'Lava', price: 3500, r: 42, g: 1, bounce: 1, drag: 0.05, look: { base: '#ff3d00', patch: '#3a0a00', style: 'lava' } }
  ];

  function findById(list, id) {
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return list[0];
  }

  function makeBall(type, x, y) {
    const t = findById(BALLS, type);
    return { x, y, vx: 0, vy: 0, r: t.r, spin: 0, ang: 0, g: t.g, bounce: t.bounce, drag: t.drag, type: t.id };
  }

  function footSegment(foot) {
    const c = Math.cos(foot.ang || 0), s = Math.sin(foot.ang || 0);
    return { ax: foot.x - c * C.FOOT_HALF, ay: foot.y - s * C.FOOT_HALF, bx: foot.x + c * C.FOOT_HALF, by: foot.y + s * C.FOOT_HALF };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function clampDt(dt) { return clamp(dt, 0, 1 / 30); }

  // Advance the ball by dt. Bounces off side walls and the ground; reports both.
  function stepBall(ball, dt, world) {
    const ev = { wall: false, ground: false };
    const k = 1 - ball.drag * dt;
    ball.vx *= k;
    ball.vy *= k;
    ball.vy += C.G * ball.g * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.ang += ball.spin * dt;
    ball.spin *= 1 - 0.4 * dt;
    if (ball.x < ball.r) { ball.x = ball.r; ball.vx = Math.abs(ball.vx) * C.WALL_E; ev.wall = true; }
    else if (ball.x > world.w - ball.r) { ball.x = world.w - ball.r; ball.vx = -Math.abs(ball.vx) * C.WALL_E; ev.wall = true; }
    if (ball.y + ball.r >= world.ground) {
      ball.y = world.ground - ball.r;
      if (ball.vy > 0) ball.vy = -ball.vy * 0.45;
      ball.vx *= 0.85;
      ev.ground = true;
    }
    return ev;
  }

  // Ball against the shoe capsule. Moves the ball out, applies the kick and
  // returns contact info, or null when they don't touch or are separating.
  function collideFoot(ball, foot) {
    const s = footSegment(foot);
    const dx = s.bx - s.ax, dy = s.by - s.ay;
    const t = clamp(((ball.x - s.ax) * dx + (ball.y - s.ay) * dy) / (dx * dx + dy * dy), 0, 1);
    const cx = s.ax + dx * t, cy = s.ay + dy * t;
    let nx = ball.x - cx, ny = ball.y - cy;
    const d = Math.hypot(nx, ny), min = ball.r + C.FOOT_R;
    if (d >= min) return null;
    if (d < 1e-6) { nx = Math.sin(foot.ang || 0); ny = -Math.cos(foot.ang || 0); }
    else { nx /= d; ny /= d; }
    ball.x = cx + nx * min;
    ball.y = cy + ny * min;

    let fvx = foot.vx || 0, fvy = foot.vy || 0;
    const fs = Math.hypot(fvx, fvy);
    if (fs > C.FOOT_VMAX) { fvx *= C.FOOT_VMAX / fs; fvy *= C.FOOT_VMAX / fs; }
    const rvx = ball.vx - fvx, rvy = ball.vy - fvy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return null;

    const e = C.E * ball.bounce;
    ball.vx -= (1 + e) * vn * nx;
    ball.vy -= (1 + e) * vn * ny;
    // Friction along the contact: the foot drags the ball a little sideways and spins it.
    const tx = -ny, ty = nx;
    const rt = rvx * tx + rvy * ty;
    ball.vx -= 0.2 * rt * tx;
    ball.vy -= 0.2 * rt * ty;
    ball.spin += (rt / ball.r) * 0.6;

    const u = t * 2 - 1; // -1 heel … +1 toe
    if (ny < -0.5) {
      ball.vx += u * 250;
      if (ball.vy > -C.MIN_KICK) ball.vy = -C.MIN_KICK;
    }
    if (ball.vy < -C.MAX_UP) ball.vy = -C.MAX_UP;
    ball.vx = clamp(ball.vx, -C.MAX_SIDE, C.MAX_SIDE);
    return { nx, ny, u, counts: ny < -0.2, cx, cy };
  }

  // One rendered frame: the foot moves from `from` to `to` ({x,y,ang}) while
  // the ball runs in small substeps, so fast swipes can't skip past it.
  // `each(ball, h)` runs after every substep (blocks, targets).
  function stepFrame(ball, from, to, frameDt, world, each) {
    const res = { hits: [], wall: false, ground: false };
    if (frameDt <= 0) return res;
    const n = Math.max(C.SUBSTEPS, Math.ceil(frameDt * C.SUB_HZ));
    const h = frameDt / n;
    const vx = (to.x - from.x) / frameDt, vy = (to.y - from.y) / frameDt;
    const a0 = from.ang || 0, a1 = to.ang || 0;
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const ev = stepBall(ball, h, world);
      if (ev.wall) res.wall = true;
      if (ev.ground) res.ground = true;
      const foot = { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, vx, vy, ang: a0 + (a1 - a0) * f };
      const hit = collideFoot(ball, foot);
      if (hit) res.hits.push(hit);
      if (each) each(ball, h);
    }
    return res;
  }

  // ---------- tricks ----------

  const TRICKS = {
    atw: { id: 'atw', label: 'Around the world', pts: 5 },
    datw: { id: 'datw', label: 'Double around the world', pts: 15 },
    sky: { id: 'sky', label: 'Sky kick', pts: 3 }
  };
  const TURN = Math.PI * 2;

  // Watches the foot between two touches. Circling the ball (in one direction,
  // while close to it) is an around the world; the ball leaving the top of the
  // screen is a sky kick. Tricks are paid on the next touch.
  class TrickTracker {
    constructor() { this.reset(); }
    reset() { this.sum = 0; this.prev = null; this.sky = false; }
    sample(foot, ball) {
      const dx = foot.x - ball.x, dy = foot.y - ball.y;
      if (Math.hypot(dx, dy) > 260) { this.prev = null; return; }
      const a = Math.atan2(dy, dx);
      if (this.prev !== null) {
        let d = a - this.prev;
        while (d > Math.PI) d -= TURN;
        while (d < -Math.PI) d += TURN;
        this.sum += d;
      }
      this.prev = a;
    }
    markSky(ball) { if (ball.y + ball.r < 0) this.sky = true; }
    turns() { return Math.abs(this.sum) / TURN; }
    touch() {
      const out = [], t = this.turns();
      if (t >= 1.85) out.push(TRICKS.datw);
      else if (t >= 0.9) out.push(TRICKS.atw);
      if (this.sky) out.push(TRICKS.sky);
      this.reset();
      return out;
    }
  }

  function trickMult(touches) { return Math.min(5, 1 + Math.floor(touches / 25)); }

  // ---------- levels ----------

  const BLOCK_W = 84, BLOCK_H = 34, TARGET_R = 46;

  const J = (goal, stars = [1, 3]) => ({ kind: 'juggle', goal, starBy: 'tricks', stars });
  const T = (pts, stars) => ({ kind: 'targets', goal: pts.length, items: pts.map(([x, y]) => ({ x, y })), starBy: 'touches', stars });
  const B = (bl, stars) => ({ kind: 'blocks', goal: bl.length, items: bl.map(([x, y, hp = 1]) => ({ x, y, hp })), starBy: 'touches', stars });
  const K = (trick, goal, stars) => ({ kind: 'tricks', trick, goal, starBy: 'touches', stars });

  const LEVELS = [
    J(5, [1, 2]),
    J(10),
    T([[0.5, 0.35]], [3, 1]),
    J(15),
    T([[0.3, 0.4], [0.7, 0.4]], [5, 3]),
    B([[0.35, 0.25], [0.65, 0.25]], [6, 3]),
    K('sky', 1, [4, 2]),
    T([[0.25, 0.45], [0.5, 0.25], [0.75, 0.45]], [7, 4]),
    J(25),
    B([[0.2, 0.22], [0.4, 0.22], [0.6, 0.22], [0.8, 0.22]], [10, 6]),
    K('atw', 1, [6, 3]),
    T([[0.2, 0.3], [0.8, 0.3], [0.35, 0.5], [0.65, 0.5]], [9, 6]),
    B([[0.3, 0.2, 2], [0.7, 0.2, 2], [0.5, 0.32], [0.2, 0.36], [0.8, 0.36]], [14, 9]),
    J(40, [2, 4]),
    K('sky', 3, [8, 5]),
    T([[0.5, 0.15], [0.2, 0.55], [0.8, 0.55], [0.35, 0.3], [0.65, 0.3]], [12, 8]),
    B([[0.2, 0.2], [0.4, 0.2], [0.6, 0.2], [0.8, 0.2], [0.3, 0.32], [0.7, 0.32]], [14, 9]),
    K('atw', 2, [10, 6]),
    J(60, [2, 5]),
    T([[0.15, 0.2], [0.85, 0.2], [0.5, 0.12], [0.3, 0.45], [0.7, 0.45], [0.5, 0.55]], [14, 9]),
    B([[0.5, 0.14, 3], [0.38, 0.26, 2], [0.62, 0.26, 2], [0.26, 0.38], [0.5, 0.38], [0.74, 0.38]], [20, 13]),
    K('any', 5, [14, 9]),
    T([[0.2, 0.15], [0.5, 0.15], [0.8, 0.15], [0.2, 0.45], [0.8, 0.45], [0.35, 0.3], [0.65, 0.3]], [16, 11]),
    B([[0.2, 0.16, 2], [0.4, 0.16, 2], [0.6, 0.16, 2], [0.8, 0.16, 2], [0.2, 0.3, 2], [0.4, 0.3, 2], [0.6, 0.3, 2], [0.8, 0.3, 2]], [28, 18]),
    J(80, [3, 6]),
    K('atw', 3, [14, 9]),
    T([[0.15, 0.12], [0.85, 0.12], [0.5, 0.2], [0.15, 0.4], [0.85, 0.4], [0.5, 0.42], [0.3, 0.55], [0.7, 0.55]], [18, 12]),
    B([[0.2, 0.12], [0.4, 0.12, 2], [0.6, 0.12, 2], [0.8, 0.12], [0.3, 0.24, 2], [0.5, 0.24, 3], [0.7, 0.24, 2], [0.2, 0.36], [0.5, 0.36], [0.8, 0.36]], [32, 22]),
    K('datw', 1, [12, 6]),
    J(100, [4, 8])
  ].map((l, i) => Object.assign({ id: 'L' + (i + 1), n: i + 1 }, l));

  function levelStars(level, stats) {
    const [two, three] = level.stars;
    if (level.starBy === 'touches') return stats.touches <= three ? 3 : stats.touches <= two ? 2 : 1;
    return stats.tricks >= three ? 3 : stats.tricks >= two ? 2 : 1;
  }

  // Ball against an axis-aligned block {x,y,w,h} (centre and size, world units).
  // Reflects the ball and returns true when it hits while moving into the block.
  function collideBlock(ball, b) {
    const hx = b.w / 2, hy = b.h / 2;
    const px = clamp(ball.x, b.x - hx, b.x + hx), py = clamp(ball.y, b.y - hy, b.y + hy);
    let nx = ball.x - px, ny = ball.y - py;
    let d = Math.hypot(nx, ny);
    if (d >= ball.r) return false;
    if (d < 1e-6) { // centre inside: push out the short way
      const ox = hx - Math.abs(ball.x - b.x), oy = hy - Math.abs(ball.y - b.y);
      if (ox < oy) { nx = Math.sign(ball.x - b.x) || 1; ny = 0; } else { nx = 0; ny = Math.sign(ball.y - b.y) || 1; }
      d = 0;
      ball.x = nx ? b.x + nx * (hx + ball.r) : ball.x;
      ball.y = ny ? b.y + ny * (hy + ball.r) : ball.y;
    } else {
      nx /= d; ny /= d;
      ball.x = px + nx * ball.r;
      ball.y = py + ny * ball.r;
    }
    const vn = ball.vx * nx + ball.vy * ny;
    if (vn >= 0) return false;
    ball.vx -= 1.85 * vn * nx;
    ball.vy -= 1.85 * vn * ny;
    return true;
  }

  // Target {x,y} in fractions of the field.
  function targetHit(ball, t, world) {
    return Math.hypot(ball.x - t.x * world.w, ball.y - t.y * world.h) < TARGET_R + ball.r * 0.5;
  }

  const KU = {
    C, BALLS, findById, makeBall, footSegment, clamp, clampDt, stepBall, collideFoot, stepFrame,
    TRICKS, TrickTracker, trickMult, LEVELS, levelStars, collideBlock, targetHit, BLOCK_W, BLOCK_H, TARGET_R
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = KU;
  else root.KU = KU;
})(typeof self !== 'undefined' ? self : this);
