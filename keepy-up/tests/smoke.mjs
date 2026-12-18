// Browser smoke test for Keepy Up. Usage: node keepy-up/tests/smoke.mjs [screenshot-dir]
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const url = pathToFileURL(path.join(here, '..', 'index.html')).href;
const out = process.argv[2] || here;

let failed = 0;
const ok = m => console.log('ok -', m);
const fail = m => { console.log('not ok -', m); failed++; };
const check = (cond, m) => (cond ? ok(m) : fail(m));
const KU_REACH = 145; // a foot's reach across, OUT + IN
const KU_TOP = 745, KU_LOW = 890; // the juggling boot's highest and lowest

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => {
  if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|Failed to load resource|ERR_/.test(m.text())) errors.push(m.text());
});

try {
  await page.goto(url);
  await page.waitForFunction(() => window.KUdebug && document.querySelector('#home.on'), null, { timeout: 5000 });
  check((await page.textContent('#home h1')).trim() === 'Keepy Up', 'home shows "Keepy Up"');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(out, 'home.png') });

  // Endless run, juggled by a simple autopilot through real mouse drags.
  await page.click('#playBtn');
  await page.waitForFunction(() => KUdebug.state.screen === 'play');
  const vp = page.viewportSize();
  let mx = vp.width / 2, my = vp.height * 0.75;
  await page.mouse.move(mx, my);
  await page.mouse.down();
  for (let i = 0; i < 200; i++) {
    const s = await page.evaluate(() => {
      const g = KUdebug.state;
      return { bx: g.ball.x, by: g.ball.y, bvy: g.ball.vy, fx: g.foot.x, fy: g.foot.y, scale: KUdebug.scale, over: !!(g.run && g.run.over) };
    });
    if (s.over) break;
    const wantY = s.bvy > 0 && s.by > 600 ? 770 : 805;
    mx = Math.min(vp.width - 2, Math.max(2, mx + (s.bx - s.fx) * s.scale));
    my = Math.min(vp.height - 2, Math.max(2, my + (wantY - s.fy) * s.scale));
    await page.mouse.move(mx, my);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  const touches = await page.evaluate(() => (KUdebug.state.run ? KUdebug.state.run.touches : -1));
  check(touches >= 1, `mouse drag juggles the ball (${touches} touches)`);
  await page.screenshot({ path: path.join(out, 'play.png') });

  // A second finger changes feet and leaves the first finger's foot where it was.
  const mt = await page.evaluate(() => {
    KUdebug.start('endless');
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), g = KUdebug.state;
    const ev = (type, id, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y, bubbles: true, cancelable: true, isPrimary: id === 11 }));
    const start = { x: g.target.x, y: g.target.y };
    ev('pointerdown', 11, 100, 600); ev('pointermove', 11, 140, 600);
    const before = { x: g.target.x, y: g.target.y }, side0 = g.body.side;
    ev('pointerdown', 12, 300, 300); ev('pointermove', 12, 200, 250); ev('pointermove', 12, 50, 200);
    const after = { x: g.target.x, y: g.target.y }, side1 = g.body.side;
    ev('pointerup', 12, 50, 200);
    ev('pointermove', 11, 160, 600);
    const still = g.target.x > after.x + 1;
    ev('pointerup', 11, 160, 600);
    return { start, before, after, side0, side1, still };
  });
  check(mt.before.x > mt.start.x + 1, 'first finger moves the foot');
  check(mt.side1 === -mt.side0 && mt.after.x === mt.before.x && mt.after.y === mt.before.y, 'a second finger changes feet and leaves the foot where it was');
  check(mt.still, 'the first finger keeps the foot after a second finger taps');

  // A finger lifted off the field (missed by the field itself) must not lock the controls.
  const unlocked = await page.evaluate(() => {
    KUdebug.start('endless');
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), g = KUdebug.state;
    const ev = (el, type, id, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y, bubbles: true, cancelable: true }));
    ev(cv, 'pointerdown', 21, 100, 600);
    ev(document.body, 'pointerup', 21, 100, 600);
    const before = g.target.x;
    ev(cv, 'pointerdown', 22, 100, 600); ev(cv, 'pointermove', 22, 160, 600); ev(cv, 'pointerup', 22, 160, 600);
    return g.target.x > before + 1;
  });
  check(unlocked, 'a finger lifted off the field does not lock the foot');

  // Feet change only when asked: dragging across him keeps the foot; far out, he hops.
  const feet = await page.evaluate(async () => {
    KUdebug.start('endless');
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), g = KUdebug.state;
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 31, pointerType: 'mouse', clientX: r.left + x, clientY: r.top + y, bubbles: true, cancelable: true }));
    const wait = ms => new Promise(res => setTimeout(res, ms));
    g.ball.g = 0; // keep the ball up so the run is still live for the next checks
    const side0 = g.body.side, x0 = g.body.x;
    ev('pointerdown', 150, 720);
    for (let x = 150; x <= 300; x += 10) { ev('pointermove', x, 720); await wait(25); }
    await wait(250);
    const side1 = g.body.side, x1 = g.body.x;
    for (let x = 300; x >= 0; x -= 15) { ev('pointermove', x, 720); await wait(25); }
    await wait(400);
    ev('pointerup', 0, 720);
    return { side0, side1, side2: g.body.side, x0, x1, hopped: g.body.x < x0 - 40 };
  });
  check(feet.side0 === -1 && feet.side1 === -1 && feet.side2 === -1, 'dragging across his middle keeps the same foot ' + JSON.stringify(feet));
  check(feet.hopped, 'moving it far to one side makes him hop that way');

  // After a high kick the foot comes back down when you move it down.
  const down = await page.evaluate(async () => {
    KUdebug.start('endless');
    const g = KUdebug.state, wait = ms => new Promise(res => setTimeout(res, ms));
    g.run.started = true; g.ball.g = 0; g.ball.x = 30; g.ball.y = 100;
    g.target.y = KU.BODY.TOP; await wait(500);
    const top = g.foot.y;
    g.target.y = KU.BODY.LOW; await wait(600);
    return { top: Math.round(top), low: Math.round(g.foot.y) };
  });
  check(down.top < KU_TOP + 10 && down.low > KU_LOW - 5, 'after a high kick the foot comes back down ' + JSON.stringify(down));

  // The switch button, the space bar and nothing else change feet.
  await page.evaluate(() => KUdebug.start('endless'));
  await page.waitForTimeout(150);
  const sw = async act => {
    const s0 = await page.evaluate(() => [KUdebug.state.body.side, KUdebug.state.body.x]);
    await act();
    await page.waitForTimeout(120);
    const s1 = await page.evaluate(() => { const g = KUdebug.state; return [g.body.side, g.body.x, g.run.started, Math.abs(g.foot.x - g.target.x)]; });
    return { flipped: s1[0] === -s0[0], moved: Math.abs(s1[1] - s0[1]), started: s1[2], offFinger: s1[3] };
  };
  const btn = await sw(() => page.click('#footBtn'));
  check(btn.flipped && btn.offFinger < 2, 'the switch button changes feet and the new foot comes to the finger ' + JSON.stringify(btn));
  check(btn.started === false, 'switching before the ball is released keeps it waiting');
  await page.focus('#footBtn');
  const key = await sw(() => page.keyboard.press('Space'));
  check(key.flipped, 'space changes feet once, even with the button focused ' + JSON.stringify(key));
  await page.evaluate(() => document.activeElement.blur());
  const key2 = await sw(() => page.keyboard.press('Space'));
  check(key2.flipped, 'space changes feet ' + JSON.stringify(key2));
  const rapid = await sw(async () => { for (let i = 0; i < 5; i++) await page.click('#footBtn'); });
  check(rapid.flipped && rapid.moved <= KU_REACH, 'five quick presses alternate feet without a jump ' + JSON.stringify(rapid));
  await page.evaluate(() => { KUdebug.state.run.started = true; document.getElementById('pauseBtn').click(); });
  const whilePaused = await sw(() => page.keyboard.press('Space'));
  check(!whilePaused.flipped, 'switching is ignored while paused');
  await page.evaluate(() => KUdebug.home());

  // The ball travels in front of him, so only the kicking foot meets it: not his
  // raised knee above that foot, and not his head under the waiting ball.
  const firstPart = setup => page.evaluate(async setup => {
    KUdebug.start('endless');
    await new Promise(r => setTimeout(r, 200));
    const g = KUdebug.state, orig = KU.stepFrame;
    let part = null;
    KU.stepFrame = function (...a) { const res = orig.apply(this, a); if (!part && res.hits.length) part = res.hits[0].part; return res; };
    if (setup === 'raised') {
      g.target.x = g.foot.x; g.target.y = 800;
      await new Promise(r => setTimeout(r, 300));
      g.ball.x = g.foot.x; g.ball.y = 300;
    }
    g.run.started = true;
    for (let i = 0; i < 100 && !part && !g.run.over; i++) await new Promise(r => setTimeout(r, 16));
    KU.stepFrame = orig;
    return part;
  }, setup);
  const raised = await firstPart('raised');
  check(raised === 'foot', `a ball dropped on his raised foot meets the foot (got ${raised})`);
  const waiting = await firstPart('start');
  check(waiting === 'foot', `the waiting ball drops onto his foot (got ${waiting})`);

  // Resizing mid-run keeps the ball and foot inside the field.
  await page.setViewportSize({ width: 900, height: 500 });
  await page.waitForTimeout(300);
  const inside = await page.evaluate(() => {
    const g = KUdebug.state, w = KUdebug.world;
    return g.ball.x >= g.ball.r - 0.01 && g.ball.x <= w.w - g.ball.r + 0.01 && g.foot.x >= 0 && g.foot.x <= w.w;
  });
  check(inside, 'resize keeps ball and foot inside the field');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);

  // Leaving the app pauses the run.
  const paused = await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    return KUdebug.state.screen;
  });
  check(paused === 'pause', 'hidden page pauses the run');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });

  // Level and shop screens render.
  await page.evaluate(() => KUdebug.start('level', 'L21'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, 'level.png') });
  check(await page.evaluate(() => KUdebug.state.run.blocks.length === 6), 'blocks level has its blocks');
  await page.evaluate(() => KUdebug.home());
  await page.click('#shopBtn');
  await page.waitForSelector('#shop.on .item');
  check((await page.$$('#shop .item')).length === 10, 'shop lists 10 balls');
  await page.screenshot({ path: path.join(out, 'shop.png') });
  await page.evaluate(() => KUdebug.home());
  await page.click('#levelsBtn');
  await page.waitForSelector('#levels.on .lvt');
  check((await page.$$('#levels .lvt')).length === 30, 'level select shows 30 levels');
  await page.screenshot({ path: path.join(out, 'levels.png') });

  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) {
  fail('crashed: ' + e.message);
} finally {
  await browser.close();
}
console.log(failed ? `# fail ${failed}` : '# all passed');
process.exit(failed ? 1 : 0);
