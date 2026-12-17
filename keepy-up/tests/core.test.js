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
