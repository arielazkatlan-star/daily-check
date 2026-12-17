/* Keepy Up — game rules. Pure functions, no drawing.
   Loaded by the page (window.KU) and by Node tests (module.exports).
   World units: field height 1000, y points down. */
(function (root) {
  'use strict';

  const C = {
    G: 2750,            // gravity, units/s²
    FOOT_HALF: 26,      // half width of the boot's contact capsule (seen from the front)
    FOOT_R: 14,         // capsule radius
    E: 0.5,             // ball-foot restitution
    MIN_KICK: 900,      // upward speed a deliberate kick always gives
    MAX_UP: 2900,       // fastest upward speed after a kick
    MAX_SIDE: 1400,     // fastest sideways speed after a kick
    FOOT_VMAX: 1400,    // foot speed used in a kick, capped
    SUBSTEPS: 4,        // minimum physics substeps per frame
    SUB_HZ: 240,        // substep rate
    TOUCH_COOLDOWN: 0.12,
    TOUCH_MIN: 250,     // slower contacts are resting, not juggling
    LIFT: 220,          // foot speed upward that counts as a deliberate kick
    MU: 0.35,           // friction between ball and boot
    MAGNUS: 0.006,      // sideways push from spin
    AIR: 0.00004,       // air drag that grows with speed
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
    const sp = Math.hypot(ball.vx, ball.vy);
    const k = Math.max(0, 1 - (ball.drag + C.AIR * sp) * dt);
    // Magnus: spin pushes the ball square to its path (backspin lifts it).
    const mx = -C.MAGNUS * ball.spin * ball.vy, my = C.MAGNUS * ball.spin * ball.vx;
    ball.vx = ball.vx * k + mx * dt;
    ball.vy = ball.vy * k + (my + C.G * ball.g) * dt;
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

  // How each part of the player meets the ball. e = bounciness, lift = share of
  // MIN_KICK a rising part gives (0: never helps), vmax = fastest the part can hit.
  const PARTS = {
    foot: { e: 1, lift: 1, vmax: 1400 },
    shin: { e: 0.9, lift: 0.85, vmax: 1100 },
    thigh: { e: 0.9, lift: 0.85, vmax: 1000 },
    chest: { e: 0.65, lift: 0, vmax: 700 },
    head: { e: 1.13, lift: 0, vmax: 700 }
  };

  // Ball against a moving capsule s = {ax, ay, bx, by, r, kind}; v gives the speed of
  // each end. Moves the ball out, applies the bounce and returns contact info, or
  // null when they don't touch or are already separating.
  function collideCapsule(ball, s, v, up) {
    const kind = s.kind || 'foot', P = PARTS[kind] || PARTS.foot, rad = s.r;
    if (s.oneway && ball.y > Math.min(s.ay, s.by)) return null; // in front of him: only from above
    const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? clamp(((ball.x - s.ax) * dx + (ball.y - s.ay) * dy) / L2, 0, 1) : 0;
    const cx = s.ax + dx * t, cy = s.ay + dy * t;
    let nx = ball.x - cx, ny = ball.y - cy;
    const d = Math.hypot(nx, ny), min = ball.r + rad;
    if (d >= min) return null;
    if (d < 1e-6) { nx = up ? up[0] : 0; ny = up ? up[1] : -1; }
    else { nx /= d; ny /= d; }
    if (s.oneway && ny > -0.3) return null;
    ball.x = cx + nx * min;
    ball.y = cy + ny * min;

    let fvx = v.ax + (v.bx - v.ax) * t, fvy = v.ay + (v.by - v.ay) * t;
    const fs = Math.hypot(fvx, fvy), vmax = Math.min(P.vmax, C.FOOT_VMAX);
    if (fs > vmax) { fvx *= vmax / fs; fvy *= vmax / fs; }
    const rvx = ball.vx - fvx, rvy = ball.vy - fvy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return null;

    const e = Math.min(0.95, C.E * P.e * ball.bounce);
    const jn = -(1 + e) * vn;
    ball.vx += jn * nx;
    ball.vy += jn * ny;
    // Friction at the contact point of a hollow ball (I = 2/3 m r²): it pulls the
    // slip toward rolling, trading speed for spin, but never more than MU × the bounce.
    const tx = -ny, ty = nx;
    const slip = rvx * tx + rvy * ty - ball.spin * ball.r;
    const jt = clamp(-0.4 * slip, -C.MU * jn, C.MU * jn);
    ball.vx += jt * tx;
    ball.vy += jt * ty;
    ball.spin -= (1.5 * jt) / ball.r;

    const u = t * 2 - 1; // -1 heel … +1 toe
    let lifted = false;
    if (ny < -0.5) {
      if (kind === 'foot') ball.vx += u * 250 * Math.min(1, -vn / 600);
      // A part moving up gives at least a small pop; a still one gives nothing.
      const pop = C.MIN_KICK * P.lift;
      if (P.lift && fvy < -C.LIFT && ball.vy > -pop) { ball.vy = -pop; lifted = true; }
    }
    if (ball.vy < -C.MAX_UP) ball.vy = -C.MAX_UP;
    ball.vx = clamp(ball.vx, -C.MAX_SIDE, C.MAX_SIDE);
    return { nx, ny, u, counts: ny < -0.2 && (-vn > C.TOUCH_MIN || lifted), cx, cy, part: kind };
  }

  // Ball against the shoe.
  function collideFoot(ball, foot) {
    const s = footSegment(foot), vx = foot.vx || 0, vy = foot.vy || 0;
    s.r = C.FOOT_R; s.kind = 'foot';
    return collideCapsule(ball, s, { ax: vx, ay: vy, bx: vx, by: vy }, [Math.sin(foot.ang || 0), -Math.cos(foot.ang || 0)]);
  }

  // One rendered frame: the foot moves from `from` to `to` ({x,y,ang}) while
  // the ball runs in small substeps, so fast swipes can't skip past it.
  // partsFrom/partsTo (optional) are the player's body capsules at the start and
  // end of the frame, in the same order. `each(ball, h)` runs after every substep.
  function stepFrame(ball, from, to, frameDt, world, each, partsFrom, partsTo) {
    const res = { hits: [], wall: false, ground: false };
    if (frameDt <= 0) return res;
    const n = Math.max(C.SUBSTEPS, Math.ceil(frameDt * C.SUB_HZ));
    const h = frameDt / n;
    const vx = (to.x - from.x) / frameDt, vy = (to.y - from.y) / frameDt;
    const a0 = from.ang || 0, a1 = to.ang || 0;
    const body = partsFrom && partsTo ? partsTo.map(q => {
      const p = partsFrom.find(x => x.kind === q.kind) || q;
      return { p, q, v: { ax: (q.ax - p.ax) / frameDt, ay: (q.ay - p.ay) / frameDt, bx: (q.bx - p.bx) / frameDt, by: (q.by - p.by) / frameDt } };
    }) : [];
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const ev = stepBall(ball, h, world);
      if (ev.wall) res.wall = true;
      if (ev.ground) res.ground = true;
      const foot = { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, vx, vy, ang: a0 + (a1 - a0) * f };
      const hit = collideFoot(ball, foot);
      if (hit) res.hits.push(hit);
      for (const { p, q, v } of body) {
        const s = { kind: q.kind, r: q.r, oneway: q.oneway, ax: p.ax + (q.ax - p.ax) * f, ay: p.ay + (q.ay - p.ay) * f, bx: p.bx + (q.bx - p.bx) * f, by: p.by + (q.by - p.by) * f };
        const bh = collideCapsule(ball, s, v);
        if (bh) res.hits.push(bh);
      }
      if (each) each(ball, h);
    }
    return res;
  }

  // ---------- the player ----------

  // A footballer about 600 units tall facing you, standing on the ground at 940.
  // x runs across the screen, y down, z toward you. He juggles with whichever foot
  // is on the ball's side (his right foot is on your left) and hops along when the
  // ball goes further. The ball moves in a plane in front of him.
  // The camera looks down a little, so things nearer you sit lower on screen:
  // screen y = height y + PERSP × z. His feet stand on a line above the ball's ground.
  const BODY = {
    GROUND: 940,             // the ball's ground (in front of him)
    STAND: 900,              // where his standing boot meets the grass
    HIP_Y: 556, HIP_W: 31,   // hip joints sit HIP_W either side of his middle
    THIGH: 147, SHIN: 150,
    ANKLE_UP: 36,            // ankle above the boot's centre, as seen from the front
    PERSP: 0.27,
    Z0: 100, Z1: 260,        // how far in front of his hips the juggling ankle is, low to high
    DEPTH: 150,              // the ball's plane
    FOOT_REST: 880,          // boot centre when standing
    LOW: 890, TOP: 730,      // lowest and highest the juggling boot goes, on screen
    TORSO: 180, NECK: 18, HEAD_R: 37,
    OUT: 85, IN: 60,         // reach of a foot outward from its hip, and across his body
    SWITCH: 12,              // push this far past a foot's reach across him to change feet
    REACH: 0.98,
    KNEE_R: 24,
    MIN_X: 70                // his middle stays this far inside the field
  };

  function newBody(x, side = -1) { return { x, side, vx: 0, spd: 0, phase: 0, bob: 0, switched: false, cool: 0 }; }
  function hipOf(body, side) { return { x: body.x + side * BODY.HIP_W, y: BODY.HIP_Y + body.bob }; }

  // Where a foot on `side` can go across, for a body at x.
  function footRange(x, side) {
    const h = x + side * BODY.HIP_W;
    return side < 0 ? [h - BODY.OUT, h + BODY.IN] : [h - BODY.IN, h + BODY.OUT];
  }

  // Two bones in 3D from hip to ankle; the knee bends toward `pole`. An ankle out
  // of reach is pulled in along the same line.
  function solveLeg3(hip, ankle, l1, l2, pole) {
    let dx = ankle.x - hip.x, dy = ankle.y - hip.y, dz = (ankle.z || 0) - (hip.z || 0);
    let d = Math.hypot(dx, dy, dz);
    if (d < 1e-6) { dx = 0; dy = 1; dz = 0; d = 1; }
    const ux = dx / d, uy = dy / d, uz = dz / d;
    const dc = clamp(d, Math.abs(l1 - l2) + 1e-3, l1 + l2);
    const a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const pd = pole.x * ux + pole.y * uy + pole.z * uz;
    let px = pole.x - pd * ux, py = pole.y - pd * uy, pz = pole.z - pd * uz;
    const pl = Math.hypot(px, py, pz) || 1;
    px /= pl; py /= pl; pz /= pl;
    const hz = hip.z || 0;
    const knee = { x: hip.x + ux * a + px * h, y: hip.y + uy * a + py * h, z: hz + uz * a + pz * h };
    const out = dc === d ? { x: ankle.x, y: ankle.y, z: ankle.z || 0 } : { x: hip.x + ux * dc, y: hip.y + uy * dc, z: hz + uz * dc };
    return { knee, ankle: out };
  }

  function raiseOf(y) { return clamp((BODY.LOW - y) / (BODY.LOW - BODY.TOP), 0, 1); }
  // How far in front of him a juggling boot at screen height y sits.
  function zOf(y) { return BODY.Z0 + (BODY.Z1 - BODY.Z0) * raiseOf(y); }
  // The ankle in 3D (height, not screen) for a boot; foot.z if known, else zOf(foot.y).
  function ankleWorld(foot) {
    const z = foot.z == null ? zOf(foot.y) : foot.z;
    return { x: foot.x, y: foot.y - BODY.ANKLE_UP - BODY.PERSP * z, z };
  }
  const project = p => ({ x: p.x, y: p.y + BODY.PERSP * (p.z || 0), z: p.z || 0 });

  // Moving the foot sideways rolls the boot the same way, so the ball follows.
  function footTilt(vx) { return clamp(vx * 0.00011, -0.2, 0.2); }

  // Picks the foot and hops the body so the foot can reach. aim is where the
  // player is steering the foot (the finger), foot is where the boot is now.
  function followBody(body, foot, dt, world, aim) {
    const x0 = body.x, lo = BODY.MIN_X, hi = Math.max(BODY.MIN_X, world.w - BODY.MIN_X);
    const t = aim || foot;
    body.switched = false;
    body.cool = Math.max(0, body.cool - dt);
    if (body.cool <= 0) {
      const [rl, rh] = footRange(body.x, body.side);
      if (body.side < 0 ? t.x > rh + BODY.SWITCH : t.x < rl - BODY.SWITCH) { body.side = -body.side; body.switched = true; body.cool = 0.25; }
    }
    // Hop only when the foot goes past the outside of its reach.
    const s = body.side, f = body.switched ? t : foot;
    const bl = f.x - s * BODY.HIP_W - (s < 0 ? BODY.IN : BODY.OUT), bh = f.x - s * BODY.HIP_W + (s < 0 ? BODY.OUT : BODY.IN);
    const x = clamp(clamp(body.x, bl, bh), lo, hi);
    body.x = x;
    body.vx = dt > 0 ? (x - x0) / dt : 0;
    body.spd += (Math.abs(body.vx) - body.spd) * Math.min(1, dt * 10);
    body.phase += (Math.abs(x - x0) / 70) * Math.PI;
    body.bob = -Math.abs(Math.sin(body.phase)) * 12 * Math.min(1, body.spd / 250);
    return body;
  }

  // Keeps the foot where the leg can put it: across within its reach, and the
  // ankle (in front of him) no further from the hip than the leg is long.
  function reachFoot(foot, body) {
    const s = body.side, [lo, hi] = footRange(body.x, s);
    foot.x = clamp(foot.x, lo, hi);
    const hip = hipOf(body, s), R = (BODY.THIGH + BODY.SHIN) * BODY.REACH;
    const a = ankleWorld(foot), off = foot.y - a.y;
    const flat = Math.sqrt(Math.max(0, R * R - a.z * a.z));
    const ax = a.x - hip.x, ay = a.y - hip.y, d = Math.hypot(ax, ay);
    if (d > flat) { foot.x = hip.x + (ax / d) * flat; foot.y = hip.y + (ay / d) * flat + off; }
    return foot;
  }

  // Every joint (x, y on screen, z toward you), and the parts the ball can hit.
  // rest is where his other boot is (on the grass, or on its way down).
  function pose(body, foot, rest) {
    const s = body.side, o = -s;
    const raise = raiseOf(foot.y);
    const shift = o * (4 + 10 * raise);           // weight goes onto the standing leg
    const lean = o * 0.05 * raise - clamp(body.vx * 0.00005, -0.06, 0.06);
    const base = { x: body.x + shift, y: BODY.HIP_Y + body.bob };
    const ux = Math.sin(lean), uy = -Math.cos(lean); // up the spine
    const at = (u, across) => ({ x: base.x + ux * u - uy * across, y: base.y + uy * u + ux * across });
    const hipA = { x: body.x + s * BODY.HIP_W + shift * 0.4, y: base.y, z: 0 };
    const hipO = { x: body.x + o * BODY.HIP_W + shift * 0.4, y: base.y, z: 0 };
    const legA = solveLeg3(hipA, ankleWorld(foot), BODY.THIGH, BODY.SHIN, { x: s * 0.25, y: -0.15, z: 1 });
    const legO = solveLeg3(hipO, ankleWorld({ x: rest.x, y: rest.y, z: rest.z || 0 }), BODY.THIGH, BODY.SHIN, { x: o * 0.2, y: 0, z: 1 });
    const neck = at(BODY.TORSO, 0);
    const head = at(BODY.TORSO + BODY.NECK + BODY.HEAD_R * 0.95, 0);
    const parts = [{ kind: 'head', ax: head.x, ay: head.y, bx: head.x, by: head.y, r: BODY.HEAD_R + 2, oneway: true }];
    const k = project(legA.knee);
    if (k.z > BODY.DEPTH * 0.75) parts.push({ kind: 'thigh', ax: k.x, ay: k.y, bx: k.x, by: k.y, r: BODY.KNEE_R, oneway: true });
    return {
      side: s, raise, lean, base, up: [ux, uy], neck, head,
      shoulders: { A: at(BODY.TORSO - 26, s * 64), O: at(BODY.TORSO - 26, o * 64) },
      legs: {
        A: { side: s, hip: hipA, knee: k, ankle: project(legA.ankle), foot: { x: foot.x, y: foot.y, ang: foot.ang || 0 } },
        O: { side: o, hip: hipO, knee: project(legO.knee), ankle: project(legO.ankle), foot: { x: rest.x, y: rest.y, ang: 0 } }
      },
      parts
    };
  }

  // ---------- tricks ----------

  const TRICKS = {
    atw: { id: 'atw', label: 'Around the world', pts: 5 },
    datw: { id: 'datw', label: 'Double around the world', pts: 15 },
    sky: { id: 'sky', label: 'Sky kick', pts: 3 },
    head: { id: 'head', label: 'Header', pts: 2 },
    thigh: { id: 'thigh', label: 'Knee up', pts: 1 },
    chest: { id: 'chest', label: 'Chest', pts: 2 }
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
    touch(part) {
      const out = [], t = this.turns();
      if (part && part !== 'foot' && part !== 'shin' && TRICKS[part]) out.push(TRICKS[part]);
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
  // Layout heights below are written 0.12…0.55; they are squeezed into 0.22…0.56
  // so nothing sits under the score at the top of the screen.
  const ly = y => Math.round((0.12 + y * 0.8) * 1000) / 1000;
  const T = (pts, stars) => ({ kind: 'targets', goal: pts.length, items: pts.map(([x, y]) => ({ x, y: ly(y) })), starBy: 'touches', stars });
  const B = (bl, stars) => ({ kind: 'blocks', goal: bl.length, items: bl.map(([x, y, hp = 1]) => ({ x, y: ly(y), hp })), starBy: 'touches', stars });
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

  // ---------- shop ----------

  const SHOES = [
    { id: 's-white', name: 'Classic white', price: 0, color: '#f2f2f0', accent: '#1d1d1f' },
    { id: 's-black', name: 'Blackout', price: 120, color: '#1f1f22', accent: '#e9e9e9' },
    { id: 's-red', name: 'Red rocket', price: 250, color: '#e3312c', accent: '#ffffff' },
    { id: 's-blue', name: 'Ice blue', price: 350, color: '#4bb8ff', accent: '#0b2a4a' },
    { id: 's-lime', name: 'Lime', price: 500, color: '#b8f03c', accent: '#173300' },
    { id: 's-pink', name: 'Flamingo', price: 650, color: '#ff7eb6', accent: '#ffffff' },
    { id: 's-gold', name: 'Golden boot', price: 1500, color: '#ffcf3a', accent: '#7a4a00' },
    { id: 's-galaxy', name: 'Galaxy', price: 2200, color: '#3b2a8f', accent: '#9ef0ff' }
  ];
  const KITS = [
    { id: 'k-red', name: 'Red', price: 0, shirt: '#d42a2a', trim: '#ffffff', shorts: '#ffffff', sock: '#d92b2b', stripe: '#ffffff' },
    { id: 'k-blue', name: 'Blue', price: 100, shirt: '#1f5fd6', trim: '#ffffff', shorts: '#1f5fd6', sock: '#1f5fd6', stripe: '#ffffff' },
    { id: 'k-green', name: 'Green and white', price: 200, shirt: '#169c4a', trim: '#ffffff', pattern: 'hoops', alt: '#f4f6f2', shorts: '#ffffff', sock: '#ffffff', stripe: '#169c4a' },
    { id: 'k-yellow', name: 'Yellow', price: 300, shirt: '#ffd21f', trim: '#1c3f94', shorts: '#1c3f94', sock: '#ffd21f', stripe: '#1c3f94' },
    { id: 'k-black', name: 'Black and gold', price: 500, shirt: '#18181a', trim: '#e8b923', shorts: '#18181a', sock: '#151515', stripe: '#e8b923' },
    { id: 'k-sky', name: 'Sky stripes', price: 700, shirt: '#7cc8f5', trim: '#1b2a4a', pattern: 'stripes', alt: '#ffffff', shorts: '#1b2a4a', sock: '#ffffff', stripe: '#7cc8f5' },
    { id: 'k-orange', name: 'Orange', price: 900, shirt: '#ff7a00', trim: '#111111', shorts: '#111111', sock: '#ff7a00', stripe: '#111111' },
    { id: 'k-violet', name: 'Violet', price: 1100, shirt: '#6f3cc4', trim: '#f3e14b', shorts: '#2a1452', sock: '#6f3cc4', stripe: '#f3e14b' }
  ];
  const BGS = [
    { id: 'stadium', name: 'Night stadium', price: 0 },
    { id: 'park', name: 'Park at sunset', price: 300 },
    { id: 'street', name: 'Street court', price: 600 },
    { id: 'beach', name: 'Beach', price: 900 },
    { id: 'rooftop', name: 'Rooftop at night', price: 1500 },
    { id: 'snow', name: 'Snow match', price: 2000 }
  ];
  const SKINS = ['#f6d3b3', '#e8b48c', '#c68856', '#8d5a36', '#5a3822'];
  const SHOP = { ball: BALLS, shoe: SHOES, kit: KITS, bg: BGS };

  // ---------- missions ----------

  const MISSIONS = [
    { id: 'points', ev: 'points', max: true, goals: [30, 50, 80], rewards: [60, 90, 130], text: g => `Score ${g} in one run` },
    { id: 'juggles', ev: 'juggles', goals: [100, 200, 300], rewards: [50, 90, 130], text: g => `Juggle ${g} times` },
    { id: 'atw', ev: 'atw', goals: [1, 2, 3], rewards: [80, 120, 170], text: g => g === 1 ? 'Do an around the world' : `Do ${g} around the worlds` },
    { id: 'sky', ev: 'sky', goals: [2, 4, 6], rewards: [50, 80, 110], text: g => `Do ${g} sky kicks` },
    { id: 'level', ev: 'level', goals: [1, 2, 3], rewards: [60, 100, 140], text: g => g === 1 ? 'Clear a level' : `Clear ${g} levels` },
    { id: 'runs', ev: 'runs', goals: [3, 5, 8], rewards: [30, 50, 80], text: g => `Play ${g} runs` }
  ];

  function dateKey(d) {
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function seeded(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }

  function dailyMissions(key) {
    const rnd = seeded('ku' + key), pool = MISSIONS.slice(), out = [];
    while (out.length < 3) {
      const t = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
      const k = Math.floor(rnd() * t.goals.length);
      out.push({ id: t.id, ev: t.ev, label: t.text(t.goals[k]), goal: t.goals[k], reward: t.rewards[k], progress: 0, claimed: false });
    }
    return out;
  }

  function ensureMissions(save, key) {
    if (save.missions.day !== key) save.missions = { day: key, list: dailyMissions(key) };
    return save.missions.list;
  }

  // Returns the missions this event just finished.
  function missionEvent(save, ev, amount, key) {
    const done = [];
    for (const m of ensureMissions(save, key)) {
      if (m.ev !== ev || m.claimed || m.progress >= m.goal) continue;
      const t = findById(MISSIONS, m.id);
      m.progress = Math.min(m.goal, t.max ? Math.max(m.progress, amount) : m.progress + amount);
      if (m.progress >= m.goal) done.push(m);
    }
    return done;
  }

  function claimMission(save, i) {
    const m = save.missions.list[i];
    if (!m || m.claimed || m.progress < m.goal) return false;
    m.claimed = true;
    save.coins += m.reward;
    return true;
  }

  // ---------- save ----------

  function defaultSave() {
    const owned = {}, eq = {};
    for (const cat of Object.keys(SHOP)) {
      owned[cat] = SHOP[cat].filter(i => i.price === 0).map(i => i.id);
      eq[cat] = owned[cat][0];
    }
    return { v: 2, coins: 0, best: 0, totalJuggles: 0, runs: 0, owned, eq, skin: 1, levels: {}, set: { sound: true, vibe: true }, missions: { day: '', list: [] } };
  }

  const count = v => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.floor(v) : 0);

  function loadSave(raw) {
    const s = defaultSave();
    let o;
    try { o = JSON.parse(raw); } catch (e) { return s; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return s;
    s.coins = count(o.coins); s.best = count(o.best); s.totalJuggles = count(o.totalJuggles); s.runs = count(o.runs);
    for (const cat of Object.keys(SHOP)) {
      const ids = new Set(SHOP[cat].map(i => i.id));
      const got = o.owned && Array.isArray(o.owned[cat]) ? o.owned[cat] : [];
      for (const id of got) if (ids.has(id) && !s.owned[cat].includes(id)) s.owned[cat].push(id);
      const want = o.eq && o.eq[cat];
      if (s.owned[cat].includes(want)) s.eq[cat] = want;
    }
    // Version 1 started everyone on the park; version 2's free default is the stadium.
    if (!(o.v >= 2) && s.eq.bg === 'park') s.eq.bg = 'stadium';
    if (Number.isInteger(o.skin) && o.skin >= 0 && o.skin < SKINS.length) s.skin = o.skin;
    if (o.levels && typeof o.levels === 'object') {
      for (const l of LEVELS) { const st = o.levels[l.id]; if (Number.isInteger(st) && st >= 1 && st <= 3) s.levels[l.id] = st; }
    }
    if (o.set && typeof o.set === 'object') {
      if (typeof o.set.sound === 'boolean') s.set.sound = o.set.sound;
      if (typeof o.set.vibe === 'boolean') s.set.vibe = o.set.vibe;
    }
    const m = o.missions;
    if (m && typeof m.day === 'string' && Array.isArray(m.list) && m.list.length === 3 &&
        m.list.every(x => x && MISSIONS.some(t => t.id === x.id) && x.goal > 0 && x.reward > 0)) {
      s.missions = { day: m.day, list: m.list.map(x => ({ id: x.id, ev: findById(MISSIONS, x.id).ev, label: String(x.label), goal: count(x.goal), reward: count(x.reward), progress: Math.min(count(x.progress), count(x.goal)), claimed: x.claimed === true })) };
    }
    return s;
  }

  function buy(save, cat, id) {
    const item = SHOP[cat] && SHOP[cat].find(i => i.id === id);
    if (!item || save.owned[cat].includes(id) || save.coins < item.price) return false;
    save.coins -= item.price;
    save.owned[cat].push(id);
    return true;
  }

  function equip(save, cat, id) {
    if (!save.owned[cat] || !save.owned[cat].includes(id)) return false;
    save.eq[cat] = id;
    return true;
  }

  const KU = {
    SHOES, KITS, BGS, SKINS, SHOP, MISSIONS, dateKey, dailyMissions, ensureMissions, missionEvent, claimMission,
    defaultSave, loadSave, buy, equip,
    C, BALLS, findById, makeBall, footSegment, clamp, clampDt, stepBall, collideFoot, collideCapsule, stepFrame, PARTS,
    BODY, newBody, hipOf, footRange, solveLeg3, footTilt, followBody, reachFoot, pose, raiseOf, zOf, ankleWorld,
    TRICKS, TrickTracker, trickMult, LEVELS, levelStars, collideBlock, targetHit, BLOCK_W, BLOCK_H, TARGET_R
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = KU;
  else root.KU = KU;
})(typeof self !== 'undefined' ? self : this);
