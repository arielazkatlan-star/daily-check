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
  // No help from a still foot: the ball comes back at E × its speed, so it dies out.
  assert.ok(b.vy < -700 && b.vy > -900, `vy ${b.vy}`);
});

test('a faster swipe kicks harder', () => {
  const kick = fvy => {
    const foot = still(250, 800);
    foot.vy = fvy;
    const b = KU.makeBall('classic', 250, 800 - KU.C.FOOT_R - 42 + 2);
    b.vy = 1500;
    KU.collideFoot(b, foot);
    assert.ok(b.vy >= -KU.C.MAX_UP - 1e-9, `vy ${b.vy}`);
    return b.vy;
  };
  const soft = kick(-1400), hard = kick(-2200);
  assert.ok(hard < soft - 600, `soft ${soft} hard ${hard}`);
});

test('ball resting on a still foot is not a touch', () => {
  const foot = still(250, 800);
  const b = KU.makeBall('classic', 250, 800 - KU.C.FOOT_R - 42 + 2);
  b.vy = 40;
  const hit = KU.collideFoot(b, foot);
  assert.ok(hit, 'still in contact');
  assert.equal(hit.counts, false);
  assert.ok(b.vy > -100, `vy ${b.vy}`);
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

// ---------- Task 3: save, shop, missions ----------

test('defaults own the free items and nothing else', () => {
  const s = KU.defaultSave();
  assert.equal(s.coins, 0);
  for (const cat of Object.keys(KU.SHOP)) {
    const free = KU.SHOP[cat].filter(i => i.price === 0).map(i => i.id);
    assert.deepEqual(s.owned[cat], free, cat);
    assert.equal(s.eq[cat], free[0], cat);
  }
});

test('loadSave tolerates junk', () => {
  assert.deepEqual(KU.loadSave('{bad'), KU.defaultSave());
  assert.deepEqual(KU.loadSave(null), KU.defaultSave());
  assert.deepEqual(KU.loadSave('42'), KU.defaultSave());
  assert.equal(KU.loadSave('{"coins":-5}').coins, 0);
  assert.equal(KU.loadSave('{"coins":"lots"}').coins, 0);
});

test('loadSave keeps coins and drops unknown ids', () => {
  const raw = JSON.stringify({
    coins: 500, best: 77,
    owned: { ball: ['classic', 'beach', 'nope'] },
    eq: { ball: 'nope', bg: 'park' },
    levels: { L1: 3, L2: 9, ZZ: 2 }
  });
  const s = KU.loadSave(raw);
  assert.equal(s.coins, 500);
  assert.equal(s.best, 77);
  assert.deepEqual(s.owned.ball, ['classic', 'beach']);
  assert.equal(s.eq.ball, 'classic');
  assert.deepEqual(s.levels, { L1: 3 });
});

test('dateKey is local YYYY-MM-DD', () => {
  assert.equal(KU.dateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('daily missions are stable for a day and distinct', () => {
  const a = KU.dailyMissions('2026-12-17'), b = KU.dailyMissions('2026-12-17');
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  assert.equal(new Set(a.map(m => m.id)).size, 3);
  for (const m of a) { assert.equal(m.progress, 0); assert.equal(m.claimed, false); assert.ok(m.goal > 0 && m.reward > 0); }
});

test('missionEvent caps progress and resets on a new day', () => {
  const s = KU.defaultSave();
  KU.missionEvent(s, 'juggles', 0, '2026-12-17');
  const evs = s.missions.list.map(m => m.ev);
  const ev = evs.find(e => e !== 'points') || evs[0];
  KU.missionEvent(s, ev, 100000, '2026-12-17');
  const m = s.missions.list.find(x => x.ev === ev);
  assert.equal(m.progress, m.goal);
  KU.missionEvent(s, ev, 1, '2026-12-18');
  assert.equal(s.missions.day, '2026-12-18');
  assert.ok(s.missions.list.every(x => x.progress <= 1));
});

test('points mission keeps the best single run', () => {
  const s = KU.defaultSave();
  s.missions = { day: '2026-12-17', list: [{ id: 'points', ev: 'points', label: 'x', goal: 50, reward: 90, progress: 0, claimed: false }] };
  KU.missionEvent(s, 'points', 30, '2026-12-17');
  KU.missionEvent(s, 'points', 20, '2026-12-17');
  assert.equal(s.missions.list[0].progress, 30);
});

test('claimMission pays once, only when done', () => {
  const s = KU.defaultSave();
  s.missions = { day: '2026-12-17', list: [{ id: 'runs', ev: 'runs', label: 'x', goal: 3, reward: 30, progress: 2, claimed: false }] };
  assert.equal(KU.claimMission(s, 0), false);
  s.missions.list[0].progress = 3;
  assert.equal(KU.claimMission(s, 0), true);
  assert.equal(s.coins, 30);
  assert.equal(KU.claimMission(s, 0), false);
  assert.equal(s.coins, 30);
});

test('buy and equip', () => {
  const s = KU.defaultSave();
  const beach = KU.findById(KU.BALLS, 'beach');
  assert.equal(KU.buy(s, 'ball', 'beach'), false);
  s.coins = beach.price + 5;
  assert.equal(KU.equip(s, 'ball', 'beach'), false);
  assert.equal(KU.buy(s, 'ball', 'beach'), true);
  assert.equal(s.coins, 5);
  assert.ok(s.owned.ball.includes('beach'));
  assert.equal(KU.buy(s, 'ball', 'beach'), false);
  assert.equal(KU.equip(s, 'ball', 'beach'), true);
  assert.equal(s.eq.ball, 'beach');
});

test('level targets and blocks stay clear of the score at the top', () => {
  for (const l of KU.LEVELS) for (const it of l.items || []) assert.ok(it.y >= 0.2 && it.y <= 0.6, `${l.id} y=${it.y}`);
});

test('night stadium is the free default field', () => {
  assert.equal(KU.defaultSave().eq.bg, 'stadium');
});

test('old saves on the park move to the night stadium and keep the park', () => {
  const s = KU.loadSave(JSON.stringify({ v: 1, coins: 9, owned: { bg: ['park'] }, eq: { bg: 'park' } }));
  assert.equal(s.eq.bg, 'stadium');
  assert.ok(s.owned.bg.includes('park') && s.owned.bg.includes('stadium'));
  const s2 = KU.loadSave(JSON.stringify({ v: 2, owned: { bg: ['stadium', 'park'] }, eq: { bg: 'park' } }));
  assert.equal(s2.eq.bg, 'park');
});

// ---------- v4: the player faces you ----------

const B = KU.BODY;
const W = { w: 600, h: 1000, ground: 940 };
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const r0 = () => KU.makeBall('classic', 0, 0).r;

test('3D leg keeps bone lengths and bends the knee toward you', () => {
  const hip = { x: 270, y: B.HIP_Y, z: 0 }, ankle = { x: 260, y: B.HIP_Y + 240, z: B.DEPTH };
  const leg = KU.solveLeg3(hip, ankle, B.THIGH, B.SHIN, { x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(d3(hip, leg.knee) - B.THIGH) < 1e-6);
  assert.ok(Math.abs(d3(leg.knee, leg.ankle) - B.SHIN) < 1e-6);
  assert.ok(d3(leg.ankle, ankle) < 1e-6, 'reachable ankle is kept');
  const t = (leg.knee.y - hip.y) / (ankle.y - hip.y);
  assert.ok(leg.knee.z > hip.z + (ankle.z - hip.z) * t, 'knee comes forward');
});

test('3D leg straightens toward an ankle out of reach', () => {
  const hip = { x: 270, y: B.HIP_Y, z: 0 };
  const leg = KU.solveLeg3(hip, { x: 270, y: 2000, z: 0 }, B.THIGH, B.SHIN, { x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(d3(hip, leg.ankle) - (B.THIGH + B.SHIN)) < 1e-6);
});

test('the same foot keeps juggling across his middle; he steps along', () => {
  const body = KU.newBody(300);
  assert.equal(body.side, -1, 'starts on his right foot (your left)');
  const [, inner] = KU.footRange(300, -1), foot = { x: inner + 30, y: 850, ang: 0 };
  KU.followBody(body, foot, 1 / 60, W);
  KU.reachFoot(foot, body);
  assert.equal(body.side, -1, 'still the same foot');
  assert.ok(body.x >= 330, `stepped toward it: ${body.x}`);
  assert.ok(Math.abs(foot.x - (inner + 30)) < 1e-6, 'the foot stays where it was put');
});

test('he steps so a low foot still reaches the finger', () => {
  // Low down the leg is nearly straight, so it reaches less far sideways than OUT.
  const body = KU.newBody(300), x = 300 - B.HIP_W - 80, y = 853;
  const foot = { x, y, ang: 0, z: KU.zOf(y) };
  KU.followBody(body, foot, 1 / 60, W);
  KU.reachFoot(foot, body);
  assert.ok(Math.abs(foot.x - x) < 1e-6 && Math.abs(foot.y - y) < 1e-6, `foot moved to ${foot.x}, ${foot.y}`);
  assert.ok(body.x < 300, 'stepped toward it');
});

test('he hops after a foot that goes past his reach', () => {
  const body = KU.newBody(300);
  const foot = { x: 120, y: 850, ang: 0 };
  KU.followBody(body, foot, 1 / 60, W);
  const hip = KU.hipOf(body, body.side);
  assert.ok(foot.x >= hip.x - B.OUT - 1e-6, 'foot within reach');
  assert.ok(body.vx < 0, 'hopped left');
});

test('reachFoot keeps the ankle within the leg', () => {
  const body = KU.newBody(300);
  const foot = { x: 100, y: 400, ang: 0 };
  KU.reachFoot(foot, body);
  const hip = KU.hipOf(body, body.side);
  assert.ok(d3({ ...hip, z: 0 }, KU.ankleWorld(foot)) <= (B.THIGH + B.SHIN) * B.REACH + 1e-6);
  assert.ok(foot.x >= hip.x - B.OUT - 1e-6);
});

test('pose: head over neck over hips, and the knee rises with the foot', () => {
  const body = KU.newBody(300);
  const low = KU.pose(body, { x: 262, y: B.LOW, ang: 0 }, { x: 335, y: B.FOOT_REST, z: 0 });
  assert.ok(low.head.y < low.neck.y && low.neck.y < low.base.y);
  const high = KU.pose(body, { x: 262, y: B.TOP, ang: 0 }, { x: 335, y: B.FOOT_REST, z: 0 });
  assert.ok(high.legs.A.knee.y < low.legs.A.knee.y, 'knee rises with the foot');
});

test('a raised thigh never points above level, and the knee stays over the foot', () => {
  const body = KU.newBody(300), hip = KU.hipOf(body, body.side);
  let last = Infinity;
  for (let y = B.LOW; y >= B.TOP; y -= 10) {
    const foot = { x: hip.x - 8, y, ang: 0 };
    KU.reachFoot(foot, body);
    foot.z = KU.zOf(foot.y);
    const P = KU.pose(body, foot, { x: 335, y: B.FOOT_REST, z: 0 }), k = P.legs.A.knee, h = P.legs.A.hip;
    assert.ok(k.y - B.PERSP * k.z >= h.y - 2, `foot ${y}: knee above his hip`);
    assert.ok(Math.abs(k.x - h.x) <= 15, `foot ${y}: knee juts ${k.x - h.x} sideways`);
    assert.ok(k.y <= last + 1e-6, `foot ${y}: knee rises with the foot`);
    last = k.y;
  }
});

test('a glancing touch spins the ball and slows its slide', () => {
  const foot = { x: 300, y: 800, vx: 0, vy: 0, ang: 0 };
  const b = KU.makeBall('classic', 300, 800 - KU.C.FOOT_R - r0() + 2);
  b.vy = 900; b.vx = 600; b.spin = 0;
  KU.collideFoot(b, foot);
  assert.ok(b.spin !== 0, 'picked up spin');
  assert.ok(b.vx < 600 && b.vx > 0, `vx ${b.vx}`);
  // Rolling without slipping is the limit: contact point speed ~0 or friction-capped.
  const slip = b.vx - b.spin * b.r;
  assert.ok(Math.abs(slip) <= 600, `slip ${slip}`);
});

test('backspin lifts a ball moving sideways (Magnus)', () => {
  const a = KU.makeBall('classic', 300, 500), b = KU.makeBall('classic', 300, 500);
  a.vx = b.vx = 1200; a.vy = b.vy = 0;
  a.spin = 0; b.spin = -25;
  for (let i = 0; i < 20; i++) { KU.stepBall(a, 0.01, W); KU.stepBall(b, 0.01, W); }
  assert.ok(b.y < a.y - 1, `spin ${b.y} plain ${a.y}`);
});

test('moving the foot right sends the ball right', () => {
  const foot = { x: 300, y: 800, vx: 600, vy: -300, ang: KU.footTilt(600) };
  const b = KU.makeBall('classic', 300, 800 - KU.C.FOOT_R - r0() + 2);
  b.vy = 900;
  KU.collideFoot(b, foot);
  assert.ok(b.vx > 0, `vx ${b.vx}`);
});

test('gravity is real for his size', () => {
  // He is about 614 units tall, a 1.8 m player: 9.81 m/s² in those units.
  assert.ok(Math.abs(KU.C.G / (9.81 * 614 / 1.8) - 1) < 0.02, `G ${KU.C.G}`);
});

test('a soft touch gives a soft bounce', () => {
  // A gently rising boot under a slow ball: restitution and the boot's speed, no free pop.
  const foot = { x: 300, y: 800, vx: 0, vy: -300, ang: 0 };
  const b = KU.makeBall('classic', 300, 800 - KU.C.FOOT_R - r0() + 2);
  b.vy = 200;
  KU.collideFoot(b, foot);
  assert.ok(b.vy > -700 && b.vy < -300, `vy ${b.vy}`);
});

const landOn = (x, vy) => {
  const b = KU.makeBall('classic', x, 800 - KU.C.FOOT_R - r0() + 2);
  b.vy = vy; b.vx = 0; b.spin = 0;
  KU.collideFoot(b, { x: 300, y: 800, vx: 0, vy: 0, ang: 0 });
  return b;
};

test('a ball landing near the toe glances off toward the toe', () => {
  assert.ok(landOn(320, 1500).vx > 60, 'right of the middle goes right');
  assert.ok(landOn(280, 1500).vx < -60, 'left of the middle goes left');
  assert.ok(Math.abs(landOn(300, 1500).vx) < 1e-6, 'the middle goes straight up');
});

test('glancing off the instep scales with the landing speed', () => {
  const slow = landOn(320, 600), fast = landOn(320, 1800);
  const a = slow.vx / -slow.vy, b = fast.vx / -fast.vy;
  assert.ok(Math.abs(a / b - 1) < 0.1, `slow ${a} fast ${b}`);
});

test('a kick gives the ball backspin you can see', () => {
  const b = landOn(300, 1500);
  assert.ok(b.roll > 0, `roll ${b.roll}`);
  KU.stepBall(b, 0.1, W);
  assert.ok(b.rollAng > 0, `rollAng ${b.rollAng}`);
});

test('a touch reports how hard the ball met the boot', () => {
  const b = KU.makeBall('classic', 300, 800 - KU.C.FOOT_R - r0() + 2);
  b.vy = 1200;
  const hit = KU.collideFoot(b, { x: 300, y: 800, vx: 0, vy: -400, ang: 0 });
  assert.ok(Math.abs(hit.speed - 1600) < 1e-6, `speed ${hit.speed}`);
});

test('screen edges bounce the ball back softly', () => {
  const b = KU.makeBall('classic', W.w + 10, 500);
  b.vx = 1000; b.vy = 0;
  KU.stepBall(b, 0.001, W);
  assert.ok(Math.abs(b.vx + 500) < 5, `vx ${b.vx}`);
});

test('every kit dresses the whole player', () => {
  const hex = /^#[0-9a-f]{6}$/i;
  for (const k of KU.KITS) {
    for (const f of ['shirt', 'trim', 'shorts', 'sock', 'stripe']) assert.match(k[f], hex, `${k.id}.${f}`);
    if (k.pattern) assert.ok(['stripes', 'hoops'].includes(k.pattern) && hex.test(k.alt), k.id);
  }
});

test('the juggling boot can reach its whole range', () => {
  const body = KU.newBody(300);
  for (const y of [B.LOW, (B.LOW + B.TOP) / 2, B.TOP]) {
    const hip = KU.hipOf(body, body.side), foot = { x: hip.x, y, ang: 0 };
    KU.reachFoot(foot, body);
    assert.ok(Math.abs(foot.y - y) < 1e-6, `y ${y} moved to ${foot.y}`);
  }
});
