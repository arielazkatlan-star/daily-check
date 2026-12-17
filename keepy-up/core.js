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
    TOUCH_MIN: 250,     // slower contacts are resting, not juggling
    LIFT: 150,          // foot speed upward that counts as a lift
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
    let lifted = false;
    if (ny < -0.5) {
      ball.vx += u * 250 * Math.min(1, -vn / 600);
      // A foot moving up gives at least a small pop; a still foot gives nothing.
      if (fvy < -C.LIFT && ball.vy > -C.MIN_KICK) { ball.vy = -C.MIN_KICK; lifted = true; }
    }
    if (ball.vy < -C.MAX_UP) ball.vy = -C.MAX_UP;
    ball.vx = clamp(ball.vx, -C.MAX_SIDE, C.MAX_SIDE);
    return { nx, ny, u, counts: ny < -0.2 && (-vn > C.TOUCH_MIN || lifted), cx, cy };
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
    { id: 'k-red', name: 'Red', price: 0, sock: '#d92b2b', stripe: '#ffffff', shorts: '#ffffff' },
    { id: 'k-blue', name: 'Blue', price: 100, sock: '#1f5fd6', stripe: '#ffffff', shorts: '#1f5fd6' },
    { id: 'k-green', name: 'Green and white', price: 200, sock: '#ffffff', stripe: '#169c4a', shorts: '#169c4a' },
    { id: 'k-yellow', name: 'Yellow', price: 300, sock: '#ffd21f', stripe: '#1c3f94', shorts: '#1c3f94' },
    { id: 'k-black', name: 'Black and gold', price: 500, sock: '#151515', stripe: '#e8b923', shorts: '#151515' },
    { id: 'k-sky', name: 'Sky stripes', price: 700, sock: '#7cc8f5', stripe: '#ffffff', shorts: '#ffffff' },
    { id: 'k-orange', name: 'Orange', price: 900, sock: '#ff7a00', stripe: '#ffffff', shorts: '#111111' },
    { id: 'k-violet', name: 'Violet', price: 1100, sock: '#6f3cc4', stripe: '#f3e14b', shorts: '#2a1452' }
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
    C, BALLS, findById, makeBall, footSegment, clamp, clampDt, stepBall, collideFoot, stepFrame,
    TRICKS, TrickTracker, trickMult, LEVELS, levelStars, collideBlock, targetHit, BLOCK_W, BLOCK_H, TARGET_R
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = KU;
  else root.KU = KU;
})(typeof self !== 'undefined' ? self : this);
