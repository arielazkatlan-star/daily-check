/* Keepy Up — drawing, input, sound and screens. The rules live in core.js (window.KU). */
{
  'use strict';
  const $ = id => document.getElementById(id);
  const stage = $('stage'), cv = $('cv'), ctx = cv.getContext('2d');
  const STORE = 'keepyup.v1';
  const TAU = Math.PI * 2;
  const SENS = { mouse: 1, pen: 1.2, touch: 1.35 };
  const FONT = '"Lilita One", "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif';

  let save = KU.defaultSave();
  const world = { w: 500, h: 1000, ground: 940 };
  let scale = 1, dpr = 1, bgCache = null, bgKey = '';

  const G = {
    screen: 'home',
    run: null,
    ball: KU.makeBall('classic', 250, 320),
    foot: { x: 250, y: 640, ang: 0 },
    prevFoot: { x: 250, y: 640, ang: 0 },
    target: { x: 250, y: 640 },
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
  function bounds() { return { x0: 70, x1: world.w - 70, y0: 380, y1: world.ground - 34 }; }
  function clampFoot(f) { const b = bounds(); f.x = KU.clamp(f.x, b.x0, b.x1); f.y = KU.clamp(f.y, b.y0, b.y1); }
  function keepInside() {
    const b = G.ball;
    b.x = KU.clamp(b.x, b.r, world.w - b.r);
    clampFoot(G.foot); clampFoot(G.target); clampFoot(G.prevFoot);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(stage);

  // ---------- input ----------

  cv.addEventListener('pointerdown', e => {
    sfx.unlock();
    if (G.screen !== 'play' || !G.run || G.run.over) return;
    if (G.pointer && G.pointer.id !== e.pointerId) return; // a second finger does nothing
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
    if (e.key.startsWith('Arrow')) { G.keys[e.key] = true; if (!G.run.started) startBall(); e.preventDefault(); }
  });
  addEventListener('keyup', e => { delete G.keys[e.key]; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G.screen === 'play' && G.run && G.run.started && !G.run.over) pause(); });

  // ---------- runs ----------

  function newRun(kind, level) {
    G.ball = KU.makeBall(save.eq.ball, world.w / 2, 360);
    G.foot = { x: world.w / 2, y: 800, ang: 0 };
    G.prevFoot = { ...G.foot };
    G.target = { x: world.w / 2, y: 800 };
    G.fvx = 0; G.pointer = null; G.keys = {};
    G.tracker.reset(); G.popups = []; G.parts = []; G.lastTouch = -1;
    G.run = {
      kind, level, started: false, over: false, win: false, overT: 0,
      score: 0, touches: 0, tricks: 0, atw: 0, sky: 0, goalCount: 0, coins: 0, stars: 0, newBest: false,
      targets: level && level.kind === 'targets' ? level.items.map(t => ({ x: t.x, y: t.y, got: false, pop: 0 })) : [],
      blocks: level && level.kind === 'blocks' ? level.items.map(b => ({ x: b.x, y: b.y, hp: b.hp, max: b.hp, dead: false, flash: 0 })) : []
    };
    const hint = $('hint');
    hint.innerHTML = level
      ? `Level ${level.n}<small>${goalLabel(level)}. Hold and drag to move your foot</small>`
      : 'Hold and drag to move your foot<small>Keep the ball off the ground</small>';
    hint.classList.remove('off');
    show('play');
    updateHud();
  }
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
      popup(t.label, b.x, b.y - 90 - i * 46, '#ffd23f', 30);
      popup('+' + pts, b.x, b.y - 54 - i * 46, '#fff', 26);
    });
    if (got.length) { sfx.trick(); buzz(25); burst(b.x, b.y, 18, ['#ffd23f', '#fff', '#ff8a3d'], 520, 6); }
    sfx.kick(Math.min(1, Math.abs(b.vy) / 2400));
    buzz(12);
    burst(hit.cx, hit.cy - KU.C.FOOT_R, 6, ['#ffffff', '#e8f5e9'], 220, 4, 900, 0.35);
    if (r.touches % 25 === 0) {
      popup(r.touches + '!', world.w / 2, 300, '#fff', 54);
      if (r.touches <= 100) popup(`Tricks x${mult}`, world.w / 2, 360, '#ffd23f', 30);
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
      burst(t.x * world.w, t.y * world.h, 20, ['#ff4d4d', '#fff', '#ffd23f'], 420, 6);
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
    const f = G.foot, t = G.target;
    G.prevFoot = { x: f.x, y: f.y, ang: f.ang };
    const kx = (G.keys.ArrowRight ? 1 : 0) - (G.keys.ArrowLeft ? 1 : 0), ky = (G.keys.ArrowDown ? 1 : 0) - (G.keys.ArrowUp ? 1 : 0);
    if (kx || ky) { t.x += kx * 900 * dt; t.y += ky * 900 * dt; clampFoot(t); }
    const k = 1 - Math.exp(-dt * 38);
    f.x += (t.x - f.x) * k;
    f.y += (t.y - f.y) * k;
    const vx = dt > 0 ? (f.x - G.prevFoot.x) / dt : 0;
    G.fvx += (vx - G.fvx) * Math.min(1, dt * 12);
    f.ang = KU.clamp(-G.fvx * 0.00012, -0.22, 0.22);
  }

  function update(dt) {
    G.time += dt;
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
      b.y = 360 + Math.sin(G.time * 3) * 8;
      return;
    }
    const res = KU.stepFrame(b, G.prevFoot, G.foot, dt, world, eachSub);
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
    const b = G.ball, base = 640;
    G.target.x = b.x + b.vx * 0.1;
    G.target.y = base - (b.vy > 0 && b.y > base - 230 ? 16 : 0);
    clampFoot(G.target);
    moveFoot(dt);
    KU.stepFrame(b, G.prevFoot, G.foot, dt, world);
    G.tracker.reset();
    if (b.y + b.r >= world.ground - 1 || b.y < -400) resetDemo();
  }
  function resetDemo() {
    G.ball = KU.makeBall(save.eq.ball, world.w / 2, 330);
    G.foot = { x: world.w / 2, y: 640, ang: 0 };
    G.prevFoot = { ...G.foot };
    G.target = { x: world.w / 2, y: 640 };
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
    const cols = ['#ffd23f', '#ff4d6d', '#4bb8ff', '#ffffff', '#7ee081', '#ff8a3d'];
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
  function lin(g, y0, y1, stops) { const gr = g.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; }
  function box(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
  function dot(g, x, y, r, c) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  function poly(g, pts, c) { g.fillStyle = c; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill(); }
  function cloud(g, x, y, s, c) { dot(g, x, y, 26 * s, c); dot(g, x + 30 * s, y - 14 * s, 32 * s, c); dot(g, x + 62 * s, y - 2 * s, 25 * s, c); box(g, x, y - 4 * s, 62 * s, 26 * s, c); }
  function stripes(g, W, top, c2, n = 9) {
    g.fillStyle = c2;
    for (let i = 0; i < n; i += 2) {
      const xb0 = (i / n) * W * 1.8 - W * 0.4, xb1 = ((i + 1) / n) * W * 1.8 - W * 0.4;
      const xt0 = W / 2 + (xb0 - W / 2) * 0.45, xt1 = W / 2 + (xb1 - W / 2) * 0.45;
      g.beginPath(); g.moveTo(xt0, top); g.lineTo(xt1, top); g.lineTo(xb1, 1000); g.lineTo(xb0, 1000); g.closePath(); g.fill();
    }
  }
  function tree(g, x, y, s) {
    box(g, x - 7 * s, y - 10 * s, 14 * s, 60 * s, '#6b4a2e');
    dot(g, x, y - 40 * s, 44 * s, '#3a8a3b'); dot(g, x - 30 * s, y - 14 * s, 32 * s, '#3a8a3b'); dot(g, x + 30 * s, y - 16 * s, 34 * s, '#347f36');
    dot(g, x - 12 * s, y - 56 * s, 22 * s, '#52a64c');
  }
  function pine(g, x, y, s) {
    box(g, x - 6 * s, y - 12 * s, 12 * s, 30 * s, '#5a4030');
    for (let i = 0; i < 3; i++) {
      const w = (64 - i * 14) * s, top = y - (40 + i * 38) * s;
      poly(g, [x, top - 40 * s, x + w, top + 30 * s, x - w, top + 30 * s], i % 2 ? '#2a5a4c' : '#2f6655');
      poly(g, [x, top - 40 * s, x + w * 0.42, top - 8 * s, x - w * 0.42, top - 8 * s], '#f4f8fc');
    }
  }

  // ---------- fields ----------

  const FIELDS = {
    park(g, W) {
      box(g, 0, 0, W, 860, lin(g, 0, 860, [[0, '#5bbcf7'], [1, '#d6f0ff']]));
      dot(g, W * 0.8, 150, 110, '#fff6cf44'); dot(g, W * 0.8, 150, 62, '#fff3c4');
      cloud(g, W * 0.08, 230, 1.1, '#ffffffee'); cloud(g, W * 0.52, 120, 0.8, '#ffffffdd'); cloud(g, W * 0.7, 330, 0.6, '#ffffffcc');
      g.fillStyle = '#a9dc91'; g.beginPath(); g.moveTo(0, 760); g.quadraticCurveTo(W * 0.3, 660, W * 0.6, 740); g.quadraticCurveTo(W * 0.85, 690, W, 730); g.lineTo(W, 860); g.lineTo(0, 860); g.fill();
      for (let i = 0; i < 4; i++) tree(g, W * (0.06 + i * 0.3), 800 - (i % 2) * 14, 0.9 + (i % 2) * 0.2);
      const gx = W * 0.5, gw = W * 0.36;
      g.strokeStyle = '#ffffff55'; g.lineWidth = 1.5;
      for (let x = gx; x <= gx + gw; x += 12) { g.beginPath(); g.moveTo(x, 770); g.lineTo(x, 850); g.stroke(); }
      for (let y = 770; y <= 850; y += 12) { g.beginPath(); g.moveTo(gx, y); g.lineTo(gx + gw, y); g.stroke(); }
      box(g, gx - 4, 764, gw + 8, 7, '#fff'); box(g, gx - 4, 764, 7, 92, '#fff'); box(g, gx + gw - 3, 764, 7, 92, '#fff');
      box(g, 0, 850, W, 150, lin(g, 850, 1000, [[0, '#5fbf4f'], [1, '#3e9b35']]));
      g.globalAlpha = 0.5; stripes(g, W, 850, '#4fae43'); g.globalAlpha = 1;
    },
    street(g, W) {
      box(g, 0, 0, W, 880, lin(g, 0, 880, [[0, '#2a3a72'], [0.55, '#d9735a'], [1, '#f5b36c']]));
      dot(g, W * 0.3, 560, 70, '#ffd9a0');
      const r = rng(7);
      for (let x = -20; x < W;) { const w = 60 + r() * 70, h = 220 + r() * 300; box(g, x, 840 - h, w, h, '#3b3557'); x += w + 8; }
      for (let x = -30; x < W;) {
        const w = 70 + r() * 80, h = 160 + r() * 240; box(g, x, 860 - h, w, h, '#24223a');
        for (let wy = 860 - h + 16; wy < 840; wy += 26) for (let wx = x + 10; wx < x + w - 14; wx += 20) box(g, wx, wy, 10, 14, r() > 0.55 ? '#ffd77a' : '#34304f');
        x += w + 6;
      }
      g.strokeStyle = '#c9d1e070'; g.lineWidth = 1.4;
      for (let x = -200; x < W + 200; x += 22) { g.beginPath(); g.moveTo(x, 700); g.lineTo(x + 160, 860); g.moveTo(x + 160, 700); g.lineTo(x, 860); g.stroke(); }
      for (let x = 0; x < W; x += 110) box(g, x, 690, 6, 170, '#9aa3b8');
      box(g, 0, 692, W, 5, '#9aa3b8');
      box(g, 0, 860, W, 140, lin(g, 860, 1000, [[0, '#4a5163'], [1, '#383d4c']]));
      g.strokeStyle = '#f2f2f2cc'; g.lineWidth = 5; g.beginPath(); g.ellipse(W / 2, 1000, W * 0.45, 90, 0, Math.PI, TAU); g.stroke();
      box(g, 0, 878, W, 5, '#ffd23fcc');
    },
    beach(g, W) {
      box(g, 0, 0, W, 720, lin(g, 0, 720, [[0, '#4cc3fb'], [1, '#e3f7ff']]));
      dot(g, W * 0.22, 170, 100, '#fff6c855'); dot(g, W * 0.22, 170, 58, '#fff2b8');
      cloud(g, W * 0.55, 210, 0.9, '#ffffffee'); cloud(g, W * 0.05, 360, 0.6, '#ffffffcc');
      box(g, 0, 700, W, 110, lin(g, 700, 810, [[0, '#0f8fc0'], [1, '#5ed0df']]));
      g.strokeStyle = '#ffffffaa'; g.lineWidth = 3;
      for (let y = 722; y < 800; y += 22) for (let x = (y % 44) - 20; x < W; x += 70) { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 15, y - 6, x + 30, y); g.stroke(); }
      box(g, 0, 800, W, 200, lin(g, 800, 1000, [[0, '#f7e0ab'], [1, '#e8c17b']]));
      const px = W * 0.86;
      g.strokeStyle = '#8a5a32'; g.lineWidth = 18; g.lineCap = 'round';
      g.beginPath(); g.moveTo(px, 880); g.quadraticCurveTo(px + 20, 720, px - 40, 600); g.stroke();
      g.strokeStyle = '#2f9e5b'; g.lineWidth = 14;
      for (const [dx, dy] of [[-120, 30], [-90, -50], [10, -70], [90, -20], [80, 50]]) { g.beginPath(); g.moveTo(px - 40, 600); g.quadraticCurveTo(px - 40 + dx * 0.5, 600 + dy - 40, px - 40 + dx, 600 + dy); g.stroke(); }
      g.lineCap = 'butt';
      const ux = W * 0.16;
      box(g, ux - 3, 760, 6, 120, '#ddd');
      for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? '#fff' : '#ff4d6d'; g.beginPath(); g.moveTo(ux, 760); g.arc(ux, 790, 90, Math.PI + (i / 6) * Math.PI, Math.PI + ((i + 1) / 6) * Math.PI); g.closePath(); g.fill(); }
    },
    stadium(g, W) {
      box(g, 0, 0, W, 620, lin(g, 0, 620, [[0, '#060f26'], [1, '#1a2b55']]));
      const r = rng(3);
      for (let i = 0; i < 40; i++) dot(g, r() * W, r() * 420, 1 + r() * 1.6, '#ffffffaa');
      for (const lx of [W * 0.1, W * 0.9]) {
        box(g, lx - 5, 140, 10, 420, '#1a2236');
        const glow = g.createRadialGradient(lx, 120, 10, lx, 120, 240); glow.addColorStop(0, '#fffbe6aa'); glow.addColorStop(1, '#fffbe600');
        g.fillStyle = glow; g.fillRect(lx - 240, -120, 480, 480);
        rr(g, lx - 44, 96, 88, 50, 6); g.fillStyle = '#2a3350'; g.fill();
        for (let a = 0; a < 4; a++) for (let b = 0; b < 2; b++) dot(g, lx - 30 + a * 20, 110 + b * 22, 7, '#fffbe6');
      }
      poly(g, [0, 520, W, 520, W, 560, 0, 560], '#11182b');
      box(g, 0, 556, W, 250, '#1b2440');
      const cols = ['#e94b4b', '#ffd23f', '#4bb8ff', '#ffffff', '#4fd97a', '#ff8a3d', '#c9b8ff'];
      for (let y = 574; y < 800; y += 20) { box(g, 0, y + 7, W, 4, '#141b31'); for (let x = 6 + (y % 40) / 4; x < W; x += 13) dot(g, x, y, 5, cols[Math.floor(r() * cols.length)] + 'cc'); }
      for (let x = 0, i = 0; x < W; x += 150, i++) {
        box(g, x, 800, 150, 40, i % 2 ? '#ffd23f' : '#1556c4');
        g.fillStyle = i % 2 ? '#1556c4' : '#ffffff'; g.font = `22px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KEEPY UP', x + 75, 821);
      }
      box(g, 0, 840, W, 160, lin(g, 840, 1000, [[0, '#2f9a44'], [1, '#257d37']]));
      g.globalAlpha = 0.45; stripes(g, W, 840, '#2a8a3c', 11); g.globalAlpha = 1;
      box(g, 0, 862, W, 4, '#ffffffb0');
    },
    rooftop(g, W) {
      box(g, 0, 0, W, 820, lin(g, 0, 820, [[0, '#ff6a5e'], [0.55, '#ffad66'], [1, '#ffdca0']]));
      dot(g, W * 0.5, 650, 170, '#fff0c844'); dot(g, W * 0.5, 650, 115, '#fff1c9');
      const r = rng(11);
      for (let x = -10; x < W;) { const w = 40 + r() * 60, h = 120 + r() * 200; box(g, x, 800 - h, w, h, '#c4607a'); x += w + 4; }
      for (let x = -30; x < W;) { const w = 60 + r() * 80, h = 60 + r() * 160; box(g, x, 810 - h, w, h, '#6a2c51'); x += w + 3; }
      const tx = W * 0.82;
      g.strokeStyle = '#3b1f33'; g.lineWidth = 6; g.beginPath(); g.moveTo(tx - 40, 800); g.lineTo(tx - 30, 690); g.moveTo(tx + 40, 800); g.lineTo(tx + 30, 690); g.moveTo(tx - 35, 750); g.lineTo(tx + 35, 750); g.stroke();
      rr(g, tx - 48, 600, 96, 96, 12); g.fillStyle = '#4a2840'; g.fill();
      poly(g, [tx - 54, 604, tx, 560, tx + 54, 604], '#3b1f33');
      box(g, 0, 790, W, 6, '#3b1f33');
      for (let x = 8; x < W; x += 46) box(g, x, 790, 5, 46, '#3b1f33');
      box(g, 0, 834, W, 166, lin(g, 834, 1000, [[0, '#a46a58'], [1, '#7f4c40']]));
      g.strokeStyle = '#00000022'; g.lineWidth = 2;
      for (let y = 860; y < 1000; y += 34) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    },
    snow(g, W) {
      box(g, 0, 0, W, 840, lin(g, 0, 840, [[0, '#b4c9e2'], [1, '#eef4fa']]));
      poly(g, [-60, 760, W * 0.25, 470, W * 0.6, 760], '#dfe8f3'); poly(g, [W * 0.25, 470, W * 0.33, 560, W * 0.6, 760, W * 0.25, 760], '#c6d4e5');
      poly(g, [W * 0.35, 760, W * 0.72, 520, W + 80, 760], '#e6eef7'); poly(g, [W * 0.72, 520, W * 0.8, 600, W + 80, 760, W * 0.72, 760], '#cad8e8');
      poly(g, [W * 0.25, 470, W * 0.29, 510, W * 0.21, 505], '#ffffff');
      for (let i = 0; i < 5; i++) pine(g, W * (0.04 + i * 0.24), 830 - (i % 2) * 20, 0.8 + (i % 3) * 0.12);
      box(g, 0, 826, W, 174, lin(g, 826, 1000, [[0, '#ffffff'], [1, '#dde8f4']]));
      g.fillStyle = '#c9d8ea88'; g.beginPath(); g.ellipse(W * 0.3, 900, 140, 18, 0, 0, TAU); g.fill();
    }
  };

  function ensureBg() {
    const key = `${save.eq.bg}|${cv.width}|${cv.height}`;
    if (bgCache && bgKey === key) return;
    bgCache = document.createElement('canvas');
    bgCache.width = cv.width; bgCache.height = cv.height;
    const g = bgCache.getContext('2d');
    g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    (FIELDS[save.eq.bg] || FIELDS.park)(g, world.w);
    bgKey = key;
  }

  // ---------- ball ----------

  const PENT = [];
  for (let i = 0; i < 5; i++) PENT.push([Math.cos(-Math.PI / 2 + (i * TAU) / 5), Math.sin(-Math.PI / 2 + (i * TAU) / 5)]);
  function pent(g, x, y, s, rot, c) {
    g.fillStyle = c; g.beginPath();
    PENT.forEach(([px, py], i) => { const cx = Math.cos(rot), sn = Math.sin(rot), X = x + (px * cx - py * sn) * s, Y = y + (px * sn + py * cx) * s; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.closePath(); g.fill();
  }

  function drawBall(g, look, x, y, r, ang) {
    g.save();
    g.translate(x, y);
    g.beginPath(); g.arc(0, 0, r, 0, TAU);
    g.fillStyle = look.base; g.fill();
    g.save(); g.clip(); g.rotate(ang);
    const p = look.patch;
    switch (look.style) {
      case 'beach': {
        const cols = [p, look.alt, look.base, look.alt2, p, look.alt];
        cols.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, (i * TAU) / 6, ((i + 1) * TAU) / 6); g.closePath(); g.fill(); });
        dot(g, 0, 0, r * 0.2, '#fff');
        break;
      }
      case 'seam':
        g.strokeStyle = p; g.lineWidth = r * 0.13;
        g.beginPath(); g.arc(-r * 1.15, 0, r * 0.85, -1.1, 1.1); g.stroke();
        g.beginPath(); g.arc(r * 1.15, 0, r * 0.85, Math.PI - 1.1, Math.PI + 1.1); g.stroke();
        break;
      case 'volley':
        g.lineWidth = r * 0.34;
        g.strokeStyle = p; g.beginPath(); g.arc(-r * 0.2, -r * 1.25, r * 1.1, 0.5, 2.5); g.stroke();
        g.strokeStyle = look.alt; g.beginPath(); g.arc(r * 1.2, r * 0.6, r * 1.1, 2.4, 4.3); g.stroke();
        g.strokeStyle = p; g.beginPath(); g.arc(-r * 1.1, r * 0.7, r * 1.1, -0.9, 0.9); g.stroke();
        break;
      case 'basket':
        g.strokeStyle = p; g.lineWidth = r * 0.07;
        g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.moveTo(0, -r); g.lineTo(0, r); g.stroke();
        g.beginPath(); g.arc(-r * 1.25, 0, r * 0.95, -1, 1); g.stroke();
        g.beginPath(); g.arc(r * 1.25, 0, r * 0.95, Math.PI - 1, Math.PI + 1); g.stroke();
        break;
      case 'medicine':
        g.strokeStyle = p; g.lineWidth = r * 0.12;
        g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.moveTo(0, -r); g.lineTo(0, r); g.stroke();
        g.fillStyle = '#e8d6b8'; for (let i = -3; i <= 3; i++) if (i) { g.fillRect(i * r * 0.26 - 1.5, -4, 3, 8); g.fillRect(-4, i * r * 0.26 - 1.5, 8, 3); }
        break;
      case 'lava':
        for (const [px, py, s] of [[0, 0, 0.36], [0.78, -0.4, 0.3], [-0.72, -0.5, 0.3], [0.5, 0.75, 0.28], [-0.55, 0.7, 0.3]]) pent(g, px * r, py * r, s * r, px + py, p);
        g.strokeStyle = '#ffd23f'; g.lineWidth = 2; g.beginPath(); g.moveTo(-r * 0.3, -r * 0.1); g.lineTo(r * 0.25, r * 0.3); g.lineTo(r * 0.6, 0); g.stroke();
        break;
      default: { // panels and glow
        const glow = look.style === 'glow';
        const ring = [];
        for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * TAU) / 5; ring.push([Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92, a]); }
        g.strokeStyle = glow ? p : p + '99'; g.lineWidth = glow ? 3 : 2;
        for (let i = 0; i < 5; i++) {
          const a = -Math.PI / 2 + (i * TAU) / 5, sx = Math.cos(a) * r * 0.36, sy = Math.sin(a) * r * 0.36;
          g.beginPath(); g.moveTo(sx, sy); g.lineTo(ring[i][0] * 0.72, ring[i][1] * 0.72); g.stroke();
        }
        if (glow) {
          g.lineWidth = 3; g.strokeStyle = p;
          g.beginPath(); PENT.forEach(([px, py], i) => (i ? g.lineTo(px * r * 0.36, py * r * 0.36) : g.moveTo(px * r * 0.36, py * r * 0.36))); g.closePath(); g.stroke();
          ring.forEach(([x2, y2, a]) => { g.beginPath(); g.arc(x2, y2, r * 0.3, 0, TAU); g.stroke(); });
          g.globalAlpha = 0.25; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, r - 3, 0, TAU); g.stroke(); g.globalAlpha = 1;
        } else {
          pent(g, 0, 0, r * 0.38, 0, p);
          ring.forEach(([x2, y2, a]) => pent(g, x2, y2, r * 0.36, a + Math.PI / 2 + Math.PI / 5, p));
        }
      }
    }
    g.restore();
    const hl = g.createRadialGradient(-r * 0.38, -r * 0.42, r * 0.05, -r * 0.2, -r * 0.2, r * 1.1);
    hl.addColorStop(0, '#ffffff99'); hl.addColorStop(0.35, '#ffffff10'); hl.addColorStop(0.75, '#00000000'); hl.addColorStop(1, '#00000059');
    g.fillStyle = hl; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    g.strokeStyle = '#00000050'; g.lineWidth = 2; g.stroke();
    g.restore();
  }

  // ---------- leg and boot ----------

  const SHOE = typeof Path2D !== 'undefined' ? new Path2D('M-60 16 L-62 -4 Q-62 -24 -44 -27 L-16 -25 Q20 -27 44 -19 Q76 -9 76 6 Q76 18 60 18 Z') : null;

  function drawShoe(g, x, y, ang, sh) {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = '#25272e';
    for (const sx of [-46, -22, 14, 42]) { rr(g, sx - 6, 15, 12, 10, 3); g.fill(); }
    if (SHOE) {
      g.fillStyle = sh.color; g.fill(SHOE);
      g.fillStyle = lin(g, -27, 18, [[0, '#ffffff66'], [0.45, '#ffffff00'], [1, '#00000030']]); g.fill(SHOE);
    }
    g.fillStyle = sh.accent; rr(g, -62, 11, 138, 8, 4); g.fill();
    g.strokeStyle = sh.accent; g.lineWidth = 6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-40, 4); g.quadraticCurveTo(0, -4, 44, -10); g.stroke();
    g.lineWidth = 3.5;
    for (let i = 0; i < 4; i++) { const lx = -10 + i * 12; g.beginPath(); g.moveTo(lx, -25); g.lineTo(lx + 7, -18); g.stroke(); }
    g.lineCap = 'butt';
    if (SHOE) { g.strokeStyle = '#00000055'; g.lineWidth = 2.5; g.stroke(SHOE); }
    g.restore();
  }

  // A limb from the ankle (ax, ay) toward (bx, by), sock then skin then shorts.
  function drawLimb(g, ax, ay, bx, by, kit, skin) {
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, px = -uy, py = ux;
    const wAt = t => 46 + Math.min(t, 700) * 0.075;
    const seg = (t0, t1, add, col, off = 0) => {
      const w0 = wAt(t0) + add, w1 = wAt(t1) + add;
      g.fillStyle = col; g.beginPath();
      g.moveTo(ax + ux * t0 + px * (w0 / 2 + off), ay + uy * t0 + py * (w0 / 2 + off));
      g.lineTo(ax + ux * t1 + px * (w1 / 2 + off), ay + uy * t1 + py * (w1 / 2 + off));
      g.lineTo(ax + ux * t1 - px * (w1 / 2 - off), ay + uy * t1 - py * (w1 / 2 - off));
      g.lineTo(ax + ux * t0 - px * (w0 / 2 - off), ay + uy * t0 - py * (w0 / 2 - off));
      g.closePath(); g.fill();
    };
    seg(150, L, 0, skin);
    seg(150, L, -wAt(400) * 0.55, '#00000022', -wAt(400) * 0.3);
    const knee = 430;
    if (L > knee + 60) { g.fillStyle = skin; g.beginPath(); g.ellipse(ax + ux * knee, ay + uy * knee, wAt(knee) * 0.56, wAt(knee) * 0.7, Math.atan2(uy, ux), 0, TAU); g.fill(); }
    if (L > 640) { seg(640, L, 34, kit.shorts); seg(640, 662, 36, '#00000026'); }
    seg(0, 200, 4, kit.sock);
    seg(48, 66, 5, kit.stripe);
    seg(84, 96, 5, kit.stripe);
    seg(186, 206, 9, kit.sock);
    seg(0, 206, -26, '#00000020', -14);
  }

  function drawLeg(g) {
    const f = G.foot, c = Math.cos(f.ang), s = Math.sin(f.ang);
    const kit = item('kit', save.eq.kit), skin = KU.SKINS[save.skin] || KU.SKINS[1];
    const ax = f.x - c * 34 - s * 8, ay = f.y - s * 34 + c * 8;
    const bx = ax - 170 + (world.w / 2 - f.x) * 0.2, by = 1360;
    drawLimb(g, ax, ay, bx, by, kit, skin);
    drawShoe(g, f.x, f.y, f.ang, item('shoe', save.eq.shoe));
  }

  // ---------- frame ----------

  function blockColor(hp) { return ['#ffd23f', '#ff9f1c', '#ff5d73'][KU.clamp(hp, 1, 3) - 1]; }

  function draw() {
    if (!cv.width) return;
    ensureBg();
    const g = ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(bgCache, 0, 0);
    g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    const W = world.w, b = G.ball, r = G.run;

    if (save.eq.bg === 'snow') {
      if (G.flakes.length < 60) for (let i = 0; i < 60; i++) G.flakes.push({ x: Math.random() * W, y: Math.random() * 1000, s: 1.5 + Math.random() * 3, v: 30 + Math.random() * 60 });
      for (const fl of G.flakes) {
        if (G.screen !== 'pause') { fl.y += fl.v / 60; fl.x += Math.sin((G.time + fl.s) * 1.3) * 0.3; }
        if (fl.y > 1000) { fl.y = -5; fl.x = Math.random() * W; }
        dot(g, fl.x, fl.y, fl.s, '#ffffffcc');
      }
    }

    if (r) {
      r.targets.forEach((t, i) => {
        const x = t.x * W, y = t.y * 1000 + (t.got ? 0 : Math.sin(G.time * 2 + i) * 4), R = KU.TARGET_R;
        if (t.got) {
          if (t.pop < 1) { g.globalAlpha = 1 - t.pop; g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.arc(x, y, R * (1 + t.pop), 0, TAU); g.stroke(); g.globalAlpha = 1; }
          return;
        }
        dot(g, x + 4, y + 6, R, '#00000030');
        dot(g, x, y, R, '#ffffff'); dot(g, x, y, R * 0.78, '#ff4545'); dot(g, x, y, R * 0.55, '#ffffff'); dot(g, x, y, R * 0.3, '#ff4545');
        g.strokeStyle = '#00000040'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, R, 0, TAU); g.stroke();
      });
      for (const bl of r.blocks) {
        if (bl.dead) continue;
        const x = bl.x * W - KU.BLOCK_W / 2, y = bl.y * 1000 - KU.BLOCK_H / 2;
        rr(g, x + 3, y + 5, KU.BLOCK_W, KU.BLOCK_H, 10); g.fillStyle = '#00000035'; g.fill();
        rr(g, x, y, KU.BLOCK_W, KU.BLOCK_H, 10); g.fillStyle = blockColor(bl.hp); g.fill();
        rr(g, x + 6, y + 4, KU.BLOCK_W - 12, 8, 4); g.fillStyle = '#ffffff55'; g.fill();
        if (bl.hp < bl.max) {
          g.strokeStyle = '#00000066'; g.lineWidth = 2.5; g.beginPath();
          g.moveTo(x + 30, y); g.lineTo(x + 40, y + 14); g.lineTo(x + 34, y + 22); g.lineTo(x + 46, y + KU.BLOCK_H);
          if (bl.max - bl.hp > 1) { g.moveTo(x + 62, y); g.lineTo(x + 56, y + 16); g.lineTo(x + 66, y + KU.BLOCK_H); }
          g.stroke();
        }
        if (bl.hp > 1) { for (let i = 0; i < bl.hp; i++) dot(g, x + KU.BLOCK_W / 2 - (bl.hp - 1) * 7 + i * 14, y + KU.BLOCK_H / 2 + 3, 4, '#00000055'); }
        if (bl.flash > 0) { rr(g, x, y, KU.BLOCK_W, KU.BLOCK_H, 10); g.fillStyle = `rgba(255,255,255,${bl.flash * 0.8})`; g.fill(); }
      }
    }

    // shadows on the ground
    const gy = world.ground;
    const shadow = (x, h, w) => { const k = Math.max(0.2, 1 - h / 900); g.fillStyle = `rgba(0,0,0,${0.22 * k})`; g.beginPath(); g.ellipse(x, gy + 8, w * k, w * 0.22 * k, 0, 0, TAU); g.fill(); };
    shadow(b.x, Math.max(0, gy - b.y - b.r), b.r * 1.15);
    shadow(G.foot.x + 8, Math.max(0, gy - G.foot.y - 20), 72);

    drawLeg(g);
    drawBall(g, KU.findById(KU.BALLS, b.type).look, b.x, b.y, b.r, b.ang);

    for (const p of G.parts) {
      g.globalAlpha = Math.max(0, 1 - p.t / p.life);
      g.fillStyle = p.color;
      if (p.shape === 'rect') { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); g.restore(); }
      else { g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill(); }
    }
    g.globalAlpha = 1;

    if (b.y + b.r < 0) {
      const x = KU.clamp(b.x, 40, W - 40), y = 150;
      g.fillStyle = '#04170f99'; g.beginPath(); g.arc(x, y + 18, 30, 0, TAU); g.fill();
      poly(g, [x, y - 30, x - 18, y - 6, x + 18, y - 6], '#ffffff');
      drawBall(g, KU.findById(KU.BALLS, b.type).look, x, y + 18, 18, b.ang);
    }

    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const p of G.popups) {
      const a = Math.min(1, (1.15 - p.t) * 3), s = p.t < 0.12 ? 0.6 + (p.t / 0.12) * 0.4 : 1;
      g.globalAlpha = a;
      g.font = `${Math.round(p.size * s)}px ${FONT}`;
      g.lineWidth = 7; g.strokeStyle = '#00000080'; g.lineJoin = 'round';
      const y = p.y - p.t * 80;
      g.strokeText(p.text, p.x, y); g.fillStyle = p.color; g.fillText(p.text, p.x, y);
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
  const starsHtml = (n, cls = '') => `<div class="stars ${cls}">${[1, 2, 3].map(i => STAR.replace('F', i <= n ? '#ffd23f' : '#ffffff30')).join('')}</div>`;
  const KIND_ICON = {
    juggle: '<svg class="k" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#fff"/><path d="M12 7.5l3 2.2-1.1 3.5h-3.8L9 9.7z" fill="#0d3b2a"/></svg>',
    targets: '<svg class="k" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#fff"/><circle cx="12" cy="12" r="7" fill="#ff4545"/><circle cx="12" cy="12" r="4" fill="#fff"/><circle cx="12" cy="12" r="1.8" fill="#ff4545"/></svg>',
    blocks: '<svg class="k" viewBox="0 0 24 24"><rect x="2" y="5" width="9" height="6" rx="1.5" fill="#ffd23f"/><rect x="13" y="5" width="9" height="6" rx="1.5" fill="#ff9f1c"/><rect x="7" y="13" width="10" height="6" rx="1.5" fill="#ff5d73"/></svg>',
    tricks: '<svg class="k" viewBox="0 0 24 24" fill="none" stroke="#ffd23f" stroke-width="2.6" stroke-linecap="round"><path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M17.5 3v4.2h-4.2"/></svg>'
  };
  const LOCK = '<svg class="k" viewBox="0 0 24 24" fill="#c4e3d2"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="#c4e3d2" stroke-width="2.4"/></svg>';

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
    g.fillStyle = lin(g, 0, H, [[0, '#1f7351'], [1, '#0f4430']]); g.fillRect(0, 0, W, H);
    if (cat === 'ball') { const t = item('ball', id); drawBall(g, t.look, W / 2, H / 2, 40 + t.r * 0.75, 0.35); return; }
    g.save();
    if (cat === 'shoe') { g.translate(W / 2 - 6, H / 2 + 8); g.scale(1.55, 1.55); drawShoe(g, 0, 0, -0.06, item('shoe', id)); }
    else {
      g.translate(W * 0.56, H * 0.24); g.scale(0.42, 0.42);
      drawLimb(g, -30, 10, -230, 1100, item('kit', id), KU.SKINS[save.skin] || KU.SKINS[1]);
      drawShoe(g, 4, 0, -0.04, item('shoe', save.eq.shoe));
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
    home: goHome
  };

  function boot(d) {
    save = stored() || (d && d.save ? KU.loadSave(JSON.stringify(d.save)) : KU.defaultSave());
    KU.ensureMissions(save, today());
    persist();
    resize();
    goHome();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { bgCache = null; });
    requestAnimationFrame(t => { last = t; frame(t); });
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ save }));
  if (hot && hot.ready) hot.ready(boot); else boot((hot && hot.data) || {});
}
