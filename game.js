// ================================================================
//  LUDO — PewPlay
//  @bg #23324a
//  @accent #ffcc33
//  @files art.js
//  Il classico gioco di dadi e pedine: esci col 6, mangia le pedine
//  avversarie, porta tutte le tue a casa. 2 o 4 giocatori, 2 o 4 pedine.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, easeInOut } = PP;
  const A = PP.art;

  const GAME_ID = 'ludo';
  const MODES = [{ label: '4 players', desc: 'You and three computer players' }, { label: '2 players', desc: 'You against one opponent' }];
  const TOKENS = [{ label: 'Quick', desc: 'Two pawns each' }, { label: 'Classic', desc: 'Four pawns each' }];
  // percorso di 52 caselle sulla griglia 15×15 (senso orario)
  const TRACK = [];
  const seg = (pts) => pts.forEach(p => TRACK.push(p));
  seg([[1, 6], [2, 6], [3, 6], [4, 6], [5, 6]]);
  for (let r = 5; r >= 0; r--) TRACK.push([6, r]);
  TRACK.push([7, 0]);
  for (let r = 0; r <= 5; r++) TRACK.push([8, r]);
  for (let c = 9; c <= 14; c++) TRACK.push([c, 6]);
  TRACK.push([14, 7]);
  for (let c = 14; c >= 9; c--) TRACK.push([c, 8]);
  for (let r = 9; r <= 14; r++) TRACK.push([8, r]);
  TRACK.push([7, 14]);
  for (let r = 14; r >= 9; r--) TRACK.push([6, r]);
  for (let c = 5; c >= 0; c--) TRACK.push([c, 8]);
  TRACK.push([0, 7], [0, 6]);
  // posti: 0 = basso-sinistra (tu), 1 = alto-sinistra, 2 = alto-destra, 3 = basso-destra
  const SEATS = [
    { start: 39, color: '#e2453c', name: 'You', yard: [0, 9], home: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]] },
    { start: 0, color: '#2fa35a', name: 'Green', yard: [0, 0], home: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]] },
    { start: 13, color: '#e9b824', name: 'Yellow', yard: [9, 0], home: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]] },
    { start: 26, color: '#2f72d6', name: 'Blue', yard: [9, 9], home: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]] },
  ];
  const SAFE = new Set([0, 13, 26, 39, 8, 21, 34, 47]);

  let mode = 0, tokMode = 0;
  let seats, pawns, turn, dice, rolling, rolled, movable, anim, wait, over, sixes, finished, msg;
  let geo = {}, btns = {};

  function start() {
    seats = mode === 0 ? [0, 1, 2, 3] : [0, 2];
    const n = tokMode === 0 ? 2 : 4;
    pawns = seats.map(() => new Array(n).fill(-1));   // -1 nel cortile, 0..50 percorso, 51..55 corsia, 56 a casa
    turn = 0; dice = 1; rolling = 0; rolled = false; movable = []; anim = null; wait = 0.4; over = false; sixes = 0; finished = []; msg = 'Tap the die to roll';
    store.set('played', store.get('played', 0) + 1);
  }
  const seatOf = k => SEATS[seats[k]];
  const trackIdx = (k, p) => (seatOf(k).start + p) % 52;
  function cellOf(k, p, j) {
    const s = seatOf(k);
    if (p < 0) { const [x, y] = s.yard; return [x + 1.5 + (j % 2) * 2, y + 1.5 + Math.floor(j / 2) * 2]; }
    if (p >= 56) return [7 + (s.home[0][0] - 7) * 0.12 + (j % 2 - 0.5) * 0.5, 7 + (s.home[0][1] - 7) * 0.12 + (Math.floor(j / 2) - 0.5) * 0.5];
    if (p > 50) return s.home[p - 51];
    return TRACK[trackIdx(k, p)];
  }
  function canMove(k, j, d) {
    const p = pawns[k][j];
    if (p >= 56) return false;
    if (p < 0) return d === 6;
    return p + d <= 56;
  }

  function roll() {
    if (rolled || rolling || anim || over) return;
    rolling = 0.6;
    sfx.noise(0.25, 0.06, 1800);
  }
  function afterRoll() {
    rolled = true;
    sixes = dice === 6 ? sixes + 1 : 0;
    movable = pawns[turn].map((_, j) => j).filter(j => canMove(turn, j, dice));
    if (sixes === 3) { msg = `${seatOf(turn).name === 'You' ? 'Three sixes: turn lost' : `${seatOf(turn).name} rolled three sixes`}`; movable = []; }
    if (!movable.length) { if (sixes < 3) msg = turn === 0 ? 'No moves this time' : msg; wait = 0.8; return; }
    if (turn === 0) { msg = movable.length === 1 ? '' : 'Tap a pawn to move'; if (movable.length === 1 || new Set(movable.map(j => pawns[0][j])).size === 1) { wait = 0.35; } else wait = 99; }
    else wait = 0.55;
  }
  function move(k, j) {
    const from = pawns[k][j];
    const to = from < 0 ? 0 : from + dice;
    const steps = [];
    if (from < 0) steps.push(cellOf(k, -1, j), cellOf(k, 0, j));
    else for (let p = from; p <= to; p++) steps.push(cellOf(k, p, j));
    pawns[k][j] = to;
    anim = { k, j, steps, t: 0 };
    movable = []; msg = '';
    sfx.tone(440, 0.04, 'triangle', 0.08);
  }
  function landed() {
    const { k, j } = anim; anim = null;
    const p = pawns[k][j];
    let bonus = dice === 6 && sixes < 3;
    if (p >= 56) { sfx.tone(880, 0.12, 'triangle', 0.1); bonus = true; msg = k === 0 ? 'Pawn home!' : `${seatOf(k).name} brought a pawn home`; if (pawns[k].every(x => x >= 56)) { finished.push(k); if (k === 0 || finished.length >= seats.length - 1) return finish(); } }
    else if (p <= 50) {
      const t = trackIdx(k, p);
      if (!SAFE.has(t)) for (let o = 0; o < seats.length; o++) {
        if (o === k) continue;
        pawns[o].forEach((q, m) => {
          if (q >= 0 && q <= 50 && trackIdx(o, q) === t) {
            pawns[o][m] = -1; bonus = true;
            const [x, y] = TRACK[t], c = toXY(x, y);
            PP.burst(c.x, c.y, [seatOf(o).color, '#fff'], 24, 240, 4, 0.7, 300);
            PP.shake = 6; sfx.tone(200, 0.2, 'sawtooth', 0.08, 90);
            msg = k === 0 ? `You sent ${seatOf(o).name} home!` : o === 0 ? `${seatOf(k).name} captured your pawn` : `${seatOf(k).name} captured ${seatOf(o).name}`;
          }
        });
      }
    }
    endTurn(bonus);
  }
  function endTurn(again) {
    rolled = false;
    if (!again) { sixes = 0; do { turn = (turn + 1) % seats.length; } while (finished.includes(turn)); }
    wait = turn === 0 ? 0 : 0.6;
    if (turn === 0 && !msg) msg = again ? 'Roll again!' : 'Your turn: roll the die';
  }
  function finish() {
    over = true;
    const win = finished[0] === 0;
    const st = store.get('stats', { w: 0, games: 0 });
    st.games++; if (win) st.w++; store.set('stats', st);
    if (win) { sfx.win(); PP.burst(PP.W / 2, PP.H / 2, ['#e2453c', '#ffcc33', '#fff'], 80, 480, 5, 1.6, 300); } else sfx.lose();
    PP.game.overDelay = 1300;
    PP.result({ title: win ? 'You win!' : `${seatOf(finished[0]).name} wins`, score: pawns[0].filter(p => p >= 56).length, label: 'of your pawns home', record: false, stats: [{ label: 'Wins', value: st.w }, { label: 'Games', value: st.games }] });
  }

  // ── COMPUTER ────────────────────────────────────
  function aiPick(k) {
    let best = movable[0], bs = -Infinity;
    for (const j of movable) {
      const p = pawns[k][j], to = p < 0 ? 0 : p + dice;
      let s = to - (p < 0 ? -5 : p);
      if (p < 0) s += 30;
      if (to === 56) s += 40;
      if (to > 50 && p <= 50) s += 20;
      if (to <= 50) {
        const t = trackIdx(k, to);
        for (let o = 0; o < seats.length; o++) if (o !== k) pawns[o].forEach(q => { if (q >= 0 && q <= 50 && trackIdx(o, q) === t && !SAFE.has(t)) s += 60 + q; });
        if (SAFE.has(t)) s += 12;
        // pericolo: avversari fino a 6 caselle dietro
        for (let o = 0; o < seats.length; o++) if (o !== k) pawns[o].forEach(q => { if (q >= 0 && q <= 50) { const d = (t - trackIdx(o, q) + 52) % 52; if (d > 0 && d <= 6 && !SAFE.has(t)) s -= 14; } });
      }
      if (s > bs) { bs = s; best = j; }
    }
    return best;
  }

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 56, side = W / H > 1.25;
    const size = side ? Math.min(W - 240, H - top - 12) : Math.min(W - 16, H - top - 130);
    const x0 = (W - size) / 2, y0 = side ? top + (H - top - 12 - size) / 2 : top + 6;
    const ds = Math.min(84, side ? (W - x0 - size) * 0.5 : 84);
    geo = { W, H, size, x0, y0, c: size / 15, side, die: side ? { x: x0 + size + (W - x0 - size) / 2, y: H / 2 + 20 } : { x: W / 2, y: y0 + size + 60 }, ds };
  }
  const toXY = (gx, gy) => ({ x: geo.x0 + (gx + 0.5) * geo.c, y: geo.y0 + (gy + 0.5) * geo.c });

  function pawn(ctx, x, y, r, col, lift = 0, glow = false) {
    if (glow) A.glow(ctx, x, y - r * 0.4, r * 2.1, '#ffffff', 0.45);
    A.shadow(ctx, x, y + r * 0.45, r * 0.9, r * 0.38, 0.45);
    y -= lift;
    const g = ctx.createLinearGradient(x - r, 0, x + r, 0);
    g.addColorStop(0, A.shade(col, -0.35)); g.addColorStop(0.4, A.shade(col, 0.2)); g.addColorStop(1, A.shade(col, -0.45));
    // base
    ctx.fillStyle = A.shade(col, -0.4); ctx.beginPath(); ctx.ellipse(x, y + r * 0.42, r * 0.78, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y + r * 0.34, r * 0.78, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    // corpo
    ctx.beginPath(); ctx.moveTo(x - r * 0.6, y + r * 0.32); ctx.quadraticCurveTo(x - r * 0.2, y - r * 0.1, x - r * 0.22, y - r * 0.55); ctx.lineTo(x + r * 0.22, y - r * 0.55); ctx.quadraticCurveTo(x + r * 0.2, y - r * 0.1, x + r * 0.6, y + r * 0.32); ctx.closePath(); ctx.fill();
    A.ball(ctx, x, y - r * 0.75, r * 0.38, col, { light: 0.5 });
  }
  function die(ctx, x, y, s, v, spin) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(spin);
    A.shadow(ctx, 3, s * 0.42, s * 0.55, s * 0.18, 0.45);
    const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d9d4c7');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-s / 2, -s / 2, s, s, s * 0.2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1.5; ctx.stroke();
    const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[v];
    for (const [px, py] of P) { const dg = ctx.createRadialGradient(px * s * 0.26 - 1, py * s * 0.26 - 1, 0, px * s * 0.26, py * s * 0.26, s * 0.09); dg.addColorStop(0, '#000'); dg.addColorStop(1, v === 1 ? '#a8231c' : '#3a3a3a'); ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(px * s * 0.26, py * s * 0.26, s * 0.085, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  function draw(ctx, W, H) {
    layout();
    A.fillTex(ctx, 'wood', { color: '#5b3a22', rings: 10, seed: 41, warp: 0.8 }, 0, 0, W, H);
    A.vignette(ctx, W, H, 0.6);
    const { x0, y0, size, c } = geo;
    A.drop(ctx, 28, 12, 0.55, () => { ctx.fillStyle = '#f4ecd8'; ctx.beginPath(); ctx.roundRect(x0 - 6, y0 - 6, size + 12, size + 12, 12); ctx.fill(); });
    ctx.fillStyle = A.pat(ctx, 'paper', { color: '#f6eedb', scale: 0.6 }); ctx.beginPath(); ctx.roundRect(x0 - 6, y0 - 6, size + 12, size + 12, 12); ctx.fill();
    const cell = (gx, gy, fill) => { ctx.fillStyle = fill; ctx.fillRect(x0 + gx * c, y0 + gy * c, c, c); };
    // cortili
    for (const k of [0, 1, 2, 3]) {
      const s = SEATS[k], [yx, yy] = s.yard;
      const active = seats && seats.some(x => x === k);
      ctx.fillStyle = active ? s.color : A.mix(s.color, '#f6eedb', 0.6);
      ctx.beginPath(); ctx.roundRect(x0 + yx * c + 2, y0 + yy * c + 2, 6 * c - 4, 6 * c - 4, c * 0.4); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(x0 + yx * c + 2, y0 + yy * c + 2, 6 * c - 4, c * 1.2);
      ctx.fillStyle = '#fbf6ea'; ctx.beginPath(); ctx.roundRect(x0 + (yx + 0.9) * c, y0 + (yy + 0.9) * c, 4.2 * c, 4.2 * c, c * 0.5); ctx.fill();
      for (let j = 0; j < 4; j++) { const p = toXY(yx + 1.5 + (j % 2) * 2, yy + 1.5 + Math.floor(j / 2) * 2); ctx.fillStyle = A.alpha(s.color, 0.25); ctx.beginPath(); ctx.arc(p.x, p.y, c * 0.55, 0, Math.PI * 2); ctx.fill(); }
      // corsia di casa e casella di partenza
      for (const [hx, hy] of s.home) cell(hx, hy, s.color);
      const [sx, sy] = TRACK[s.start]; cell(sx, sy, s.color);
    }
    // percorso
    ctx.strokeStyle = 'rgba(60,40,20,.35)'; ctx.lineWidth = 1;
    for (let i = 0; i < 52; i++) { const [gx, gy] = TRACK[i]; ctx.strokeRect(x0 + gx * c + 0.5, y0 + gy * c + 0.5, c - 1, c - 1); }
    for (const s of SEATS) for (const [hx, hy] of s.home) ctx.strokeRect(x0 + hx * c + 0.5, y0 + hy * c + 0.5, c - 1, c - 1);
    // stelle sicure
    for (const i of [8, 21, 34, 47]) { const [gx, gy] = TRACK[i], p = toXY(gx, gy); starShape(ctx, p.x, p.y, c * 0.32, 'rgba(90,70,40,.55)'); }
    // centro: quattro triangoli
    const cx = x0 + 7.5 * c, cy = y0 + 7.5 * c;
    const tri = (ax, ay, bx, by, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x0 + ax * c, y0 + ay * c); ctx.lineTo(x0 + bx * c, y0 + by * c); ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill(); };
    tri(6, 6, 6, 9, SEATS[1].color); tri(6, 6, 9, 6, SEATS[2].color); tri(9, 6, 9, 9, SEATS[3].color); tri(6, 9, 9, 9, SEATS[0].color);
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(cx, cy, c * 0.6, 0, Math.PI * 2); ctx.fill();
    if (!pawns) return;
    // pedine (ordinate dal basso per la sovrapposizione)
    const list = [];
    pawns.forEach((arr, k) => arr.forEach((p, j) => {
      if (anim && anim.k === k && anim.j === j) return;
      const [gx, gy] = cellOf(k, p, j);
      list.push({ k, j, p, gx, gy });
    }));
    // più pedine sulla stessa casella: piccolo scostamento
    const count = {};
    for (const it of list) { const key = it.p >= 0 && it.p < 56 ? `${it.gx},${it.gy}` : null; if (key) { count[key] = (count[key] || 0) + 1; it.off = count[key] - 1; } }
    list.sort((a, b) => a.gy - b.gy);
    const r = c * 0.42;
    for (const it of list) {
      const q = toXY(it.gx, it.gy);
      const can = it.k === turn && turn === 0 && movable.includes(it.j) && !anim;
      const lift = can ? 4 + Math.abs(Math.sin(PP.time * 5)) * 4 : 0;
      pawn(ctx, q.x + (it.off || 0) * r * 0.45, q.y + (it.off || 0) * r * 0.2, r, seatOf(it.k).color, lift, can);
    }
    if (anim) {
      const seg = anim.steps.length - 1, t = clamp(anim.t, 0, seg), k = Math.min(seg - 1, Math.floor(t)), f = easeInOut(t - k);
      const a = toXY(...anim.steps[k]), b = toXY(...anim.steps[k + 1]);
      pawn(ctx, lerp(a.x, b.x, f), lerp(a.y, b.y, f), r, seatOf(anim.k).color, Math.sin(f * Math.PI) * c * 0.5);
    }
    PP.drawFx();
    // dado
    const d = geo.die, ds = geo.ds;
    if (!rolled && !rolling && turn === 0 && !anim && !over) A.glow(ctx, d.x, d.y, ds * 1.3, '#ffcc33', 0.35 + 0.15 * Math.sin(PP.time * 5));
    die(ctx, d.x, d.y - (rolling ? Math.abs(Math.sin(rolling * 20)) * 12 : 0), ds * 0.72, dice, rolling ? rolling * 9 : 0);
    // chi tocca
    ctx.fillStyle = seatOf(turn).color; ctx.beginPath(); ctx.arc(26, 30, 10, 0, Math.PI * 2); ctx.fill();
    PP.text(over ? 'Game over' : turn === 0 ? 'Your turn' : `${seatOf(turn).name} is playing`, 44, 24, 16, '#fff', 'left', 800);
    PP.text(msg || `${pawns[0].filter(p => p >= 56).length} of ${pawns[0].length} pawns home`, 44, 43, 11.5, 'rgba(255,255,255,.75)', 'left', 650);
    if (geo.side) PP.text(turn === 0 && !rolled ? 'Tap to roll' : `Rolled ${dice}`, d.x, d.y + ds * 0.75, 13, 'rgba(255,255,255,.8)', 'center', 750);
    A.grain(ctx, W, H, 0.04);
  }
  function starShape(ctx, x, y, r, col) {
    ctx.fillStyle = col; ctx.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
  }

  // ── INPUT ───────────────────────────────────────
  function pointerDown(p) {
    if (!pawns || over || turn !== 0 || anim) return;
    if (!rolled) { roll(); return; }
    let best = -1, bd = geo.c * 0.9;
    for (const j of movable) { const q = toXY(...cellOf(0, pawns[0][j], j)), dd = Math.hypot(q.x - p.x, q.y - p.y + geo.c * 0.2); if (dd < bd) { bd = dd; best = j; } }
    if (best >= 0) move(0, best);
  }
  function keyDown(code) {
    if (!pawns || turn !== 0 || over) return;
    if ((code === 'Space' || code === 'Enter') && !rolled) roll();
    else if (/^Digit[1-4]$/.test(code) && rolled) { const j = +code.slice(5) - 1; if (movable.includes(j)) move(0, j); }
  }
  function update(dt) {
    if (!pawns || over) return;
    if (rolling) { rolling -= dt; dice = 1 + Math.floor(Math.random() * 6); if (rolling <= 0) { rolling = 0; dice = 1 + Math.floor(Math.random() * 6); sfx.tone(300, 0.05, 'square', 0.05); afterRoll(); } return; }
    if (anim) { anim.t += dt * 9; if (anim.t >= anim.steps.length - 1) landed(); return; }
    wait -= dt;
    if (wait > 0) return;
    if (!rolled) { if (turn !== 0) roll(); return; }
    if (!movable.length) return endTurn(false);
    if (turn !== 0) move(turn, aiPick(turn));
    else if (movable.length === 1 || new Set(movable.map(j => pawns[0][j])).size === 1) move(0, movable[0]);
  }

  function demo(n) {
    start();
    if (n === 0) return;
    const set = { 1: [[5, 12], [-1, 2], [20, -1], [33, 7]], 2: [[30, 52], [40, 3], [10, 18], [44, 25]], 3: [[0, -1], [6, -1], [14, 2], [-1, -1]] }[n];
    pawns = pawns.map((arr, k) => arr.map((_, j) => (set[k] ? set[k][j % 2] : -1)));
    dice = [1, 5, 6, 6][n]; rolled = n !== 1; turn = 0; wait = 99;
    if (rolled) { movable = pawns[0].map((_, j) => j).filter(j => canMove(0, j, dice)); msg = 'Tap a pawn to move'; }
  }

  function icon(c, S) {
    A.fillTex(c, 'wood', { color: '#5b3a22', rings: 10, seed: 41 }, 0, 0, S, S);
    const q = S / 2, m = S * 0.06;
    const cols = [SEATS[1].color, SEATS[2].color, SEATS[0].color, SEATS[3].color];
    cols.forEach((col, k) => { c.fillStyle = col; c.beginPath(); c.roundRect(m + (k % 2) * (q - m / 2), m + Math.floor(k / 2) * (q - m / 2), q - m * 1.5, q - m * 1.5, S * 0.05); c.fill(); });
    pawn(c, S * 0.3, S * 0.4, S * 0.13, '#f6eedb');
    die(c, S * 0.66, S * 0.64, S * 0.3, 6, 0.25);
    pawn(c, S * 0.34, S * 0.74, S * 0.15, SEATS[0].color);
  }

  PP.run({
    id: GAME_ID,
    title: 'Ludo',
    intro: 'Roll a six to bring a pawn out, race around the board and land on rivals to send them home.\nGet all your pawns to the center to win.',
    stats: () => { const st = store.get('stats', { w: 0, games: 0 }); return [{ label: 'Wins', value: st.w, hi: true }, { label: 'Games', value: st.games }]; },
    choices: () => [
      { label: 'Players', style: 'cards', value: mode, options: MODES, onChange: i => { mode = i; store.set('mode', i); } },
      { label: 'Pawns', style: 'cards', value: tokMode, options: TOKENS, onChange: i => { tokMode = i; store.set('tok', i); } },
    ],
    pauseText: () => `${pawns[0].filter(p => p >= 56).length} of your pawns are home`,
    init() { mode = store.get('mode', 0); tokMode = store.get('tok', 0); },
    start, update, draw, pointerDown, keyDown, demo, icon,
  });
})();
