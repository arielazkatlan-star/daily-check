/* Keepy Up — drawing, input, sound and screens. The rules live in core.js (window.KU). */
{
  'use strict';
  const $ = id => document.getElementById(id);
  const stage = $('stage'), cv = $('cv'), ctx = cv.getContext('2d');
  const STORE = 'keepyup.v1';
  const TAU = Math.PI * 2;
  const SENS = { mouse: 1, pen: 1.2, touch: 1.35 };
  const FONT = '"Saira Condensed", "Arial Narrow", "Roboto Condensed", system-ui, sans-serif';

  let save = KU.defaultSave();
  const world = { w: 500, h: 1000, ground: 940 };
  let scale = 1, dpr = 1, bgCache = null, bgKey = '', fontsReady = 0;

  const G = {
    screen: 'home',
    run: null,
    ball: KU.makeBall('classic', 250, 320),
    foot: { x: 250, y: 640, ang: 0 },
    prevFoot: { x: 250, y: 640, ang: 0 },
    target: { x: 250, y: 640 },
    body: KU.newBody(250),
    rest: { x: 280, y: 880, z: 0 },
    pose: null,
    fvx: 0,
    tracker: new KU.TrickTracker(),
    popups: [], parts: [], flakes: [],
    time: 0, lastTouch: -1,
    pointer: null,
    keys: {}
  };

  // ---------- saving ----------

  function persist() { try { localStorage.setItem(STORE, JSON.stringify(save)); } catch (e) { /* private mode */ } }
  function stored() { try { const raw = localStorage.getItem(STORE); return raw ? KU.loadSave(raw) : null; } catch (e) { return null; } }
  const today = () => KU.dateKey(new Date());
  const item = (cat, id) => KU.findById(KU.SHOP[cat], id);

  // ---------- sound ----------

  const sfx = (() => {
    let ac = null;
    function a() {
      if (!save.set.sound) return null;
      if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    }
    function tone(f0, f1, dur, type, vol, delay = 0) {
      const x = a(); if (!x) return;
      const t = x.currentTime + delay, o = x.createOscillator(), g = x.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(x.destination); o.start(t); o.stop(t + dur + 0.03);
    }
    function noise(dur, vol, hp) {
      const x = a(); if (!x) return;
      const n = Math.floor(x.sampleRate * dur), buf = x.createBuffer(1, n, x.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const s = x.createBufferSource(), f = x.createBiquadFilter(), g = x.createGain();
      s.buffer = buf; f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol;
      s.connect(f).connect(g).connect(x.destination); s.start();
    }
    return {
      unlock: () => a(),
      kick: p => { tone(150 + p * 90, 50, 0.14, 'sine', 0.6); noise(0.035, 0.25, 1600); },
      bump: () => tone(220, 110, 0.06, 'triangle', 0.12),
      trick: () => [660, 880, 1320].forEach((f, i) => tone(f, f * 1.01, 0.12, 'triangle', 0.2, i * 0.07)),
      target: () => { tone(880, 1560, 0.16, 'sine', 0.28); tone(1320, 1760, 0.12, 'sine', 0.12, 0.05); },
      block: () => { tone(300, 170, 0.09, 'square', 0.1); noise(0.06, 0.18, 700); },
      over: () => tone(420, 130, 0.5, 'triangle', 0.26),
      win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.18, 'triangle', 0.22, i * 0.09)),
      coin: () => { tone(1200, 1200, 0.07, 'sine', 0.2); tone(1650, 1650, 0.1, 'sine', 0.2, 0.07); },
      click: () => tone(640, 520, 0.04, 'sine', 0.12)
    };
  })();
  function buzz(ms) { if (save.set.vibe && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* not allowed */ } } }

  // ---------- size ----------

  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    cv.width = Math.round(r.width * dpr);
    cv.height = Math.round(r.height * dpr);
    scale = r.height / 1000;
    world.w = r.width / scale;
    bgCache = null;
    keepInside();
  }
  // The juggling boot goes from the grass to just above knee height, anywhere across.
  function bounds() { return { x0: 40, x1: world.w - 40, y0: KU.BODY.TOP, y1: KU.BODY.LOW }; }
  function clampFoot(f) { const b = bounds(); f.x = KU.clamp(f.x, b.x0, b.x1); f.y = KU.clamp(f.y, b.y0, b.y1); }
  function keepInside() {
    const b = G.ball;
    b.x = KU.clamp(b.x, b.r, world.w - b.r);
    clampFoot(G.foot); clampFoot(G.target); clampFoot(G.prevFoot);
    G.body.x = KU.clamp(G.body.x, KU.BODY.MIN_X, Math.max(KU.BODY.MIN_X, world.w - KU.BODY.MIN_X));
    settleBody();
  }
  // He changes feet: the juggling boot goes back down and the other one comes up.
  // The player's call: the other foot takes over. It rises from the grass to the
  // finger, and the foot that was juggling goes back down.
  // demo: the home-screen player deciding for himself.
  function switchFeet(demo = false) {
    if (!demo && !(G.screen === 'play' && G.run && !G.run.over)) return;
    G.body.side = -G.body.side;
    swapFeet();
    if (!demo) sfx.click();
  }
  function swapFeet() {
    const old = { x: G.foot.x, y: G.foot.y, z: G.foot.z || 0 };
    G.foot = { x: G.rest.x, y: G.rest.y, ang: 0, z: G.rest.z || 0 };
    G.rest = old;
    G.prevFoot = { ...G.foot };
    G.fvx = 0;
  }
  // Eases the standing boot (k of the way) to its spot under his other hip.
  function placeRest(k) {
    const o = -G.body.side, h = KU.hipOf(G.body, o), r = G.rest;
    r.x += (h.x + o * 6 - r.x) * k;
    r.y += (KU.BODY.FOOT_REST + G.body.bob * 0.8 - r.y) * k;
    r.z += (0 - r.z) * k;
  }
  // Fits the player to the foot right now, with no hop.
  function settleBody() {
    KU.followBody(G.body, G.foot, 0, world);
    G.body.bob = 0; G.body.spd = 0; G.body.vx = 0;
    KU.reachFoot(G.foot, G.body);
    G.foot.z = KU.zOf(G.foot.y);
    placeRest(1);
    G.pose = KU.pose(G.body, G.foot, G.rest);
  }
  // Stands him in the middle with his right foot (your left) ready.
  function placePlayer(cx) {
    G.body = KU.newBody(cx, -1);
    const h = KU.hipOf(G.body, -1), o = KU.hipOf(G.body, 1);
    G.foot = { x: h.x - 4, y: KU.BODY.LOW - 50, ang: 0, z: 0 };
    G.rest = { x: o.x + 6, y: KU.BODY.FOOT_REST, z: 0 };
    G.target = { x: G.foot.x, y: G.foot.y };
    settleBody();
    G.prevFoot = { ...G.foot };
  }
  const ro = new ResizeObserver(resize);
  ro.observe(stage);

  // ---------- input ----------

  cv.addEventListener('pointerdown', e => {
    sfx.unlock();
    if (G.screen !== 'play' || !G.run || G.run.over) return;
    if (G.pointer && G.pointer.id !== e.pointerId) { switchFeet(); e.preventDefault(); return; } // a second finger switches feet
    G.pointer = { id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
    if (!G.run.started) startBall();
    e.preventDefault();
  });
  cv.addEventListener('pointermove', e => {
    const p = G.pointer;
    if (!p || p.id !== e.pointerId || G.screen !== 'play') return;
    const k = (SENS[p.type] || 1) / scale;
    G.target.x += (e.clientX - p.x) * k;
    G.target.y += (e.clientY - p.y) * k;
    p.x = e.clientX; p.y = e.clientY;
    clampFoot(G.target);
    e.preventDefault();
  });
  const release = e => { if (G.pointer && G.pointer.id === e.pointerId) G.pointer = null; };
  // Listen on the window too, so a finger lifted anywhere frees the controls.
  addEventListener('pointerup', release, true);
  addEventListener('pointercancel', release, true);
  cv.addEventListener('lostpointercapture', release);
  cv.addEventListener('contextmenu', e => e.preventDefault());

  addEventListener('keydown', e => {
    if (e.key === 'Escape' || e.key === 'p') { if (G.screen === 'play' && G.run && !G.run.over) pause(); else if (G.screen === 'pause') resume(); return; }
    if (G.screen !== 'play' || !G.run) return;
    if (e.key === ' ') {
      if (e.target instanceof HTMLButtonElement) return; // a focused button clicks itself on Space
      e.preventDefault();
      if (!e.repeat) switchFeet();
      return;
    }
    if (e.key.startsWith('Arrow')) { G.keys[e.key] = true; if (!G.run.started) startBall(); e.preventDefault(); }
  });
  addEventListener('keyup', e => { delete G.keys[e.key]; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G.screen === 'play' && G.run && G.run.started && !G.run.over) pause(); });

  // ---------- runs ----------

  function newRun(kind, level) {
    placePlayer(world.w / 2);
    G.ball = KU.makeBall(save.eq.ball, G.foot.x, BALL_WAIT);
    G.fvx = 0; G.pointer = null; G.keys = {};
    G.tracker.reset(); G.popups = []; G.parts = []; G.lastTouch = -1; G.squash = null;
    G.run = {
      kind, level, started: false, over: false, win: false, overT: 0,
      score: 0, touches: 0, tricks: 0, atw: 0, sky: 0, goalCount: 0, coins: 0, stars: 0, newBest: false,
      targets: level && level.kind === 'targets' ? level.items.map(t => ({ x: t.x, y: t.y, got: false, pop: 0 })) : [],
      blocks: level && level.kind === 'blocks' ? level.items.map(b => ({ x: b.x, y: b.y, hp: b.hp, max: b.hp, dead: false, flash: 0 })) : []
    };
    const hint = $('hint');
    hint.innerHTML = level
      ? `Level ${level.n}<small>${goalLabel(level)}. Drag to move your foot</small>`
      : 'Drag to move your foot<small>Switch feet with the button or a second finger</small>';
    hint.classList.remove('off');
    show('play');
    updateHud();
  }
  const BALL_WAIT = 232; // above his head, under the score
  function startBall() { G.run.started = true; $('hint').classList.add('off'); }

  function goalLabel(l) {
    const g = l.goal;
    if (l.kind === 'juggle') return `Juggle ${g} times`;
    if (l.kind === 'targets') return g === 1 ? 'Hit the target' : `Hit ${g} targets`;
    if (l.kind === 'blocks') return `Break ${g} blocks`;
    if (l.trick === 'sky') return g === 1 ? 'Kick the ball off the top of the screen' : `Do ${g} sky kicks`;
    if (l.trick === 'atw') return g === 1 ? 'Circle your foot around the ball, then catch it' : `Do ${g} around the worlds`;
    if (l.trick === 'datw') return 'Circle the ball twice before you touch it';
    return `Do ${g} tricks`;
  }
  function goalChip(l, n) {
    const p = `${Math.min(n, l.goal)}/${l.goal}`;
    if (l.kind === 'juggle') return `Juggles ${p}`;
    if (l.kind === 'targets') return `Targets ${p}`;
    if (l.kind === 'blocks') return `Blocks ${p}`;
    return ({ sky: 'Sky kicks', atw: 'Around the worlds', datw: 'Double ATW' }[l.trick] || 'Tricks') + ' ' + p;
  }
  const trickFits = (want, id) => want === 'any' || want === id || (want === 'atw' && id === 'datw');

  function onTouch(hit) {
    const r = G.run, b = G.ball;
    r.touches++;
    r.score++;
    const mult = KU.trickMult(r.touches);
    const got = G.tracker.touch();
    got.forEach((t, i) => {
      const pts = t.pts * mult;
      r.score += pts;
      r.tricks++;
      if (t.id === 'atw') r.atw++;
      if (t.id === 'datw') r.atw += 2;
      if (t.id === 'sky') r.sky++;
      if (r.level && r.level.kind === 'tricks' && trickFits(r.level.trick, t.id)) r.goalCount += r.level.trick === 'atw' && t.id === 'datw' ? 2 : 1;
      popup(t.label, b.x, b.y - 90 - i * 46, '#ffc93c', 30);
      popup('+' + pts, b.x, b.y - 54 - i * 46, '#fff', 26);
    });
    if (got.length) { sfx.trick(); buzz(25); burst(b.x, b.y, 18, ['#ffc93c', '#fff', '#9fd0ff'], 520, 5); }
    sfx.kick(Math.min(1, Math.abs(b.vy) / 2400));
    buzz(12);
    burst(hit.cx + hit.nx * 14, hit.cy + hit.ny * 14, 6, ['#ffffff', '#e8f5e9'], 220, 4, 900, 0.35);
    if (r.touches % 25 === 0) {
      popup(r.touches + '!', world.w / 2, 300, '#fff', 54);
      if (r.touches <= 100) popup(`Tricks x${mult}`, world.w / 2, 360, '#ffc93c', 30);
    }
    if (r.level && r.level.kind === 'juggle') r.goalCount = r.touches;
    updateHud();
    checkGoal();
  }

  function eachSub(ball) {
    const r = G.run;
    G.tracker.markSky(ball);
    if (r.over) return;
    for (const b of r.blocks) {
      if (b.dead) continue;
      const box = { x: b.x * world.w, y: b.y * world.h, w: KU.BLOCK_W, h: KU.BLOCK_H };
      if (!KU.collideBlock(ball, box)) continue;
      b.hp--; b.flash = 1;
      sfx.block(); buzz(15);
      burst(ball.x, ball.y, 6, [blockColor(b.hp + 1), '#fff'], 300, 5);
      if (b.hp <= 0) {
        b.dead = true; r.goalCount++;
        burst(box.x, box.y, 22, [blockColor(1), blockColor(2), '#fff'], 460, 7, 1500, 0.8, 'rect');
        updateHud(); checkGoal();
      }
    }
    for (const t of r.targets) {
      if (t.got || !KU.targetHit(ball, t, world)) continue;
      t.got = true; r.goalCount++;
      sfx.target(); buzz(20);
      burst(t.x * world.w, t.y * world.h, 20, ['#ff4d4d', '#fff', '#ffc93c'], 420, 6);
      popup('Target!', t.x * world.w, t.y * world.h - 60, '#fff', 28);
      updateHud(); checkGoal();
    }
  }

  function checkGoal() {
    const r = G.run;
    if (!r.over && r.level && r.goalCount >= r.level.goal) win();
  }
  function win() {
    const r = G.run;
    r.over = true; r.win = true;
    sfx.win(); buzz([20, 40, 20]);
    confetti();
    finishRun();
  }
  function lose() {
    const r = G.run;
    r.over = true;
    sfx.over(); buzz(70);
    finishRun();
  }

  function finishRun() {
    const r = G.run, k = today(), done = [];
    save.runs++;
    save.totalJuggles += r.touches;
    done.push(...KU.missionEvent(save, 'runs', 1, k), ...KU.missionEvent(save, 'juggles', r.touches, k), ...KU.missionEvent(save, 'points', r.score, k));
    if (r.atw) done.push(...KU.missionEvent(save, 'atw', r.atw, k));
    if (r.sky) done.push(...KU.missionEvent(save, 'sky', r.sky, k));
    if (r.kind === 'endless') {
      r.coins = r.score;
      if (r.score > save.best) { save.best = r.score; r.newBest = r.score > 0; }
      if (r.newBest && r.score >= 10) confetti();
    } else if (r.win) {
      const lv = r.level, prev = save.levels[lv.id] || 0;
      r.stars = KU.levelStars(lv, { touches: r.touches, tricks: r.tricks });
      if (!prev) { r.coins += 40 + 5 * lv.n; done.push(...KU.missionEvent(save, 'level', 1, k)); }
      if (r.stars > prev) { r.coins += 20 * (r.stars - Math.max(prev, 1)); save.levels[lv.id] = r.stars; }
    }
    save.coins += r.coins;
    persist();
    if (done.length) toast(done.length === 1 ? `Mission done: ${done[0].label}` : `${done.length} missions done`);
  }

  // ---------- update ----------

  function moveFoot(dt) {
    const f = G.foot;
    const t = G.target;
    G.prevFoot = { x: f.x, y: f.y, ang: f.ang };
    const kx = (G.keys.ArrowRight ? 1 : 0) - (G.keys.ArrowLeft ? 1 : 0), ky = (G.keys.ArrowDown ? 1 : 0) - (G.keys.ArrowUp ? 1 : 0);
    if (kx || ky) { t.x += kx * 700 * dt; t.y += ky * 700 * dt; }
    clampFoot(t);
    const k = 1 - Math.exp(-dt * 38);
    f.x += (t.x - f.x) * k;
    f.y += (t.y - f.y) * k;
    const vx = dt > 0 ? (f.x - G.prevFoot.x) / dt : 0;
    G.fvx += (vx - G.fvx) * Math.min(1, dt * 12);
    f.ang = KU.footTilt(G.fvx);
    // He steps along when the foot goes past its reach.
    // How far forward the boot is follows its height exactly (the height is already
    // smoothed): a lagging depth made the leg look too short to come back down.
    f.z = KU.zOf(f.y);
    KU.followBody(G.body, f, dt, world);
    KU.reachFoot(f, G.body);
    f.z = KU.zOf(f.y);
    placeRest(1 - Math.exp(-dt * 14));
    G.pose = KU.pose(G.body, f, G.rest);
  }

  // The hardest touch this frame squashes the ball (drawn for 90 ms).
  function squashFrom(hits) {
    if (G.squash) G.squash.t += G.frameDt || 0;
    if (!hits.length) return;
    const h = hits.reduce((m, x) => (x.speed > m.speed ? x : m));
    G.squash = { t: 0, nx: h.nx, ny: h.ny, amt: Math.min(0.18, h.speed / 16000) };
  }

  function update(dt) {
    G.time += dt;
    G.frameDt = dt;
    if (G.screen === 'pause') return;
    tickFx(dt);
    const r = G.run;
    if (r && (G.screen === 'play' || G.screen === 'over')) runUpdate(dt, r);
    else demoUpdate(dt);
  }

  function runUpdate(dt, r) {
    moveFoot(dt);
    const b = G.ball;
    if (!r.started) {
      b.vx = 0; b.vy = 0;
      b.y = BALL_WAIT + Math.sin(G.time * 3) * 8;
      b.x = KU.clamp(b.x, b.r, world.w - b.r);
      return;
    }
    const res = KU.stepFrame(b, G.prevFoot, G.foot, dt, world, eachSub);
    squashFrom(res.hits);
    if (!r.over) {
      G.tracker.sample(G.foot, b);
      for (const h of res.hits) {
        if (!h.counts) continue;
        if (G.time - G.lastTouch <= KU.C.TOUCH_COOLDOWN) continue;
        G.lastTouch = G.time;
        onTouch(h);
        if (r.over) break;
      }
      if (res.ground && !r.over) lose();
    } else {
      if (res.hits.length && G.time - G.lastTouch > 0.15) { G.lastTouch = G.time; sfx.bump(); }
      r.overT += dt;
      if (G.screen === 'play' && r.overT > (r.win ? 1.1 : 0.85)) showOver();
    }
  }

  // The home screen juggles by itself.
  function demoUpdate(dt) {
    const b = G.ball, base = 850, g = KU.C.G * b.g, contact = KU.C.FOOT_R + b.r;
    // Read where the ball will come down to foot height and move the foot there
    // calmly, a little off centre so the kick nudges the ball back toward the middle.
    const fall = Math.max(0, base - contact - b.y);
    const tl = (-b.vy + Math.sqrt(Math.max(0, b.vy * b.vy + 2 * g * fall))) / g; // time to fall that far
    const land = KU.clamp(b.x + b.vx * tl, b.r, world.w - b.r);
    const want = land - KU.clamp((world.w / 2 - land) * 0.3, -16, 16);
    const coming = b.vy > 0 && b.y > base - 300;
    // He changes feet himself when the ball is coming down on his other side.
    const mid = G.body.x, s = G.body.side;
    if (!coming && (s < 0 ? land > mid + 45 : land < mid - 45)) switchFeet(true);
    if (!coming) G.target.x += KU.clamp(want - G.target.x, -600 * dt, 600 * dt); // hold still as it drops
    // Kick like a juggler: just before contact, lift the boot at the speed that sends
    // the ball back up to about 420 above the boot (ball out = e·in + (1 + e)·boot).
    const vIn = Math.sqrt(b.vy * b.vy + 2 * g * Math.max(0, G.foot.y - contact - b.y));
    const e = Math.min(0.95, KU.C.E * b.bounce), vOut = Math.sqrt(2 * g * 420);
    const lift = KU.clamp((vOut - e * vIn) / (1 + e), 150, 1200);
    const soon = b.vy > 0 && G.foot.y - contact - b.y < vIn * 0.09;
    G.target.y = soon ? G.target.y - lift * dt : Math.min(base, G.target.y + 500 * dt);
    clampFoot(G.target);
    moveFoot(dt);
    squashFrom(KU.stepFrame(b, G.prevFoot, G.foot, dt, world, null).hits);
    G.tracker.reset();
    if (b.y + b.r >= world.ground - 1 || b.y < -400) resetDemo();
  }
  function resetDemo() {
    placePlayer(world.w / 2);
    G.ball = KU.makeBall(save.eq.ball, G.foot.x + 4, BALL_WAIT);
  }

  // ---------- effects ----------

  function popup(text, x, y, color, size) {
    G.popups.push({ text, x: KU.clamp(x, 90, world.w - 90), y: Math.max(60, y), color, size, t: 0 });
  }
  function burst(x, y, n, colors, spd, size, grav = 1400, life = 0.6, shape = 'dot') {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = spd * (0.35 + Math.random() * 0.65);
      G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - spd * 0.3, g: grav, life: life * (0.7 + Math.random() * 0.6), t: 0,
        size: size * (0.6 + Math.random() * 0.8), color: colors[i % colors.length], shape, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14 });
    }
  }
  function confetti() {
    const cols = ['#ffc93c', '#ff4d6d', '#4bb8ff', '#ffffff', '#7ee081', '#ff8a3d'];
    for (let i = 0; i < 80; i++) {
      G.parts.push({ x: Math.random() * world.w, y: -20 - Math.random() * 200, vx: (Math.random() - 0.5) * 160, vy: 150 + Math.random() * 300, g: 420,
        life: 2.4 + Math.random(), t: 0, size: 7 + Math.random() * 6, color: cols[i % cols.length], shape: 'rect', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10 });
    }
  }
  function tickFx(dt) {
    for (const p of G.popups) p.t += dt;
    G.popups = G.popups.filter(p => p.t < 1.15);
    for (const p of G.parts) { p.t += dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; }
    G.parts = G.parts.filter(p => p.t < p.life);
    if (G.run) {
      for (const b of G.run.blocks) b.flash = Math.max(0, b.flash - dt * 5);
      for (const t of G.run.targets) if (t.got) t.pop = Math.min(1, t.pop + dt * 2.5);
    }
  }

  // ---------- drawing helpers ----------

  function rng(seed) {
    return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function hexRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.replace(/./g, c => c + c); const n = parseInt(h.slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgba(h, a) { const c = hexRgb(h); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
  function mix(h, to, t) { const a = hexRgb(h), b = hexRgb(to); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
  const shade = (h, t) => (t < 0 ? mix(h, '#000000', -t) : mix(h, '#ffffff', t));
  const light = h => { const c = hexRgb(h); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; };
  function grad(g, x0, y0, x1, y1, stops) { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; }
  const vlin = (g, y0, y1, stops) => grad(g, 0, y0, 0, y1, stops);
  function box(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
  function dot(g, x, y, r, c) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  function poly(g, pts, c) { g.fillStyle = c; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill(); }
  function glow(g, x, y, r, col, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rgba(col, a)); gr.addColorStop(0.35, rgba(col, a * 0.4)); gr.addColorStop(1, rgba(col, 0));
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function vignette(g, W, a) {
    const gr = g.createRadialGradient(W / 2, 480, 160, W / 2, 480, Math.max(W, 1000) * 0.78);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${a})`);
    g.fillStyle = gr; g.fillRect(0, 0, W, 1000);
  }

  // Grass seen from the side: mowing bands that widen toward the camera, and blades.
  function pitch(g, W, top, base, o = {}) {
    const H = 1000 - top, r = rng(o.seed || 21);
    box(g, 0, top, W, H, vlin(g, top, 1000, [[0, shade(base, -0.4)], [0.3, shade(base, -0.12)], [1, base]]));
    for (let k = 0; k < 8; k += 2) {
      const y0 = top + H * (k / 8) ** 1.7, y1 = top + H * ((k + 1) / 8) ** 1.7;
      box(g, 0, y0, W, y1 - y0, 'rgba(255,255,255,0.06)');
    }
    g.lineCap = 'round';
    for (let i = 0, n = Math.round(W * 7); i < n; i++) {
      const y = top + r() ** 0.8 * H, d = (y - top) / H, x = r() * W;
      g.strokeStyle = r() < 0.5 ? `rgba(255,255,255,${0.04 + d * 0.06})` : `rgba(0,0,0,${0.07 + d * 0.09})`;
      g.lineWidth = 0.8 + d * 1.6;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - (2 + d * 9)); g.stroke();
    }
    g.lineCap = 'butt';
    if (o.line) { box(g, 0, o.line, W, 3, o.lineColor || 'rgba(255,255,255,0.78)'); box(g, 0, o.line + 3, W, 2, 'rgba(0,0,0,0.12)'); }
  }

  function crowd(g, W, y0, y1, seed, s, lit) {
    const r = rng(seed), tops = ['#c8102e', '#1d4ed8', '#f4f4f4', '#ffcc00', '#1f2937', '#0f766e', '#9a3412', '#e11d48'], skins = ['#e9c3a0', '#c68e63', '#8d5a36', '#5a3822'];
    for (let y = y0 + s * 2; y < y1; y += s * 3.1) {
      box(g, 0, y + s * 1.4, W, s * 0.9, 'rgba(0,0,0,0.28)');
      for (let x = r() * s * 2; x < W; x += s * (1.7 + r() * 0.8)) {
        if (r() < 0.07) continue;
        const k = lit * (0.5 + r() * 0.5);
        g.fillStyle = mix(tops[Math.floor(r() * tops.length)], '#0a1020', 1 - k);
        rr(g, x - s * 0.8, y - s * 0.2, s * 1.6, s * 1.9, s * 0.5); g.fill();
        dot(g, x, y - s * 0.75, s * 0.62, mix(skins[Math.floor(r() * 4)], '#0a1020', 1 - k));
        if (r() < 0.012) glow(g, x, y - s, s * 5, '#ffffff', 0.6);
      }
    }
  }

  function lampBank(g, x, y, s) {
    g.save(); g.translate(x, y); g.scale(s, s);
    glow(g, 0, 0, 360, '#cfe0ff', 0.3);
    rr(g, -72, -32, 144, 64, 8); g.fillStyle = '#0b111d'; g.fill();
    for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) { const lx = -55 + i * 27.5, ly = -13 + j * 26; glow(g, lx, ly, 24, '#ffffff', 0.75); dot(g, lx, ly, 8, '#ffffff'); }
    g.globalAlpha = 0.55;
    box(g, -280, -1.5, 560, 3, grad(g, -280, 0, 280, 0, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.95)'], [1, 'rgba(255,255,255,0)']]));
    box(g, -1.5, -160, 3, 320, grad(g, 0, -160, 0, 160, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0)']]));
    g.globalAlpha = 1;
    g.restore();
  }

  function boards(g, W, y0, y1, seed) {
    const r = rng(seed), h = y1 - y0, cols = [['#0a3d91', '#1e6bff'], ['#004d4d', '#00b3a4'], ['#5c0a2a', '#e0245e'], ['#4a3500', '#f2b705']];
    box(g, 0, y0, W, h, '#05070c');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let i = Math.floor(r() * 4);
    for (let x = 0; x < W; x += 240, i++) {
      const [a, b] = cols[i % 4];
      box(g, x + 2, y0 + 3, 236, h - 6, grad(g, x, y0, x + 240, y1, [[0, a], [1, b]]));
      g.fillStyle = 'rgba(255,255,255,0.95)'; g.font = `800 ${Math.round(h * 0.56)}px ${FONT}`;
      g.fillText(i % 2 ? 'KEEPY UP' : 'NO ADS HERE', x + 120, y0 + h / 2 + 1);
    }
    g.fillStyle = 'rgba(0,0,0,0.3)';
    for (let y = y0 + 3; y < y1 - 3; y += 4) g.fillRect(0, y, W, 1.2);
    box(g, 0, y1, W, 44, vlin(g, y1, y1 + 44, [[0, 'rgba(120,170,255,0.2)'], [1, 'rgba(120,170,255,0)']]));
  }

  function treeline(g, W, base, h, col, seed) {
    const r = rng(seed);
    g.fillStyle = col;
    for (let x = -20; x < W + 20; x += 10 + r() * 10) { const s = h * (0.4 + r() * 0.6); g.beginPath(); g.arc(x, base - s * 0.55, s * 0.6, 0, TAU); g.fill(); }
    g.fillRect(0, base - 4, W, 120);
  }

  function windows(g, r, x, w, top, bottom, on) {
    for (let wy = top + 12; wy < bottom - 10; wy += 17) for (let wx = x + 6; wx < x + w - 8; wx += 12) if (r() < on) box(g, wx, wy, 6, 9, r() > 0.3 ? 'rgba(255,205,130,0.85)' : 'rgba(160,205,255,0.8)');
  }

  // ---------- fields ----------

  const FIELDS = {
    stadium(g, W) {
      box(g, 0, 0, W, 1000, vlin(g, 0, 640, [[0, '#01030a'], [0.5, '#081226'], [1, '#14223f']]));
      const r = rng(3);
      for (let i = 0; i < 30; i++) dot(g, r() * W, r() * 220, 0.6 + r(), 'rgba(255,255,255,0.45)');
      g.fillStyle = '#02040a'; g.beginPath(); g.moveTo(0, 226); g.quadraticCurveTo(W / 2, 262, W, 226); g.lineTo(W, 302); g.quadraticCurveTo(W / 2, 336, 0, 302); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(160,180,220,0.16)'; g.lineWidth = 2; g.beginPath();
      for (let x = 0; x < W; x += 36) { g.moveTo(x, 262); g.lineTo(x + 18, 298); g.lineTo(x + 36, 262); }
      g.stroke();
      box(g, 0, 302, W, 248, vlin(g, 302, 550, [[0, '#0a1120'], [1, '#111b31']]));
      crowd(g, W, 312, 544, 5, 4, 0.42);
      box(g, 0, 548, W, 12, grad(g, 0, 0, W, 0, [[0, '#0a64ff'], [0.5, '#22d3ee'], [1, '#0a64ff']]));
      box(g, 0, 560, W, 10, 'rgba(34,211,238,0.15)');
      box(g, 0, 568, W, 232, vlin(g, 568, 800, [[0, '#121d35'], [1, '#1b2946']]));
      crowd(g, W, 578, 794, 9, 5.6, 0.72);
      glow(g, W * 0.12, 150, 640, '#b8ccff', 0.2); glow(g, W * 0.88, 150, 640, '#b8ccff', 0.2);
      lampBank(g, W * 0.12, 150, 0.8); lampBank(g, W * 0.88, 150, 0.8);
      boards(g, W, 800, 846, 4);
      pitch(g, W, 846, '#2f8a3a', { line: 872, seed: 8 });
      glow(g, W / 2, 1000, W, '#e8ffe8', 0.07);
      vignette(g, W, 0.55);
    },
    park(g, W) {
      box(g, 0, 0, W, 1000, vlin(g, 0, 840, [[0, '#2d4f86'], [0.45, '#8aa7c8'], [0.8, '#f3c48b'], [1, '#ffb070']]));
      for (const [cx, cy, w, h, a] of [[0.2, 260, 220, 22, 0.25], [0.62, 170, 300, 26, 0.2], [0.86, 390, 200, 16, 0.3], [0.32, 480, 260, 14, 0.35]]) { g.fillStyle = `rgba(255,214,170,${a})`; g.beginPath(); g.ellipse(cx * W, cy, w, h, 0, 0, TAU); g.fill(); }
      glow(g, W * 0.72, 700, 560, '#ffcf8a', 0.55); glow(g, W * 0.72, 700, 110, '#ffffff', 0.6); dot(g, W * 0.72, 700, 44, '#fff4d6');
      treeline(g, W, 730, 70, 'rgba(98,100,120,0.85)', 31);
      treeline(g, W, 786, 100, '#22301f', 47);
      const gx = W * 0.12, gw = W * 0.34, gt = 770;
      g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1;
      for (let x = gx; x <= gx + gw; x += 9) { g.beginPath(); g.moveTo(x, gt); g.lineTo(x + 10, gt + 66); g.stroke(); }
      for (let y = gt; y <= gt + 66; y += 9) { g.beginPath(); g.moveTo(gx, y); g.lineTo(gx + gw, y); g.stroke(); }
      box(g, gx - 3, gt - 4, gw + 6, 5, '#f4efe6'); box(g, gx - 3, gt - 4, 5, 74, '#f4efe6'); box(g, gx + gw - 2, gt - 4, 5, 74, '#f4efe6');
      pitch(g, W, 836, '#4c8a34', { seed: 12 });
      box(g, 0, 836, W, 164, grad(g, W, 0, 0, 0, [[0, 'rgba(255,190,110,0.2)'], [1, 'rgba(255,190,110,0)']]));
      vignette(g, W, 0.4);
    },
    street(g, W) {
      box(g, 0, 0, W, 1000, vlin(g, 0, 780, [[0, '#04060d'], [1, '#1c1f36']]));
      const r = rng(7);
      for (let x = -20; x < W;) { const w = 50 + r() * 70, h = 200 + r() * 330; box(g, x, 780 - h, w, h, '#0c0f1d'); windows(g, r, x, w, 780 - h, 780, 0.38); x += w + 6; }
      for (let i = 0; i < 40; i++) glow(g, r() * W, 440 + r() * 330, 10 + r() * 26, r() > 0.5 ? '#ffb347' : '#7fb2ff', 0.35);
      for (const lx of [W * 0.07, W * 0.93]) { box(g, lx - 3, 290, 6, 570, '#11131c'); glow(g, lx, 290, 280, '#ffb04a', 0.5); dot(g, lx, 290, 10, '#fff2cc'); }
      g.strokeStyle = 'rgba(190,200,220,0.22)'; g.lineWidth = 1.3; g.beginPath();
      for (let x = -300; x < W + 300; x += 20) { g.moveTo(x, 620); g.lineTo(x + 230, 850); g.moveTo(x + 230, 620); g.lineTo(x, 850); }
      g.stroke();
      box(g, 0, 616, W, 5, '#2a2f40');
      box(g, 0, 850, W, 150, vlin(g, 850, 1000, [[0, '#262934'], [1, '#3a3e4c']]));
      for (let i = 0; i < W * 10; i++) box(g, r() * W, 850 + r() * 150, 1.5, 1.5, r() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.14)');
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 4; g.beginPath(); g.ellipse(W / 2, 1010, W * 0.42, 110, 0, Math.PI, TAU); g.stroke();
      box(g, 0, 872, W, 4, 'rgba(255,210,63,0.8)');
      glow(g, W * 0.07, 900, 280, '#ffb04a', 0.18); glow(g, W * 0.93, 900, 280, '#ffb04a', 0.18);
      vignette(g, W, 0.6);
    },
    beach(g, W) {
      box(g, 0, 0, W, 680, vlin(g, 0, 680, [[0, '#26315e'], [0.5, '#c76b7d'], [0.85, '#f59e6b'], [1, '#ffd29a']]));
      glow(g, W * 0.32, 660, 520, '#ffb36b', 0.55);
      g.save(); g.beginPath(); g.rect(0, 0, W, 664); g.clip(); dot(g, W * 0.32, 664, 60, '#fff0c8'); g.restore();
      box(g, 0, 664, W, 140, vlin(g, 664, 804, [[0, '#4a5d8c'], [1, '#2c3b66']]));
      const r = rng(5);
      for (let i = 0; i < 160; i++) {
        const y = 668 + r() * 130, d = (y - 664) / 140, w = 8 + r() * 40 * (1 + d);
        g.fillStyle = `rgba(255,${Math.round(190 + r() * 50)},${Math.round(130 + r() * 60)},${0.5 - d * 0.3})`;
        g.fillRect(W * 0.32 + (r() - 0.5) * (40 + d * 160) - w / 2, y, w, 1.6 + d * 2);
      }
      box(g, 0, 800, W, 6, 'rgba(255,255,255,0.45)');
      box(g, 0, 804, W, 196, vlin(g, 804, 1000, [[0, '#c99470'], [1, '#a8714f']]));
      for (let i = 0; i < W * 9; i++) box(g, r() * W, 806 + r() * 194, 1.6, 1.6, r() > 0.5 ? 'rgba(255,230,200,0.12)' : 'rgba(60,30,10,0.12)');
      const px = W * 0.9;
      g.strokeStyle = '#1b1220'; g.lineCap = 'round';
      g.lineWidth = 16; g.beginPath(); g.moveTo(px, 900); g.quadraticCurveTo(px + 24, 720, px - 50, 560); g.stroke();
      g.lineWidth = 9;
      for (const [dx, dy] of [[-150, 40], [-110, -60], [0, -90], [100, -30], [90, 60], [-60, 90]]) { g.beginPath(); g.moveTo(px - 50, 560); g.quadraticCurveTo(px - 50 + dx * 0.55, 560 + dy - 50, px - 50 + dx, 560 + dy); g.stroke(); }
      g.lineCap = 'butt';
      vignette(g, W, 0.45);
    },
    rooftop(g, W) {
      box(g, 0, 0, W, 1000, vlin(g, 0, 790, [[0, '#060816'], [0.6, '#1d1638'], [1, '#5a2f52']]));
      const r = rng(11);
      for (let x = -10; x < W;) { const w = 30 + r() * 50, h = 120 + r() * 220; box(g, x, 790 - h, w, h, '#1a1530'); windows(g, r, x, w, 790 - h, 790, 0.22); x += w + 3; }
      box(g, W * 0.6, 260, 48, 530, '#120f22'); poly(g, [W * 0.6, 260, W * 0.6 + 24, 170, W * 0.6 + 48, 260], '#120f22');
      glow(g, W * 0.6 + 24, 168, 40, '#ff3b3b', 0.8);
      for (let x = -30; x < W;) { const w = 60 + r() * 80, h = 60 + r() * 150; box(g, x, 800 - h, w, h, '#0c0a18'); windows(g, r, x, w, 800 - h, 800, 0.45); x += w + 3; }
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-10, 470); g.quadraticCurveTo(W / 2, 560, W + 10, 480); g.stroke();
      for (let i = 0; i <= 12; i++) { const t = i / 12, x = -10 + (W + 20) * t, y = (1 - t) ** 2 * 470 + 2 * (1 - t) * t * 560 + t * t * 480; glow(g, x, y + 6, 18, '#ffd08a', 0.8); dot(g, x, y + 6, 3.5, '#fff1d0'); }
      box(g, 0, 798, W, 5, '#2b2440');
      for (let x = 6; x < W; x += 40) box(g, x, 798, 4, 34, '#2b2440');
      pitch(g, W, 832, '#2f6b3a', { line: 862, seed: 30 });
      vignette(g, W, 0.55);
    },
    snow(g, W) {
      box(g, 0, 0, W, 1000, vlin(g, 0, 800, [[0, '#7f93ab'], [1, '#d5dee8']]));
      box(g, 0, 560, W, 220, vlin(g, 560, 780, [[0, '#8a97a8'], [1, '#6f7c8e']]));
      crowd(g, W, 570, 772, 13, 4.5, 0.55);
      box(g, 0, 554, W, 10, '#eef3f8');
      glow(g, W * 0.15, 360, 440, '#ffffff', 0.25); glow(g, W * 0.85, 360, 440, '#ffffff', 0.25);
      lampBank(g, W * 0.15, 360, 0.6); lampBank(g, W * 0.85, 360, 0.6);
      boards(g, W, 780, 822, 6);
      pitch(g, W, 822, '#3f7a45', { seed: 40 });
      box(g, 0, 822, W, 178, 'rgba(242,247,252,0.8)');
      const r = rng(17);
      for (let i = 0; i < 70; i++) { g.fillStyle = 'rgba(70,120,75,0.35)'; g.beginPath(); g.ellipse(r() * W, 832 + r() * 168, 20 + r() * 60, 3 + r() * 6, 0, 0, TAU); g.fill(); }
      box(g, 0, 868, W, 4, '#ff7a1a');
      vignette(g, W, 0.35);
    }
  };

  function ensureBg() {
    const key = `${save.eq.bg}|${cv.width}|${cv.height}|${fontsReady}`;
    if (bgCache && bgKey === key) return;
    bgCache = document.createElement('canvas');
    bgCache.width = cv.width; bgCache.height = cv.height;
    const g = bgCache.getContext('2d');
    g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    (FIELDS[save.eq.bg] || FIELDS.stadium)(g, world.w);
    bgKey = key;
  }

  // ---------- ball (a real sphere: patterns are rotated in 3D, then lit) ----------

  const V = {
    norm: v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; },
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  };
  const arc3 = (a, b, n) => { const out = []; for (let i = 0; i < n; i++) out.push(V.norm(V.lerp(a, b, i / n))); return out; };
  function basis(a) { const t = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; const e1 = V.norm(V.cross(a, t)); return [e1, V.cross(a, e1)]; }
  // Points of the circle at latitude `lat` around `axis` (lat 0 is a great circle).
  function ring(axis, lat, n = 48) {
    const a = V.norm(axis), [e1, e2] = basis(a), out = [];
    for (let i = 0; i < n; i++) { const t = (i / n) * TAU; out.push(V.add(V.mul(a, Math.sin(lat)), V.mul(V.add(V.mul(e1, Math.cos(t)), V.mul(e2, Math.sin(t))), Math.cos(lat)))); }
    return out;
  }
  function bandQuads(axis, lat0, lat1, n = 36) { const A = ring(axis, lat0, n), B = ring(axis, lat1, n), q = []; for (let i = 0; i < n; i++) q.push([A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]]); return q; }

  // Classic ball: truncated icosahedron, 12 pentagons and the seams between them.
  const PHI = (1 + Math.sqrt(5)) / 2;
  const ICO = [[0, 1, PHI], [0, 1, -PHI], [0, -1, PHI], [0, -1, -PHI], [1, PHI, 0], [1, -PHI, 0], [-1, PHI, 0], [-1, -PHI, 0], [PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, 1], [-PHI, 0, -1]];
  const PANELS = [], SEAMS = [];
  ICO.forEach((c, i) => {
    const cn = V.norm(c);
    const nb = ICO.filter((n, j) => j !== i && Math.abs(Math.hypot(...V.sub(n, c)) - 2) < 1e-6);
    const e1 = V.norm(V.sub(nb[0], V.mul(cn, V.dot(nb[0], cn)))), e2 = V.cross(cn, e1);
    const at = p => Math.atan2(V.dot(p, e2), V.dot(p, e1));
    nb.sort((a, b) => at(a) - at(b));
    const third = (n, k) => V.norm(V.add(c, V.mul(V.sub(n, c), k)));
    const verts = nb.map(n => third(n, 1 / 3));
    const pts = [];
    verts.forEach((v, k) => pts.push(...arc3(v, verts[(k + 1) % 5], 4)));
    PANELS.push({ c: cn, pts });
    nb.forEach(n => { if (ICO.indexOf(n) > i) SEAMS.push([...arc3(third(n, 1 / 3), third(n, 2 / 3), 4), third(n, 2 / 3)]); });
  });
  // Beach ball: six gores pole to pole, white caps.
  const BEACH = [];
  for (let k = 0; k < 6; k++) for (let j = 0; j < 12; j++) {
    const p = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
    const la0 = -Math.PI / 2 + (j / 12) * Math.PI, la1 = la0 + Math.PI / 12, lo0 = (k / 6) * TAU, lo1 = lo0 + TAU / 6;
    BEACH.push({ k, q: [p(la0, lo0), p(la0, lo1), p(la1, lo1), p(la1, lo0)] });
  }
  const TENNIS = []; for (let i = 0; i < 96; i++) { const t = (i / 96) * TAU; TENNIS.push(V.norm([0.7 * Math.cos(t) + 0.3 * Math.cos(3 * t), 0.7 * Math.sin(t) - 0.3 * Math.sin(3 * t), 0.9165 * Math.sin(2 * t)])); }
  const VOLLEY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((ax, k) => bandQuads(ax, -0.3, 0.3).map(q => ({ k, q })));
  const BASKET = [ring([1, 0, 0], 0), ring([0, 1, 0], 0), ring([0, 0, 1], 0.72), ring([0, 0, 1], -0.72)];
  const MEDI = [ring([1, 0, 0], 0), ring([0, 1, 0], 0)];

  function rotAxis(axis, a) {
    const [x, y, z] = V.norm(axis), c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }
  function matMul(a, b) { const o = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]); return o; }
  const SPIN_AXIS = V.norm([0.22, 0.3, 1]), BASE_ROT = matMul(rotAxis([1, 0, 0], 0.5), rotAxis([0, 1, 0], 0.35));

  function sphere(g, M, r) {
    const z = v => M[6] * v[0] + M[7] * v[1] + M[8] * v[2];
    const P = v => {
      const X = M[0] * v[0] + M[1] * v[1] + M[2] * v[2], Y = M[3] * v[0] + M[4] * v[1] + M[5] * v[2];
      if (z(v) < 0) { const l = Math.hypot(X, Y) || 1; return [(X / l) * r, (-Y / l) * r]; }
      return [X * r, -Y * r];
    };
    const path = pts => { g.beginPath(); pts.forEach((v, i) => { const p = P(v); if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.closePath(); };
    return {
      z,
      fill(pts, col) { path(pts); g.fillStyle = col; g.fill(); },
      quad(q, col) { if (Math.max(z(q[0]), z(q[1]), z(q[2]), z(q[3])) < -0.02) return; path(q); g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 1; g.fill(); g.stroke(); },
      line(pts, col, w, closed) {
        g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath();
        let pen = false;
        for (let i = 0, n = pts.length + (closed ? 1 : 0); i < n; i++) {
          const v = pts[i % pts.length];
          if (z(v) < 0.02) { pen = false; continue; }
          const p = P(v);
          if (pen) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]);
          pen = true;
        }
        g.stroke(); g.lineCap = 'butt';
      }
    };
  }

  // roll: backspin about the across axis; its front turns up as the ball rises.
  function drawBall(g, look, x, y, r, ang, roll = 0) {
    const M = matMul(rotAxis([1, 0, 0], -roll), matMul(rotAxis(SPIN_AXIS, -ang), BASE_ROT));
    g.save(); g.translate(x, y);
    if (look.style === 'glow') glow(g, 0, 0, r * 2.3, look.patch, 0.35);
    if (look.style === 'lava') glow(g, 0, 0, r * 1.9, '#ff6a00', 0.3);
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = look.base; g.fill();
    g.save(); g.clip();
    const S = sphere(g, M, r), p = look.patch;
    switch (look.style) {
      case 'beach': {
        const cols = [p, look.alt, look.base, look.alt2, p, look.alt];
        BEACH.forEach(({ k, q }) => S.quad(q, cols[k]));
        S.fill(ring([0, 1, 0], 1.32, 24), '#ffffff'); S.fill(ring([0, -1, 0], 1.32, 24), '#ffffff');
        break;
      }
      case 'seam': S.line(TENNIS, p, r * 0.11, true); break;
      case 'volley': VOLLEY.forEach(({ k, q }) => S.quad(q, k === 1 ? look.alt : p)); break;
      case 'basket': BASKET.forEach(l => S.line(l, p, Math.max(1.5, r * 0.05), true)); break;
      case 'medicine':
        MEDI.forEach(l => S.line(l, p, r * 0.1, true));
        MEDI.forEach(l => S.line(l.filter((v, i) => i % 3 === 0), 'rgba(235,215,180,0.7)', 1.5, false));
        break;
      default: {
        const outline = look.style === 'glow';
        if (!outline) SEAMS.forEach(s => S.line(s, 'rgba(0,0,0,0.25)', Math.max(1, r * 0.025), false));
        PANELS.forEach(pn => {
          if (S.z(pn.c) < -0.4) return;
          if (outline) S.line(pn.pts, p, r * 0.07, true);
          else { S.fill(pn.pts, p); S.line(pn.pts, 'rgba(0,0,0,0.3)', Math.max(1, r * 0.02), true); }
        });
        if (outline) SEAMS.forEach(s => S.line(s, rgba(p, 0.55), r * 0.035, false));
      }
    }
    g.restore();
    let gr = g.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.05, 0, 0, r * 1.02);
    gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(0.8, 'rgba(8,12,28,0.26)'); gr.addColorStop(1, 'rgba(8,12,28,0.62)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    gr = g.createRadialGradient(-r * 0.36, -r * 0.44, 0, -r * 0.36, -r * 0.44, r * 0.52);
    gr.addColorStop(0, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fill();
    gr = g.createLinearGradient(0, r * 0.2, 0, r);
    gr.addColorStop(0, 'rgba(120,200,140,0)'); gr.addColorStop(1, 'rgba(120,200,140,0.16)');
    g.fillStyle = gr; g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.38)'; g.lineWidth = 1; g.stroke();
    g.restore();
  }

  // ---------- boot and leg ----------

  const P2 = s => (typeof Path2D !== 'undefined' ? new Path2D(s) : null);
  const BOOT = {
    upper: P2('M-66 12 C-71 -6 -67 -25 -52 -32 L-26 -35 C-10 -30 8 -27 28 -24 C48 -21 63 -14 72 -5 C80 3 79 13 68 16 L-60 16 Z'),
    heel: P2('M-66 12 C-71 -6 -67 -25 -52 -32 L-44 -33 C-52 -18 -50 0 -40 14 Z'),
    collar: P2('M-54 -31 C-46 -39 -32 -41 -24 -35 L-27 -30 C-34 -34 -44 -33 -50 -27 Z'),
    tongue: P2('M-20 -32 C-4 -29 14 -27 34 -22 L32 -17 C14 -21 -2 -24 -18 -27 Z'),
    panel: P2('M-38 10 C-10 0 22 -8 58 -8 C64 -6 66 -3 66 0 C34 -2 2 4 -30 14 Z'),
    plate: P2('M-64 12 L70 12 C79 12 81 19 72 21 L-58 22 C-67 22 -69 14 -64 12 Z')
  };

  function drawBoot(g, x, y, ang, sh, k = 1) {
    if (!BOOT.upper) return;
    g.save(); g.translate(x, y); g.rotate(ang); g.scale(k, k);
    for (const sx of [-54, -40, -6, 16, 38, 58]) poly(g, [sx - 5, 20, sx + 5, 20, sx + 3, 29, sx - 3, 29], shade(sh.accent, -0.2));
    g.fillStyle = sh.accent; g.fill(BOOT.plate);
    g.fillStyle = vlin(g, 12, 22, [[0, 'rgba(255,255,255,0.25)'], [1, 'rgba(0,0,0,0.35)']]); g.fill(BOOT.plate);
    g.fillStyle = sh.color; g.fill(BOOT.upper);
    g.fillStyle = shade(sh.color, -0.35); g.fill(BOOT.heel);
    g.fillStyle = rgba(sh.accent, 0.92); g.fill(BOOT.panel);
    g.fillStyle = vlin(g, -36, 16, [[0, 'rgba(255,255,255,0.4)'], [0.35, 'rgba(255,255,255,0.06)'], [0.7, 'rgba(0,0,0,0.06)'], [1, 'rgba(0,0,0,0.4)']]); g.fill(BOOT.upper);
    g.fillStyle = shade(sh.color, light(sh.color) > 0.6 ? -0.06 : 0.12); g.fill(BOOT.tongue);
    g.strokeStyle = light(sh.color) > 0.6 ? '#2a2f3a' : '#f4f6fa'; g.lineWidth = 2.6; g.lineCap = 'round';
    for (let i = 0; i < 5; i++) { const lx = -15 + i * 10.5, ly = -31 + i * 1.8; g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx + 7, ly + 5); g.stroke(); }
    g.lineCap = 'butt';
    g.fillStyle = '#14161c'; g.fill(BOOT.collar);
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-22, -33); g.bezierCurveTo(-6, -28.5, 12, -25.5, 30, -22.5); g.bezierCurveTo(48, -19.5, 60, -13, 68, -6); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1.4; g.stroke(BOOT.upper);
    g.restore();
  }

  // A straight limb from a to b. front/back give the half width at t (0 at a, 1 at b);
  // nf is the unit normal on the front side. Each part is lit as a cylinder.
  function limb(g, a, b, nf, front, back, parts) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const outline = (t0, t1, grow) => {
      const pts = [], N = 16;
      for (let i = 0; i <= N; i++) { const t = t0 + ((t1 - t0) * i) / N, w = front(t) + grow; pts.push([a[0] + dx * t + nf[0] * w, a[1] + dy * t + nf[1] * w]); }
      for (let i = N; i >= 0; i--) { const t = t0 + ((t1 - t0) * i) / N, w = back(t) + grow; pts.push([a[0] + dx * t - nf[0] * w, a[1] + dy * t - nf[1] * w]); }
      return pts;
    };
    const fillPts = (pts, style) => { g.fillStyle = style; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); };
    const m = [a[0] + dx * 0.5, a[1] + dy * 0.5], wf = front(0.5) + 10, wb = back(0.5) + 10;
    const sh = grad(g, m[0] - nf[0] * wb, m[1] - nf[1] * wb, m[0] + nf[0] * wf, m[1] + nf[1] * wf,
      [[0, 'rgba(0,0,0,0.55)'], [0.3, 'rgba(0,0,0,0.14)'], [0.66, 'rgba(255,255,255,0.13)'], [0.85, 'rgba(255,255,255,0.04)'], [1, 'rgba(0,0,0,0.3)']]);
    for (const p of parts) { const o = outline(p.t0, p.t1, p.grow || 0); fillPts(o, p.color); fillPts(o, sh); }
  }

  // ---------- the player, facing you ----------

  const HAIR = ['#5b3a21', '#3a2414', '#26170d', '#1b120b', '#120c08'];
  const BD = KU.BODY;
  const lerpP = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  // A round-ended limb from a to b, half width w0 → w1, lit from the left.
  // t0..t1 draws only that stretch of it; caps says which ends are rounded.
  function seg(g, a, b, w0, w1, color, t0 = 0, t1 = 1, caps = [true, true], shadeIt = true) {
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1e-6;
    const p = lerpP(a, b, t0), q = lerpP(a, b, t1), wp = w0 + (w1 - w0) * t0, wq = w0 + (w1 - w0) * t1;
    let nx = -dy / L, ny = dx / L;
    if (nx > 0 || (Math.abs(nx) < 1e-9 && ny > 0)) { nx = -nx; ny = -ny; }
    const acw = nx * dy - ny * dx < 0, an = Math.atan2(ny, nx), am = Math.atan2(-ny, -nx);
    g.beginPath();
    g.moveTo(p.x + nx * wp, p.y + ny * wp);
    g.lineTo(q.x + nx * wq, q.y + ny * wq);
    if (caps[1]) g.arc(q.x, q.y, wq, an, am, acw); else g.lineTo(q.x - nx * wq, q.y - ny * wq);
    g.lineTo(p.x - nx * wp, p.y - ny * wp);
    if (caps[0]) g.arc(p.x, p.y, wp, am, an, acw);
    g.closePath();
    g.fillStyle = color; g.fill();
    if (!shadeIt) return;
    const m = lerpP(p, q, 0.5), w = (wp + wq) / 2 + 2;
    g.fillStyle = grad(g, m.x + nx * w, m.y + ny * w, m.x - nx * w, m.y - ny * w,
      [[0, 'rgba(255,255,255,0.16)'], [0.32, 'rgba(255,255,255,0.05)'], [0.68, 'rgba(0,0,0,0.12)'], [1, 'rgba(0,0,0,0.42)']]);
    g.fill();
  }

  // A boot seen from the front, toe toward you. (x, y) is the middle of the
  // contact capsule: the top of the toe box is the capsule's top.
  function drawBootFront(g, x, y, ang, sh, k = 1, dim = 0) {
    const col = dim ? shade(sh.color, -dim) : sh.color, acc = dim ? shade(sh.accent, -dim) : sh.accent;
    const dark = light(col) > 0.6;
    g.save(); g.translate(x, y); g.rotate(ang); g.scale(k, k);
    for (const sx of [-25, -9, 9, 25]) { rr(g, sx - 4.5, 15, 9, 9, 2.5); g.fillStyle = shade(acc, -0.3); g.fill(); }
    rr(g, -37, 9, 74, 10, 5); g.fillStyle = acc; g.fill();
    rr(g, -37, 9, 74, 10, 5); g.fillStyle = vlin(g, 9, 19, [[0, 'rgba(255,255,255,0.25)'], [1, 'rgba(0,0,0,0.35)']]); g.fill();
    // the top of the boot, running away from you up to the ankle
    g.beginPath(); g.moveTo(-26, -4); g.lineTo(-18, -34); g.quadraticCurveTo(0, -41, 18, -34); g.lineTo(26, -4); g.closePath();
    g.fillStyle = shade(col, dark ? -0.1 : 0.06); g.fill();
    g.fillStyle = grad(g, -26, 0, 26, 0, [[0, 'rgba(0,0,0,0.25)'], [0.45, 'rgba(255,255,255,0.08)'], [1, 'rgba(0,0,0,0.3)']]); g.fill();
    g.strokeStyle = dark ? '#2a2f3a' : '#f4f6fa'; g.lineWidth = 2.6; g.lineCap = 'round';
    for (let i = 0; i < 4; i++) { const ly = -10 - i * 6.5, lw = 11 - i * 1.6; g.beginPath(); g.moveTo(-lw, ly); g.lineTo(lw, ly - 1); g.stroke(); }
    g.lineCap = 'butt';
    rr(g, -10, -40, 20, 8, 4); g.fillStyle = '#16181e'; g.fill(); // collar
    // toe box, nearest you
    g.beginPath(); g.moveTo(-38, 12); g.bezierCurveTo(-40, -4, -26, -14, 0, -14); g.bezierCurveTo(26, -14, 40, -4, 38, 12); g.closePath();
    g.fillStyle = col; g.fill();
    g.fillStyle = vlin(g, -14, 12, [[0, 'rgba(255,255,255,0.42)'], [0.4, 'rgba(255,255,255,0.08)'], [1, 'rgba(0,0,0,0.3)']]); g.fill();
    g.fillStyle = grad(g, -38, 0, 38, 0, [[0, 'rgba(0,0,0,0.22)'], [0.4, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.3)']]); g.fill();
    g.strokeStyle = acc; g.lineWidth = 3;
    g.beginPath(); g.moveTo(-34, 4); g.quadraticCurveTo(-24, -6, -10, -8); g.stroke();
    g.beginPath(); g.moveTo(34, 4); g.quadraticCurveTo(24, -6, 10, -8); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-38, 12); g.bezierCurveTo(-40, -4, -26, -14, 0, -14); g.bezierCurveTo(26, -14, 40, -4, 38, 12); g.stroke();
    g.restore();
  }

  // Nearer you looks bigger: a knee or shin that comes forward grows a little.
  const near = z => 1 + Math.min(Math.max(z || 0, 0), 300) * 0.0011;

  function drawLegFront(g, L, kit, skin, sh, dim, bootK) {
    const f = c => (dim ? shade(c, -dim) : c);
    const { hip, knee, ankle: ank, foot } = L;
    const kn = near(knee.z), an = Math.min(near(ank.z), 1.12);
    const shin = (a, b, w0, w1, color, caps) => // a, b: how far up the shin, ankle 0 … knee 1
      seg(g, lerpP(ank, knee, a), lerpP(ank, knee, b), w0 * (an + (kn - an) * a), w1 * (an + (kn - an) * b), color, 0, 1, caps);
    // The thigh starts just under the shirt hem; its top is square, hidden in the shorts.
    seg(g, hip, knee, 30, 20 * kn, f(skin), 0.08, 1, [false, true]);
    shin(0, 1, 11.5, 16.5, f(skin), [true, true]);
    shin(0.35, 0.8, 17.5, 17, f(skin), [true, true]);
    shin(0, 0.8, 13, 17.4, f(kit.sock), [true, false]);
    shin(0.33, 0.78, 18.8, 18.6, f(kit.sock), [true, false]);
    for (const [a, b] of [[0.6, 0.65], [0.69, 0.74]]) shin(a, b, 13.3 + 5.7 * a, 13.3 + 5.7 * b, f(kit.stripe), [false, false]);
    shin(0.76, 0.84, 18.7, 19.1, f(shade(kit.sock, -0.08)), [false, false]);
    // shorts over the top of the thigh
    seg(g, hip, knee, 36, 31 * kn, f(kit.shorts), 0.08, 0.44, [false, false]);
    seg(g, hip, knee, 36.5, 31.5 * kn, f(shade(kit.shorts, -0.22)), 0.4, 0.44, [false, false]);
    // the knee: a soft light on top of the joint, no outline
    const kr = 17 * kn, kg = g.createRadialGradient(knee.x - 4, knee.y - 9, 1, knee.x, knee.y - 4, kr);
    kg.addColorStop(0, 'rgba(255,255,255,0.16)'); kg.addColorStop(1, 'rgba(255,255,255,0)');
    dot(g, knee.x, knee.y - 4, kr, kg);
    drawBootFront(g, foot.x, foot.y, foot.ang, sh, bootK, dim);
  }

  // The footballer facing you, from KU.pose(...). look = where the ball is.
  function drawPlayerFront(g, P, kit, skin, sh, hair, look, t) {
    const [ux, uy] = P.up, b = P.base;
    const ax = -uy, ay = ux; // across, to your right
    const at = (u, a) => ({ x: b.x + ux * u + ax * a, y: b.y + uy * u + ay * a });
    const s = P.side, raise = P.raise;

    // standing leg first, a touch darker as it is further back
    drawLegFront(g, P.legs.O, kit, skin, sh, 0.1, 1);

    // shorts
    const SH = [[24, -57], [24, 57], [-20, 63], [-24, 14], [-10, 0], [-24, -14], [-20, -63]].map(([u, a]) => at(u, a));
    poly(g, SH.flatMap(p => [p.x, p.y]), kit.shorts);
    const sl = at(0, -64), sr = at(0, 64);
    g.save(); g.beginPath(); SH.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
    g.fillStyle = grad(g, sl.x, sl.y, sr.x, sr.y, [[0, 'rgba(0,0,0,0.12)'], [0.35, 'rgba(255,255,255,0.08)'], [0.75, 'rgba(0,0,0,0.12)'], [1, 'rgba(0,0,0,0.38)']]); g.fill();
    g.clip();
    for (const sgn of [-1, 1]) { const p0 = at(26, sgn * 56), p1 = at(-24, sgn * 63); g.strokeStyle = kit.trim; g.lineWidth = 7; g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y); g.stroke(); }
    g.restore();

    // arms: hanging out from the shoulders for balance
    const sway = Math.sin(t * 1.7) * 0.05;
    const arm = (side, ang, bend) => {
      const sho = at(BD.TORSO - 24, side * 66);
      const dn = [-ux, -uy], out = [ax * side, ay * side];
      const v = a => [dn[0] * Math.cos(a) + out[0] * Math.sin(a), dn[1] * Math.cos(a) + out[1] * Math.sin(a)];
      const v1 = v(ang), v2 = v(ang + bend);
      const el = { x: sho.x + v1[0] * 96, y: sho.y + v1[1] * 96 }, hd = { x: el.x + v2[0] * 72, y: el.y + v2[1] * 72 };
      seg(g, el, hd, 10.5, 8, skin);
      dot(g, hd.x + v2[0] * 6, hd.y + v2[1] * 6, 11, skin);
      dot(g, hd.x + v2[0] * 6, hd.y + v2[1] * 6, 11, 'rgba(0,0,0,0.12)');
      seg(g, sho, el, 15, 11.5, skin);
      seg(g, sho, el, 19, 17, kit.shirt, -0.1, 0.46, [true, false]);
      seg(g, sho, el, 19.4, 17.4, kit.trim, 0.42, 0.47, [false, false]);
    };
    arm(-s, 0.42 + 0.3 * raise + sway, 0.18);
    arm(s, 0.3 + 0.12 * raise - sway, 0.12);

    // shirt
    const T = [[-6, -61], [60, -55], [118, -61], [150, -66], [168, -80], [180, -56], [184, -22], [176, 0], [184, 22], [180, 56], [168, 80], [150, 66], [118, 61], [60, 55], [-6, 61], [-10, 0]]
      .map(([u, a]) => at(u, a));
    g.beginPath();
    g.moveTo((T[T.length - 1].x + T[0].x) / 2, (T[T.length - 1].y + T[0].y) / 2);
    for (let i = 0; i < T.length; i++) { const p = T[i], q = T[(i + 1) % T.length]; g.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2); }
    g.closePath();
    g.fillStyle = kit.shirt; g.fill();
    g.save(); g.clip();
    if (kit.pattern === 'hoops') for (let u = -10; u < 200; u += 46) { const a = at(u, -100), c = at(u + 23, 100); poly(g, [a.x, a.y, at(u, 100).x, at(u, 100).y, c.x, c.y, at(u + 23, -100).x, at(u + 23, -100).y], kit.alt); }
    else if (kit.pattern === 'stripes') for (let a = -96; a < 100; a += 28) { const p = at(-20, a), q = at(200, a), r = at(200, a + 13), w = at(-20, a + 13); poly(g, [p.x, p.y, q.x, q.y, r.x, r.y, w.x, w.y], kit.alt); }
    const tl = at(90, -82), tr = at(90, 82), tt = at(186, 0), tb = at(-10, 0);
    g.fillStyle = grad(g, tl.x, tl.y, tr.x, tr.y, [[0, 'rgba(0,0,0,0.3)'], [0.16, 'rgba(255,255,255,0.1)'], [0.4, 'rgba(255,255,255,0.05)'], [0.72, 'rgba(0,0,0,0.1)'], [1, 'rgba(0,0,0,0.45)']]);
    g.fillRect(b.x - 200, b.y - 260, 400, 300);
    g.fillStyle = grad(g, tt.x, tt.y, tb.x, tb.y, [[0, 'rgba(255,255,255,0.08)'], [0.6, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.16)']]);
    g.fillRect(b.x - 200, b.y - 260, 400, 300);
    // creases and the crest on his left chest
    g.strokeStyle = 'rgba(0,0,0,0.14)'; g.lineWidth = 2.2; g.lineCap = 'round';
    for (const [u0, a0, u1, a1] of [[10, -40, 34, -22], [8, 30, 30, 46], [40, -6, 58, 8], [140, -56, 120, -40], [140, 56, 120, 40]]) { const p = at(u0, a0), q = at(u1, a1); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); }
    g.lineCap = 'butt';
    g.restore();
    const cr = at(140, 30);
    g.save(); g.translate(cr.x, cr.y); g.rotate(Math.atan2(ay, ax));
    g.beginPath(); g.moveTo(-8, -9); g.lineTo(8, -9); g.lineTo(8, 2); g.quadraticCurveTo(8, 9, 0, 12); g.quadraticCurveTo(-8, 9, -8, 2); g.closePath();
    g.fillStyle = kit.trim; g.fill(); g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1; g.stroke();
    dot(g, 0, 1, 3.4, kit.shirt);
    g.restore();

    // neck and collar
    const n0 = at(BD.TORSO - 8, 0), n1 = at(BD.TORSO + BD.NECK + 16, 0);
    seg(g, n0, n1, 17, 16, skin, 0, 1, [false, true]);
    const ns = at(BD.TORSO + BD.NECK + 8, 0);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(ns.x, ns.y, 16, 9, Math.atan2(ay, ax), 0, TAU); g.fill();
    const c0 = at(BD.TORSO + 2, -24), c1 = at(BD.TORSO - 14, 0), c2 = at(BD.TORSO + 2, 24);
    g.strokeStyle = kit.trim; g.lineWidth = 6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(c0.x, c0.y); g.quadraticCurveTo(c1.x, c1.y, c2.x, c2.y); g.stroke();
    g.lineCap = 'butt';

    drawHeadFront(g, P.head, Math.atan2(ay, ax), skin, hair, look);

    // the juggling leg, nearest you
    drawLegFront(g, P.legs.A, kit, skin, sh, 0, 1.04);
  }

  function drawHeadFront(g, H, roll, skin, hair, look) {
    const lx = KU.clamp((look.x - H.x) / 260, -1, 1), ly = KU.clamp((look.y - H.y) / 300, -1, 1);
    g.save(); g.translate(H.x, H.y); g.rotate(roll + lx * 0.1);
    const face = new Path2D('M0 -44 C22 -44 34 -30 34 -10 C34 6 32 18 26 28 C20 37 10 42 0 42 C-10 42 -20 37 -26 28 C-32 18 -34 6 -34 -10 C-34 -30 -22 -44 0 -44 Z');
    // ears
    for (const sx of [-1, 1]) {
      g.beginPath(); g.ellipse(sx * 33, 2, 7, 11, sx * 0.15, 0, TAU); g.fillStyle = shade(skin, -0.08); g.fill();
      g.strokeStyle = shade(skin, -0.3); g.lineWidth = 1.5; g.beginPath(); g.ellipse(sx * 33.5, 2, 3.4, 6.5, sx * 0.15, 0, TAU); g.stroke();
    }
    g.fillStyle = skin; g.fill(face);
    const fg = g.createRadialGradient(-10, -8, 6, 0, 0, 50);
    fg.addColorStop(0, 'rgba(255,255,255,0.14)'); fg.addColorStop(0.55, 'rgba(0,0,0,0)'); fg.addColorStop(1, 'rgba(0,0,0,0.34)');
    g.fillStyle = fg; g.fill(face);
    g.fillStyle = grad(g, -34, 0, 34, 0, [[0, 'rgba(0,0,0,0.05)'], [0.6, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.18)']]); g.fill(face);
    // hair
    const hp = new Path2D('M-35 -6 C-37 -34 -20 -51 0 -51 C22 -51 38 -34 35 -6 C33 -14 31 -21 25 -26 C15 -31 -3 -32 -15 -29 C-25 -26 -32 -17 -35 -6 Z');
    g.fillStyle = hair; g.fill(hp);
    g.fillStyle = vlin(g, -52, -6, [[0, 'rgba(255,255,255,0.18)'], [0.5, 'rgba(255,255,255,0.03)'], [1, 'rgba(0,0,0,0.18)']]); g.fill(hp);
    // brows
    g.strokeStyle = hair; g.lineWidth = 3.8; g.lineCap = 'round';
    const by = -11 + ly * 1.5;
    for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(sx * 24, by + 2); g.quadraticCurveTo(sx * 16, by - 3, sx * 7, by); g.stroke(); }
    // eyes, watching the ball
    for (const sx of [-1, 1]) {
      const ex = sx * 14.5, ey = -1 + ly * 1.2;
      g.save(); g.beginPath(); g.ellipse(ex, ey, 7.4, 3.9, 0, 0, TAU); g.fillStyle = '#f3eee6'; g.fill(); g.clip();
      dot(g, ex + lx * 2.6, ey + ly * 1.6, 3.5, '#3b2a1c'); dot(g, ex + lx * 2.6, ey + ly * 1.6, 1.7, '#0d0805');
      dot(g, ex + lx * 2.6 - 1.2, ey + ly * 1.6 - 1.2, 0.9, 'rgba(255,255,255,0.9)');
      g.restore();
      g.strokeStyle = 'rgba(28,16,8,0.75)'; g.lineWidth = 1.7;
      g.beginPath(); g.ellipse(ex, ey, 7.4, 3.9, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    }
    // nose
    g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(4, 0); g.quadraticCurveTo(6, 10, 5, 15); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.ellipse(-1, 12, 3.4, 4, 0, 0, TAU); g.fill();
    g.fillStyle = shade(skin, -0.42);
    for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * 4.6, 17.5, 2.6, 1.4, sx * 0.3, 0, TAU); g.fill(); }
    // mouth
    g.strokeStyle = shade(skin, -0.45); g.lineWidth = 2;
    g.beginPath(); g.moveTo(-10, 27); g.quadraticCurveTo(0, 25, 10, 27); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.1)'; g.beginPath(); g.ellipse(0, 30.5, 7, 2.2, 0, 0, TAU); g.fill();
    g.lineCap = 'butt';
    g.restore();
  }

  function playerLooks() {
    return { kit: item('kit', save.eq.kit), skin: KU.SKINS[save.skin] || KU.SKINS[1], sh: item('shoe', save.eq.shoe), hair: HAIR[save.skin] || HAIR[1] };
  }

  // A standing pose for the shop.
  function standingPose(x) {
    const body = KU.newBody(x), hip = KU.hipOf(body, -1);
    const foot = { x: hip.x - 6, y: BD.LOW - 40, ang: 0 };
    return KU.pose(body, foot, { x: KU.hipOf(body, 1).x + 6, y: BD.FOOT_REST, z: 0 });
  }

  // ---------- frame ----------

  function blockColor(hp) { return ['#ffc93c', '#ff8a3d', '#ff4d6d'][KU.clamp(hp, 1, 3) - 1]; }

  function draw() {
    if (!cv.width) return;
    ensureBg();
    const g = ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(bgCache, 0, 0);
    g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    const W = world.w, b = G.ball, r = G.run;

    if (save.eq.bg === 'snow') {
      if (G.flakes.length < 70) for (let i = 0; i < 70; i++) G.flakes.push({ x: Math.random() * W, y: Math.random() * 1000, s: 1.2 + Math.random() * 2.8, v: 30 + Math.random() * 70 });
      for (const fl of G.flakes) {
        if (G.screen !== 'pause') { fl.y += fl.v / 60; fl.x += Math.sin((G.time + fl.s) * 1.3) * 0.3; }
        if (fl.y > 1000) { fl.y = -5; fl.x = Math.random() * W; }
        dot(g, fl.x, fl.y, fl.s, 'rgba(255,255,255,0.85)');
      }
    }

    // Soft shadows: floodlights throw one to each side.
    const gy = world.ground;
    const shadow = (x, h, w, line = gy) => {
      const k = Math.max(0.15, 1 - h / 800), y0 = line + 6;
      for (const off of [-0.5, 0.5]) {
        const sx = x + off * w * (1.2 - k), sg = g.createRadialGradient(sx, y0, 0, sx, y0, w * k * 1.3);
        sg.addColorStop(0, `rgba(0,0,0,${0.32 * k})`); sg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = sg; g.save(); g.translate(sx, y0); g.scale(1, 0.22); g.translate(-sx, -y0); g.beginPath(); g.arc(sx, y0, w * k * 1.3, 0, TAU); g.fill(); g.restore();
      }
    };
    shadow(b.x, Math.max(0, gy - b.y - b.r), b.r * 1.2);
    if (!G.pose) settleBody();
    const P = G.pose, BB = KU.BODY, L = playerLooks();
    shadow(G.body.x, 0, 84, BB.STAND - 4);
    shadow(G.rest.x, Math.max(0, BB.STAND - G.rest.y - 22), 40, BB.STAND - 2);
    const fl = BB.STAND + BB.PERSP * (G.foot.z || 0);
    shadow(G.foot.x, Math.max(0, fl - G.foot.y - 22), 42, fl - 2);

    drawPlayerFront(g, P, L.kit, L.skin, L.sh, L.hair, { x: b.x, y: b.y }, G.time);
    // Targets and blocks float in front of him, so they are never hidden.
    if (r) {
      r.targets.forEach((t, i) => {
        const x = t.x * W, y = t.y * 1000 + (t.got ? 0 : Math.sin(G.time * 2 + i) * 4), R = KU.TARGET_R;
        if (t.got) {
          if (t.pop < 1) { g.globalAlpha = 1 - t.pop; g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); g.arc(x, y, R * (1 + t.pop * 0.8), 0, TAU); g.stroke(); g.globalAlpha = 1; }
          return;
        }
        glow(g, x, y, R * 1.9, '#ff3b3b', 0.28);
        g.lineWidth = 7; g.strokeStyle = '#f4f6fa'; g.beginPath(); g.arc(x, y, R - 4, 0, TAU); g.stroke();
        g.lineWidth = 5; g.strokeStyle = '#ff3b3b'; g.beginPath(); g.arc(x, y, R * 0.62, 0, TAU); g.stroke();
        dot(g, x, y, R * 0.26, '#ff3b3b');
        g.lineWidth = 1.5; g.strokeStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(x, y, R, 0, TAU); g.stroke();
      });
      for (const bl of r.blocks) {
        if (bl.dead) continue;
        const x = bl.x * W - KU.BLOCK_W / 2, y = bl.y * 1000 - KU.BLOCK_H / 2, col = blockColor(bl.hp);
        rr(g, x + 2, y + 6, KU.BLOCK_W, KU.BLOCK_H, 8); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fill();
        rr(g, x, y, KU.BLOCK_W, KU.BLOCK_H, 8); g.fillStyle = vlin(g, y, y + KU.BLOCK_H, [[0, shade(col, 0.25)], [0.5, col], [1, shade(col, -0.3)]]); g.fill();
        g.strokeStyle = shade(col, 0.5); g.lineWidth = 1.5; g.stroke();
        rr(g, x + 5, y + 3, KU.BLOCK_W - 10, 7, 4); g.fillStyle = 'rgba(255,255,255,0.4)'; g.fill();
        if (bl.hp < bl.max) {
          g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2; g.beginPath();
          g.moveTo(x + 30, y); g.lineTo(x + 40, y + 14); g.lineTo(x + 34, y + 22); g.lineTo(x + 46, y + KU.BLOCK_H);
          if (bl.max - bl.hp > 1) { g.moveTo(x + 62, y); g.lineTo(x + 56, y + 16); g.lineTo(x + 66, y + KU.BLOCK_H); }
          g.stroke();
        }
        if (bl.hp > 1) for (let i = 0; i < bl.hp; i++) dot(g, x + KU.BLOCK_W / 2 - (bl.hp - 1) * 7 + i * 14, y + KU.BLOCK_H / 2 + 3, 3.5, 'rgba(0,0,0,0.5)');
        if (bl.flash > 0) { rr(g, x, y, KU.BLOCK_W, KU.BLOCK_H, 8); g.fillStyle = `rgba(255,255,255,${bl.flash * 0.8})`; g.fill(); }
      }
    }

    const look = KU.findById(KU.BALLS, b.type).look, sp = Math.hypot(b.vx, b.vy);
    if (sp > 1500) {
      for (const [k, a] of [[0.012, 0.08], [0.006, 0.14]]) { g.globalAlpha = a; dot(g, b.x - b.vx * k, b.y - b.vy * k, b.r, look.base); }
      g.globalAlpha = 1;
    }
    // A touch squashes the ball against the boot for a moment.
    const q = G.squash, a = q ? q.amt * Math.max(0, 1 - q.t / 0.09) : 0;
    g.save();
    if (a > 0) { const th = Math.atan2(q.ny, q.nx); g.translate(b.x, b.y); g.rotate(th); g.scale(1 - a, 1 + a * 0.5); g.rotate(-th); g.translate(-b.x, -b.y); }
    drawBall(g, look, b.x, b.y, b.r, b.ang, b.rollAng);
    g.restore();

    for (const p of G.parts) {
      g.globalAlpha = Math.max(0, 1 - p.t / p.life);
      g.fillStyle = p.color;
      if (p.shape === 'rect') { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); g.restore(); }
      else { g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill(); }
    }
    g.globalAlpha = 1;

    if (b.y + b.r < 0) {
      const x = KU.clamp(b.x, 40, W - 40), y = 160;
      dot(g, x, y + 18, 30, 'rgba(4,10,24,0.6)');
      poly(g, [x, y - 30, x - 16, y - 8, x + 16, y - 8], '#ffffff');
      drawBall(g, look, x, y + 18, 18, b.ang);
    }

    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (const p of G.popups) {
      const a = Math.min(1, (1.15 - p.t) * 3), s = p.t < 0.12 ? 0.6 + (p.t / 0.12) * 0.4 : 1;
      g.globalAlpha = a;
      g.font = `800 ${Math.round(p.size * 1.15 * s)}px ${FONT}`;
      const y = p.y - p.t * 80;
      g.lineWidth = 6; g.strokeStyle = 'rgba(2,6,16,0.55)'; g.strokeText(p.text, p.x, y);
      g.fillStyle = p.color; g.fillText(p.text, p.x, y);
    }
    g.globalAlpha = 1;
  }

  let last = performance.now();
  function frame(now) {
    const dt = KU.clampDt((now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // ---------- screens ----------

  const SCREENS = ['home', 'pause', 'over', 'levels', 'shop', 'missions'];
  function show(name) {
    G.screen = name;
    for (const s of SCREENS) $(s).classList.toggle('on', s === name);
    $('hud').classList.toggle('on', name === 'play' || name === 'pause' || name === 'over');
    if (name !== 'play') G.pointer = null;
  }
  let toastT = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
  }

  let shownScore = -1;
  function updateHud() {
    const r = G.run; if (!r) return;
    const n = r.level ? r.touches : r.score, el = $('score');
    if (n !== shownScore) { el.textContent = n; el.classList.remove('bump'); void el.offsetWidth; if (n > 0) el.classList.add('bump'); shownScore = n; }
    $('hudSub').textContent = r.level ? `Level ${r.level.n}` : `Best ${save.best}`;
    const m = KU.trickMult(r.touches), mult = $('mult');
    mult.hidden = m < 2; mult.textContent = `Tricks x${m}`;
    const goal = $('goal');
    goal.hidden = !r.level;
    if (r.level) goal.textContent = goalChip(r.level, r.goalCount);
  }

  function goHome() {
    G.run = null;
    resetDemo();
    renderHome();
    show('home');
  }
  function pause() { if (G.screen === 'play') { show('pause'); } }
  function resume() { show('play'); last = performance.now(); }

  function claimable() { return KU.ensureMissions(save, today()).filter(m => !m.claimed && m.progress >= m.goal).length; }
  function renderHome() {
    $('homeCoins').textContent = save.coins;
    $('homeBest').textContent = `Best ${save.best}`;
    const n = claimable(), badge = $('mBadge');
    badge.hidden = !n; badge.textContent = n;
    setToggle($('soundBtn'), save.set.sound, 'Sound');
    setToggle($('vibeBtn'), save.set.vibe, 'Vibration');
  }
  function setToggle(btn, on, label) { btn.setAttribute('aria-pressed', String(on)); btn.querySelector('span').textContent = `${label} ${on ? 'on' : 'off'}`; }

  const STAR = '<svg viewBox="0 0 24 24"><path fill="F" d="M12 2.4l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.3l-5.9 3.1 1.2-6.5L2.5 9.3l6.6-.9z"/></svg>';
  const starsHtml = (n, cls = '') => `<div class="stars ${cls}">${[1, 2, 3].map(i => STAR.replace('F', i <= n ? '#ffc93c' : '#ffffff30')).join('')}</div>`;
  const KIND_ICON = {
    juggle: '<svg class="k" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#fff"/><path d="M12 7.5l3 2.2-1.1 3.5h-3.8L9 9.7z" fill="#0b1426"/></svg>',
    targets: '<svg class="k" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#fff"/><circle cx="12" cy="12" r="7" fill="#ff4545"/><circle cx="12" cy="12" r="4" fill="#fff"/><circle cx="12" cy="12" r="1.8" fill="#ff4545"/></svg>',
    blocks: '<svg class="k" viewBox="0 0 24 24"><rect x="2" y="5" width="9" height="6" rx="1.5" fill="#ffc93c"/><rect x="13" y="5" width="9" height="6" rx="1.5" fill="#ff9f1c"/><rect x="7" y="13" width="10" height="6" rx="1.5" fill="#ff5d73"/></svg>',
    tricks: '<svg class="k" viewBox="0 0 24 24" fill="none" stroke="#ffc93c" stroke-width="2.6" stroke-linecap="round"><path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M17.5 3v4.2h-4.2"/></svg>'
  };
  const LOCK = '<svg class="k" viewBox="0 0 24 24" fill="#9fb0cc"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="#9fb0cc" stroke-width="2.4"/></svg>';

  function unlocked(i) { return i === 0 || !!save.levels[KU.LEVELS[i - 1].id]; }
  function renderLevels() {
    let total = 0;
    $('lvGrid').innerHTML = KU.LEVELS.map((l, i) => {
      const st = save.levels[l.id] || 0, open = unlocked(i);
      total += st;
      return `<button class="lvt${st ? ' done' : ''}" data-lv="${l.id}" ${open ? '' : 'disabled'} aria-label="Level ${l.n}: ${goalLabel(l)}${st ? `, ${st} stars` : open ? '' : ', locked'}"><b>${l.n}</b>${open ? KIND_ICON[l.kind] : LOCK}${open ? starsHtml(st, 'sm') : ''}</button>`;
    }).join('');
    $('lvStars').textContent = `${total}/90 stars`;
  }

  const CATS = [['ball', 'Balls'], ['shoe', 'Boots'], ['kit', 'Kits'], ['bg', 'Fields']];
  let shopTab = 'ball';
  function renderShop() {
    $('shopCoins').textContent = save.coins;
    $('tabs').innerHTML = CATS.map(([c, n]) => `<button class="tab" role="tab" data-tab="${c}" aria-selected="${c === shopTab}">${n}</button>`).join('');
    const sk = $('skins');
    sk.hidden = shopTab !== 'kit';
    sk.innerHTML = '<span>Skin tone</span>' + KU.SKINS.map((c, i) => `<button class="sw" data-skin="${i}" aria-label="Skin tone ${i + 1}" aria-pressed="${save.skin === i}" style="background:${c}"></button>`).join('');
    $('shopGrid').innerHTML = KU.SHOP[shopTab].map(it => {
      const own = save.owned[shopTab].includes(it.id), on = save.eq[shopTab] === it.id;
      const btn = on ? '<button class="btn sm ok" disabled>In use</button>'
        : own ? `<button class="btn sm alt" data-use="${it.id}">Use</button>`
        : `<button class="btn sm" data-buy="${it.id}" ${save.coins < it.price ? 'disabled' : ''} aria-label="Buy ${it.name} for ${it.price} coins"><span class="coin">${it.price}</span></button>`;
      return `<div class="item${on ? ' on' : ''}"><canvas width="300" height="225" data-prev="${it.id}"></canvas><div class="nm">${it.name}</div>${it.note ? `<div class="nt">${it.note}</div>` : ''}<div class="grow"></div>${btn}</div>`;
    }).join('');
    for (const c of $('shopGrid').querySelectorAll('canvas')) preview(c, shopTab, c.dataset.prev);
  }

  function preview(c, cat, id) {
    const g = c.getContext('2d'), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    if (cat === 'bg') { g.save(); g.scale(H / 1000, H / 1000); FIELDS[id](g, W / (H / 1000)); g.restore(); return; }
    g.fillStyle = vlin(g, 0, H, [[0, '#16243f'], [1, '#0a1222']]); g.fillRect(0, 0, W, H);
    glow(g, W * 0.5, H * 0.15, W * 0.75, '#9fb8ff', 0.2);
    if (cat === 'ball') { const t = item('ball', id); drawBall(g, t.look, W / 2, H / 2, 40 + t.r * 0.75, 0.6); return; }
    g.save();
    if (cat === 'shoe') { g.translate(W / 2 - 6, H / 2 + 6); g.scale(1.6, 1.6); drawBoot(g, 0, 0, -0.06, item('shoe', id)); }
    else {
      const k = (H * 0.94) / 650, P = standingPose(300), L = playerLooks();
      g.translate(W / 2 - 300 * k, H * 0.03 - 262 * k); g.scale(k, k);
      drawPlayerFront(g, P, item('kit', id), L.skin, L.sh, L.hair, { x: 300, y: 200 }, 0.6);
    }
    g.restore();
  }

  function renderMissions() {
    $('misCoins').textContent = save.coins;
    const list = KU.ensureMissions(save, today());
    $('mList').innerHTML = list.map((m, i) => {
      const done = m.progress >= m.goal;
      return `<div class="mis"><div><div class="mt">${m.label}</div><div class="mr"><span class="coin">${m.reward}</span></div></div>` +
        (m.claimed ? '<span class="claimed">Claimed</span>' : `<button class="btn sm" data-claim="${i}" ${done ? '' : 'disabled'}>Claim</button>`) +
        `<div class="bo"><div class="bi" style="width:${Math.round((m.progress / m.goal) * 100)}%"></div></div><div class="mp">${m.progress}/${m.goal}</div></div>`;
    }).join('');
    const stars = Object.values(save.levels).reduce((a, b) => a + b, 0);
    $('stats').innerHTML = [[save.best, 'Best score'], [save.totalJuggles, 'Total juggles'], [save.runs, 'Runs played'], [`${stars}/90`, 'Level stars']]
      .map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  }

  function showOver() {
    const r = G.run, lv = r.level;
    const coins = r.coins ? `<div class="earn"><span class="coin">+${r.coins}</span></div>` : '';
    let h;
    if (r.kind === 'endless') {
      h = `<h2>${r.newBest ? 'New best!' : 'Ball down!'}</h2><div class="num">${r.score}</div>` +
        `<p class="sub">${r.touches} juggles${r.tricks ? ` · ${r.tricks} trick${r.tricks > 1 ? 's' : ''}` : ''} · Best ${save.best}</p>${coins}` +
        '<button class="btn big" data-act="again">Play again</button><button class="btn alt" data-act="home">Home</button>';
    } else if (r.win) {
      const next = KU.LEVELS[lv.n];
      const rule = lv.starBy === 'touches'
        ? `${r.touches} touches · 3 stars at ${lv.stars[1]} or fewer`
        : `${r.tricks} trick${r.tricks === 1 ? '' : 's'} · 3 stars with ${lv.stars[1]}`;
      h = `<h2>Level ${lv.n} cleared</h2>${starsHtml(r.stars)}<p class="sub">${rule}</p>${coins}` +
        (next ? '<button class="btn big" data-act="next">Next level</button>' : '<p class="sub">You cleared every level!</p>') +
        '<div class="row"><button class="btn alt sm" data-act="again">Replay</button><button class="btn alt sm" data-act="levels">Levels</button></div>';
    } else {
      h = `<h2>Ball down!</h2><p class="sub">Level ${lv.n} · ${goalChip(lv, r.goalCount)}</p>` +
        '<button class="btn big" data-act="again">Try again</button><button class="btn alt" data-act="levels">Levels</button>';
    }
    $('overCard').innerHTML = h;
    show('over');
    if (r.coins) sfx.coin();
  }

  function openLevels() { renderLevels(); show('levels'); }
  function startLevel(id) { const lv = KU.LEVELS.find(l => l.id === id); if (lv) newRun('level', lv); }

  // ---------- buttons ----------

  const on = (id, fn) => $(id).addEventListener('click', e => { sfx.unlock(); sfx.click(); fn(e); });
  on('playBtn', () => newRun('endless', null));
  on('levelsBtn', openLevels);
  on('shopBtn', () => { renderShop(); show('shop'); });
  on('missionsBtn', () => { renderMissions(); show('missions'); });
  on('soundBtn', () => { save.set.sound = !save.set.sound; persist(); renderHome(); });
  on('vibeBtn', () => { save.set.vibe = !save.set.vibe; persist(); renderHome(); buzz(30); });
  on('pauseBtn', pause);
  // The switch button acts on press, so it can be timed like a touch; keyboard
  // activation (Enter or Space on the focused button) arrives as a click.
  $('footBtn').addEventListener('pointerdown', e => { e.preventDefault(); switchFeet(); });
  $('footBtn').addEventListener('click', e => { if (e.detail === 0) switchFeet(); });
  on('resumeBtn', resume);
  on('restartBtn', () => newRun(G.run.kind, G.run.level));
  on('pauseHomeBtn', goHome);
  for (const b of document.querySelectorAll('[data-home]')) b.addEventListener('click', () => { sfx.click(); goHome(); });

  $('overCard').addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    sfx.click();
    const r = G.run, act = a.dataset.act;
    if (act === 'again') newRun(r.kind, r.level);
    else if (act === 'home') goHome();
    else if (act === 'levels') { G.run = null; resetDemo(); openLevels(); }
    else if (act === 'next') newRun('level', KU.LEVELS[r.level.n]);
  });
  $('lvGrid').addEventListener('click', e => { const t = e.target.closest('[data-lv]'); if (t && !t.disabled) { sfx.click(); startLevel(t.dataset.lv); } });
  $('tabs').addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) { sfx.click(); shopTab = t.dataset.tab; renderShop(); } });
  $('skins').addEventListener('click', e => { const t = e.target.closest('[data-skin]'); if (t) { sfx.click(); save.skin = +t.dataset.skin; persist(); renderShop(); } });
  $('shopGrid').addEventListener('click', e => {
    const use = e.target.closest('[data-use]'), buy = e.target.closest('[data-buy]');
    if (use) { KU.equip(save, shopTab, use.dataset.use); sfx.click(); }
    else if (buy && !buy.disabled) {
      const id = buy.dataset.buy;
      if (KU.buy(save, shopTab, id)) { KU.equip(save, shopTab, id); sfx.coin(); toast(`${item(shopTab, id).name} is yours`); }
    } else return;
    persist(); resetDemo(); bgCache = null; renderShop();
  });
  $('mList').addEventListener('click', e => {
    const t = e.target.closest('[data-claim]'); if (!t) return;
    if (KU.claimMission(save, +t.dataset.claim)) { sfx.coin(); persist(); renderMissions(); toast('Coins added'); }
  });

  // ---------- start ----------

  window.KUdebug = {
    get state() { return G; }, get world() { return world; }, get scale() { return scale; },
    start(kind, levelId) { if (kind === 'level') startLevel(levelId); else newRun('endless', null); },
    home: goHome,
    switchFeet
  };

  function boot(d) {
    save = stored() || (d && d.save ? KU.loadSave(JSON.stringify(d.save)) : KU.defaultSave());
    KU.ensureMissions(save, today());
    persist();
    resize();
    goHome();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fontsReady = 1; });
    requestAnimationFrame(t => { last = t; frame(t); });
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ save }));
  if (hot && hot.ready) hot.ready(boot); else boot((hot && hot.data) || {});
}
