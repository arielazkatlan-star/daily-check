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

  const KU = { C, BALLS, findById, makeBall, footSegment, clamp, clampDt, stepBall, collideFoot, stepFrame };

  if (typeof module !== 'undefined' && module.exports) module.exports = KU;
  else root.KU = KU;
})(typeof self !== 'undefined' ? self : this);
