const test = require('node:test');
const assert = require('node:assert/strict');
const KU = require('../core.js');

const world = { w: 500, h: 1000, ground: 960 };
const still = (x, y) => ({ x, y, vx: 0, vy: 0, ang: 0 });

// ---------- Task 1: physics ----------

test('ball falls under gravity', () => {
  const b = KU.makeBall('classic', 250, 300);
  b.vy = 0;
  KU.stepBall(b, 0.01, world);
  assert.ok(Math.abs(b.vy - KU.C.G * 0.01) < 1e-6, `vy ${b.vy}`);
  assert.ok(b.y > 300);
});

test('stationary foot bounce is low', () => {
  const foot = still(250, 800);
  const b = KU.makeBall('classic', 250, 800 - KU.C.FOOT_R - 42 + 2);
  b.vy = 1500;
  const hit = KU.collideFoot(b, foot);
  assert.ok(hit, 'expected a hit');
  assert.ok(hit.counts);
  assert.ok(b.vy < -KU.C.MIN_KICK + 1e-9 && b.vy > -1300, `vy ${b.vy}`);
});

test('rising foot kicks high', () => {
  const foot = still(250, 800);
  foot.vy = -600;
  const b = KU.makeBall('classic', 250, 800 - KU.C.FOOT_R - 42 + 2);
  b.vy = 1500;
  KU.collideFoot(b, foot);
  assert.ok(b.vy < -1600, `vy ${b.vy}`);
});

test('kick never exceeds MAX_UP', () => {
  const foot = still(250, 800);
  foot.vy = -5000;
  const b = KU.makeBall('classic', 250, 800 - KU.C.FOOT_R - 42 + 2);
  b.vy = 2500;
  KU.collideFoot(b, foot);
  assert.ok(b.vy >= -KU.C.MAX_UP - 1e-9, `vy ${b.vy}`);
});

test('no hit when apart', () => {
  const b = KU.makeBall('classic', 250, 300);
  b.vy = 500;
  assert.equal(KU.collideFoot(b, still(250, 800)), null);
});

test('side wall reflects', () => {
  const b = KU.makeBall('classic', 30, 300);
  b.vx = -400;
  const ev = KU.stepBall(b, 0.01, world);
  assert.ok(ev.wall);
  assert.ok(b.vx > 0);
  assert.ok(b.x >= b.r);
});

test('ground flag', () => {
  const b = KU.makeBall('classic', 250, world.ground - 43);
  b.vy = 800;
  const ev = KU.stepBall(b, 0.01, world);
  assert.ok(ev.ground);
});

test('fast foot does not tunnel', () => {
  // Ball hovering still; in one long frame the foot sweeps from below the ball
  // to well above it, so its start and end positions both miss the ball.
  const b = KU.makeBall('classic', 250, 700);
  b.vy = 0; b.g = 0;
  const from = { x: 250, y: 700 + 42 + KU.C.FOOT_R + 15, ang: 0 };
  const frameDt = 1 / 12;
  const to = { x: 250, y: from.y - 2200 * frameDt, ang: 0 };
  assert.equal(KU.collideFoot(KU.makeBall('classic', 250, 700), { ...to, vx: 0, vy: 0 }), null);
  const res = KU.stepFrame(b, from, to, frameDt, world);
  assert.ok(res.hits.length >= 1, 'expected the sweep to hit the ball');
  assert.ok(b.vy < 0);
});

test('clampDt caps big gaps', () => {
  assert.equal(KU.clampDt(5), 1 / 30);
  assert.equal(KU.clampDt(0.01), 0.01);
  assert.equal(KU.clampDt(-1), 0);
});

// ---------- Task 2: tricks, scoring, levels ----------

function circle(tr, ball, degrees, radius = 150, steps = 120) {
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI / 2 + (degrees * Math.PI / 180) * (i / steps);
    tr.sample({ x: ball.x + Math.cos(a) * radius, y: ball.y + Math.sin(a) * radius }, ball);
  }
}

test('one full circle is around the world', () => {
  const tr = new KU.TrickTracker();
  const ball = KU.makeBall('classic', 250, 600);
  circle(tr, ball, 360);
  assert.deepEqual(tr.touch().map(t => t.id), ['atw']);
});

test('two full circles is a double around the world only', () => {
  const tr = new KU.TrickTracker();
  const ball = KU.makeBall('classic', 250, 600);
  circle(tr, ball, -720, 150, 240);
  assert.deepEqual(tr.touch().map(t => t.id), ['datw']);
});

test('half a circle is no trick', () => {
  const tr = new KU.TrickTracker();
  const ball = KU.makeBall('classic', 250, 600);
  circle(tr, ball, 180);
  assert.deepEqual(tr.touch(), []);
});

test('back and forth wiggle is no trick', () => {
  const tr = new KU.TrickTracker();
  const ball = KU.makeBall('classic', 250, 600);
  for (let k = 0; k < 6; k++) { circle(tr, ball, 120); circle(tr, ball, -120); }
  assert.deepEqual(tr.touch(), []);
});

test('tracker resets after a touch', () => {
  const tr = new KU.TrickTracker();
  const ball = KU.makeBall('classic', 250, 600);
  circle(tr, ball, 360);
  tr.touch();
  assert.deepEqual(tr.touch(), []);
});

test('ball fully above the screen is a sky kick', () => {
  const tr = new KU.TrickTracker();
  const ball = KU.makeBall('classic', 250, -50);
  tr.markSky(ball);
  assert.deepEqual(tr.touch().map(t => t.id), ['sky']);
  const low = KU.makeBall('classic', 250, -30);
  tr.markSky(low);
  assert.deepEqual(tr.touch(), []);
});

test('trick multiplier grows every 25 touches up to 5', () => {
  assert.equal(KU.trickMult(0), 1);
  assert.equal(KU.trickMult(24), 1);
  assert.equal(KU.trickMult(50), 3);
  assert.equal(KU.trickMult(500), 5);
});

test('30 levels with unique ids and known kinds', () => {
  assert.equal(KU.LEVELS.length, 30);
  assert.equal(new Set(KU.LEVELS.map(l => l.id)).size, 30);
  for (const l of KU.LEVELS) {
    assert.ok(['juggle', 'targets', 'blocks', 'tricks'].includes(l.kind), l.id);
    assert.ok(l.goal > 0, l.id);
    if (l.kind === 'targets' || l.kind === 'blocks') assert.equal(l.items.length, l.goal, l.id);
  }
});

test('stars by touches: fewer is better', () => {
  const lvl = { starBy: 'touches', stars: [12, 8] };
  assert.equal(KU.levelStars(lvl, { touches: 8, tricks: 0 }), 3);
  assert.equal(KU.levelStars(lvl, { touches: 12, tricks: 0 }), 2);
  assert.equal(KU.levelStars(lvl, { touches: 13, tricks: 0 }), 1);
});

test('stars by tricks: more is better', () => {
  const lvl = { starBy: 'tricks', stars: [1, 3] };
  assert.equal(KU.levelStars(lvl, { touches: 50, tricks: 0 }), 1);
  assert.equal(KU.levelStars(lvl, { touches: 50, tricks: 1 }), 2);
  assert.equal(KU.levelStars(lvl, { touches: 50, tricks: 4 }), 3);
});

test('ball bounces off a block', () => {
  const block = { x: 250, y: 300, w: 96, h: 40 };
  const down = KU.makeBall('classic', 250, 300 - 20 - 40);
  down.vy = 900;
  assert.ok(KU.collideBlock(down, block));
  assert.ok(down.vy < 0);
  const up = KU.makeBall('classic', 250, 300 + 20 + 40);
  up.vy = -900;
  assert.ok(KU.collideBlock(up, block));
  assert.ok(up.vy > 0);
  const far = KU.makeBall('classic', 250, 600);
  assert.equal(KU.collideBlock(far, block), false);
});

test('ball collects a target it passes through', () => {
  const w = { w: 500, h: 1000, ground: 960 };
  const t = { x: 0.5, y: 0.3 };
  assert.ok(KU.targetHit(KU.makeBall('classic', 250, 310), t, w));
  assert.equal(KU.targetHit(KU.makeBall('classic', 250, 500), t, w), false);
});
