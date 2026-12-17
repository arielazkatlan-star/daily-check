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

test('gentle lift gets the minimum kick', () => {
  const foot = still(250, 800);
  foot.vy = -200;
  const b = KU.makeBall('classic', 250, 800 - KU.C.FOOT_R - 42 + 2);
  b.vy = 300;
  const hit = KU.collideFoot(b, foot);
  assert.ok(hit && hit.counts);
  assert.ok(b.vy <= -KU.C.MIN_KICK + 1e-9, `vy ${b.vy}`);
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

// ---------- v3: the player ----------

const B = KU.BODY;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('leg IK keeps bone lengths and bends the knee forward', () => {
  const hip = { x: 200, y: B.HIP_Y }, ankle = { x: 300, y: 860 };
  const leg = KU.solveLeg(hip, ankle, B.THIGH, B.SHIN);
  assert.ok(Math.abs(dist(hip, leg.knee) - B.THIGH) < 1e-6);
  assert.ok(Math.abs(dist(leg.knee, leg.ankle) - B.SHIN) < 1e-6);
  assert.ok(dist(leg.ankle, ankle) < 1e-6, 'reachable ankle is kept');
  // The knee is in front of the line from hip to ankle (the player faces right).
  const lineX = hip.x + (ankle.x - hip.x) * ((leg.knee.y - hip.y) / (ankle.y - hip.y));
  assert.ok(leg.knee.x > lineX, `knee ${leg.knee.x} line ${lineX}`);
});

test('leg IK straightens toward an ankle out of reach', () => {
  const hip = { x: 200, y: B.HIP_Y }, far = { x: 900, y: B.HIP_Y };
  const leg = KU.solveLeg(hip, far, B.THIGH, B.SHIN);
  assert.ok(dist(hip, leg.ankle) <= B.THIGH + B.SHIN + 1e-6);
  assert.ok(dist(hip, leg.ankle) > (B.THIGH + B.SHIN) * 0.99);
  assert.ok(Math.abs(leg.ankle.y - B.HIP_Y) < 1e-6, 'points at the target');
});

test('body hops after a foot that runs ahead', () => {
  const world = { w: 900, h: 1000, ground: 940 };
  const body = KU.newBody(150);
  const foot = { x: 700, y: 800, ang: 0 };
  KU.followBody(body, foot, 1 / 60, world);
  const a = KU.ankleOf(foot), reach = KU.legReachX(a.y, B.HIP_Y);
  assert.ok(a.x - body.x <= reach + 1e-6, 'foot is within reach');
  assert.ok(body.vx > 0, 'moved right');
});

test('body steps back when the foot comes under it', () => {
  const world = { w: 900, h: 1000, ground: 940 };
  const body = KU.newBody(300);
  const foot = { x: 320, y: 800, ang: 0 };
  KU.followBody(body, foot, 1 / 60, world);
  const a = KU.ankleOf(foot);
  assert.ok(a.x - body.x >= KU.legMinX(a.y, B.HIP_Y) - 1e-6, 'foot kept in front');
  assert.ok(body.vx < 0, 'moved left');
});

test('body stands still for small foot moves', () => {
  const world = { w: 900, h: 1000, ground: 940 };
  const foot = { x: 400, y: 800, ang: 0 };
  const a = KU.ankleOf(foot);
  const mid = (KU.legMinX(a.y, B.HIP_Y) + KU.legReachX(a.y, B.HIP_Y)) / 2;
  const body = KU.newBody(a.x - mid);
  const x0 = body.x;
  foot.x += 12;
  KU.followBody(body, foot, 1 / 60, world);
  assert.equal(body.x, x0);
});

test('a low foot keeps the knee behind the ball', () => {
  const world = { w: 900, h: 1000, ground: 940 };
  for (const y of [600, 700, 800, 880, 915]) {
    const body = KU.newBody(400);
    const foot = { x: 420, y, ang: 0 };
    KU.followBody(body, foot, 1 / 60, world);
    KU.reachFoot(foot, body);
    const p = KU.pose(body, foot);
    // With the foot on the grass the leg is nearly straight, so the knee can only sit a little back.
    assert.ok(p.knee.x <= p.ankle.x - (y < 900 ? 40 : 5), `y ${y}: knee ${p.knee.x} ankle ${p.ankle.x}`);
  }
});

test('pose keeps the boot on the leg', () => {
  const body = KU.newBody(200);
  const foot = { x: 380, y: 780, ang: 0.1 };
  KU.reachFoot(foot, body);
  const p = KU.pose(body, foot);
  assert.ok(dist(p.ankle, KU.ankleOf(foot)) < 1e-6);
  assert.ok(p.head.y < p.neck.y && p.neck.y < p.hip.y, 'head above neck above hip');
  const kinds = p.parts.map(q => q.kind).sort();
  assert.deepEqual(kinds, ['chest', 'head', 'thigh']);
});

test('reachFoot pulls a foot back into reach', () => {
  const body = KU.newBody(100);
  const foot = { x: 800, y: 700, ang: 0 };
  KU.reachFoot(foot, body);
  const hip = KU.hipOf(body), a = KU.ankleOf(foot);
  assert.ok(dist(hip, a) <= (B.THIGH + B.SHIN) * B.REACH + 1e-6);
});

const part = (kind, ax, ay, bx, by, r) => ({ kind, ax, ay, bx, by, r });

test('header bounces with no help and counts', () => {
  const head = part('head', 250, 400, 250, 400, B.HEAD_R);
  const b = KU.makeBall('classic', 250, 400 - B.HEAD_R - b0r() + 2);
  b.vy = 1200;
  const hit = KU.collideCapsule(b, head, { ax: 0, ay: 0, bx: 0, by: 0 });
  assert.ok(hit && hit.counts);
  assert.equal(hit.part, 'head');
  assert.ok(b.vy < 0 && b.vy > -1200, `vy ${b.vy}`);
});
function b0r() { return KU.makeBall('classic', 0, 0).r; }

test('rising thigh pops the ball up', () => {
  const thigh = part('thigh', 150, 700, 280, 690, 22);
  const b = KU.makeBall('classic', 250, 692 - 22 - b0r() + 2);
  b.vy = 200;
  const hit = KU.collideCapsule(b, thigh, { ax: 0, ay: -100, bx: 0, by: -500 });
  assert.ok(hit && hit.counts, 'a lift counts');
  assert.ok(b.vy <= -KU.C.MIN_KICK * 0.8, `vy ${b.vy}`);
});

test('ball resting on a still head is not a touch', () => {
  const head = part('head', 250, 400, 250, 400, B.HEAD_R);
  const b = KU.makeBall('classic', 250, 400 - B.HEAD_R - b0r() + 2);
  b.vy = 60;
  const hit = KU.collideCapsule(b, head, { ax: 0, ay: 0, bx: 0, by: 0 });
  assert.ok(hit);
  assert.equal(hit.counts, false);
});

test('stepFrame reports hits on the body', () => {
  const head = part('head', 250, 400, 250, 400, B.HEAD_R);
  const b = KU.makeBall('classic', 250, 250);
  b.vy = 1400;
  const far = { x: 100, y: 900, ang: 0 };
  const res = KU.stepFrame(b, far, far, 1 / 10, world, null, [head], [head]);
  assert.ok(res.hits.some(h => h.part === 'head' && h.counts), JSON.stringify(res.hits));
  assert.ok(b.vy < 0);
});

test('header, knee up and chest are tricks; a foot touch is not', () => {
  const tr = new KU.TrickTracker();
  assert.deepEqual(tr.touch('head').map(t => t.id), ['head']);
  assert.deepEqual(tr.touch('thigh').map(t => t.id), ['thigh']);
  assert.deepEqual(tr.touch('chest').map(t => t.id), ['chest']);
  assert.deepEqual(tr.touch('foot'), []);
  assert.deepEqual(tr.touch(), []);
});

test('every kit dresses the whole player', () => {
  const hex = /^#[0-9a-f]{6}$/i;
  for (const k of KU.KITS) {
    for (const f of ['shirt', 'trim', 'shorts', 'sock', 'stripe']) assert.match(k[f], hex, `${k.id}.${f}`);
    if (k.pattern) assert.ok(['stripes', 'hoops'].includes(k.pattern) && hex.test(k.alt), k.id);
  }
});

test('player turns around when the foot crosses to his left', () => {
  const world = { w: 462, h: 1000, ground: 940 };
  const body = KU.newBody(40);
  assert.equal(body.dir, 1);
  const foot = { x: 110, y: 760, ang: 0 };
  KU.followBody(body, foot, 1 / 60, world);
  assert.equal(body.dir, -1, 'now faces left');
  const a = KU.ankleOf(foot, -1);
  assert.ok(body.x - a.x >= KU.legMinX(a.y, B.HIP_Y) - 1e-6, 'foot in front of him again');
  assert.ok(body.turnT > 0, 'turn animation started');
});

test('facing left mirrors the pose', () => {
  const r = KU.newBody(150), l = KU.newBody(350);
  l.dir = -1;
  const fr = { x: 330, y: 780, ang: 0.1 }, fl = { x: 170, y: 780, ang: -0.1 };
  const pr = KU.pose(r, fr), pl = KU.pose(l, fl);
  for (const k of ['knee', 'ankle', 'head', 'neck', 'sKnee']) {
    assert.ok(Math.abs((pr[k].x - 150) + (pl[k].x - 350)) < 1e-6, k + ' x mirrored');
    assert.ok(Math.abs(pr[k].y - pl[k].y) < 1e-6, k + ' y same');
  }
  assert.ok(pl.knee.x >= pl.ankle.x - 1, 'knee stays behind the ankle');
  assert.ok(pl.local, 'drawing gets the facing-right pose');
});
