/* Ludo by PewPlay — original PewPlay game, revised.
   Board, track, yards, rules and the computer player are kept from
   the original: roll a six to bring a pawn out of the yard, move
   one pawn by the die, rolling a six / capturing / bringing a pawn
   home gives another roll (three sixes in a row lose the turn),
   landing exactly on a rival sends it back to its yard unless the
   square is safe (the four starting squares and the four stars),
   and pawns finish in the center with an exact roll. Four players
   or a two-player duel, Quick (two pawns each) or Classic (four).
   The original computer logic is the Normal level; Easy makes
   mistakes and Sharp also rescues pawns in danger and avoids
   landing where rivals can capture.
   Shell rebuilt on the common PewPlay UI: vs Computer, 2 players
   on one device (red against yellow, computer pawns fill a
   four-player board) and Online (common lobby, red against
   yellow). Ludo is turn-based, so there is no pewplay-net.js /
   latency rule 4a and no lag-test: the host arbitrates the die
   and every move, the guest sends only intentions (roll / move
   this pawn) and the host broadcasts the public board.
   Zero-bar HUD on a warm wooden table: mode top-left, big
   pawns-home scoreboard top-centre, red fullscreen + pause/sound
   top-right (also in the menu), mini ping bottom-left (online
   only, ping/pong messages), die and pawn buttons on a scorecard
   beside the board. Touch is direct: tap the die, tap a pawn. */
(function () {
  'use strict';
  var GAME_ID = 'ludo';
  /* track of 52 squares on the 15x15 grid (clockwise), original */
  var TRACK = [];
  function seg(pts) { pts.forEach(function (p) { TRACK.push(p); }); }
  seg([[1, 6], [2, 6], [3, 6], [4, 6], [5, 6]]);
  for (var r = 5; r >= 0; r--) TRACK.push([6, r]);
  TRACK.push([7, 0]);
  for (r = 0; r <= 5; r++) TRACK.push([8, r]);
  for (var c = 9; c <= 14; c++) TRACK.push([c, 6]);
  TRACK.push([14, 7]);
  for (c = 14; c >= 9; c--) TRACK.push([c, 8]);
  for (r = 9; r <= 14; r++) TRACK.push([8, r]);
  TRACK.push([7, 14]);
  for (r = 14; r >= 9; r--) TRACK.push([6, r]);
  for (c = 5; c >= 0; c--) TRACK.push([c, 8]);
  TRACK.push([0, 7], [0, 6]);
  /* seats: 0 bottom-left red, 1 top-left green, 2 top-right yellow,
     3 bottom-right blue (original) */
  var SEATS = [
    { start: 39, color: '#e2453c', dark: '#a8231c', name: 'Red', yard: [0, 9], home: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]] },
    { start: 0, color: '#2fa35a', dark: '#1c6b3a', name: 'Green', yard: [0, 0], home: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]] },
    { start: 13, color: '#e9b824', dark: '#9a7410', name: 'Yellow', yard: [9, 0], home: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]] },
    { start: 26, color: '#2f72d6', dark: '#1c4c94', name: 'Blue', yard: [9, 9], home: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]] }
  ];
  var SAFE = { 0: 1, 13: 1, 26: 1, 39: 1, 8: 1, 21: 1, 34: 1, 47: 1 };
  var MARKS = ['●', '■', '▲', '◆'];       // shape per seat, besides colour
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  /* old save keys/formats kept: ludo:mode, :tok, :played,
     :stats {w,games}, :muted (JSON). :level is new. */
  function store(k, v) {
    try {
      if (v === undefined) {
        var raw = localStorage.getItem(GAME_ID + ':' + k);
        return raw === null ? null : JSON.parse(raw);
      }
      localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- sound (WebAudio, from code) ---------- */
  var muted = store('muted') === true;
  var AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, dur, type, vol, slide) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t + dur);
    g.gain.setValueAtTime(vol || 0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
  }
  function noise(dur, vol, freq) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 1800;
    var g = ac.createGain(); g.gain.value = vol || 0.05;
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
  }
  function sClick() { tone(660, 0.07, 'triangle', 0.04); }
  function sDice() { noise(0.25, 0.06, 1800); }
  function sStep() { tone(440, 0.04, 'triangle', 0.06); }
  function sCapture() { tone(200, 0.2, 'sawtooth', 0.08, 90); }
  function sHome() { tone(880, 0.12, 'triangle', 0.09); }
  function sBad() { tone(170, 0.08, 'square', 0.04); }
  function sWin() { [392, 523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { tone(f, 0.2, 'triangle', 0.07); }, i * 110); }); }
  function sLose() { tone(330, 0.28, 'triangle', 0.06, 196); }

  /* ---------- DOM ---------- */
  function $(id) { return document.getElementById(id); }
  var startEl = $('start'), stageEl = $('stage');
  var hudModeEl = $('hud-mode'), scoreEl = $('scoreboard');
  var pingEl = $('ping'), pingMs = $('ping-ms'), btnFs = $('btn-fullscreen');
  var overlayEl = $('overlay'), resultEl = $('result'), hintEl = $('hint');
  var hudTurn = $('hud-turn'), hudHome = $('hud-home'), recordEl = $('record');
  var hudModeName = $('hud-mode-name'), hudModeSub = $('hud-mode-sub');
  var homeSummary = '';
  var boardEl = $('board'), dieEl = $('die'), rollBtn = $('btn-roll');
  var pawnBtnsEl = $('pawn-btns');

  /* ---------- state ---------- */
  var mode = 'cpu';                 // cpu | duo | online
  var playersIdx = clamp(store('mode') === null ? 0 : store('mode'), 0, 1);
  var tokIdx = clamp(store('tok') === null ? 0 : store('tok'), 0, 1);
  var level = clamp(store('level') === null ? 1 : store('level'), 0, 2);
  var playing = false, paused = false, panelOpen = false, counted = false;
  var room = null, mySeat = 0, hostSeat = 0;
  var stateSeq = 0, appliedSeq = 0, localLock = false;
  var againMe = false, againPeer = false;
  var lastPeerSeen = 0, lastPeerBeat = 0, beatTimer = 0, waitingShown = false, hiddenSince = 0;
  var pingRtt = null, pingTimer = 0;
  var timers = [];
  function after(sec, fn) { timers.push({ t: sec, fn: fn }); }
  var S = null;   // authoritative state (cpu / duo / online host)
  var G = null;   // guest snapshot view (online guest)
  var anim = null, animId = 0;      // local pawn animation
  var dieFace = 1, dieTumble = 0;

  function seatIds() { return playersIdx === 0 ? [0, 1, 2, 3] : [0, 2]; }
  function humanSeatIds() {
    if (mode === 'cpu') return [0];
    return [0, 2];                  // duo and online: red vs yellow
  }
  function isHumanSeat(id) { return humanSeatIds().indexOf(id) >= 0; }
  function names() {
    var n = ['Red', 'Green', 'Yellow', 'Blue'];
    if (mode === 'cpu') n[0] = 'You';
    else if (mode === 'duo') { n[0] = 'Player 1'; n[2] = 'Player 2'; }
    else {
      n[hostSeat] = mySeat === hostSeat ? 'You' : 'Rival';
      n[2 - hostSeat] = mySeat === hostSeat ? 'Rival' : 'You';
    }
    return n;
  }
  function isYou(id) { return mode !== 'duo' && id === (mode === 'cpu' ? 0 : mySeat); }
  function verb(id, third, second) { return isYou(id) ? second : third; }

  function resetGame() {
    var seats = seatIds(), n = tokIdx === 0 ? 2 : 4;
    S = {
      seats: seats,
      pawns: seats.map(function () { return new Array(n).fill(-1); }),
      turn: 0, dice: 1, phase: 'roll', sixes: 0, movable: [],
      finished: [], last: { kind: 'start' }, over: false
    };
    anim = null;
  }
  var seatOf = function (k) { return SEATS[S.seats[k]]; };
  function trackIdx(seats, k, p) { return (SEATS[seats[k]].start + p) % 52; }
  function cellOf(seats, k, p, j) {
    var s = SEATS[seats[k]];
    if (p < 0) { return [s.yard[0] + 1.5 + (j % 2) * 2, s.yard[1] + 1.5 + Math.floor(j / 2) * 2]; }
    if (p >= 56) return [7 + (s.home[0][0] - 7) * 0.12 + (j % 2 - 0.5) * 0.5,
                         7 + (s.home[0][1] - 7) * 0.12 + (Math.floor(j / 2) - 0.5) * 0.5];
    if (p > 50) return s.home[p - 51];
    return TRACK[trackIdx(seats, k, p)];
  }
  function canMove(p, d) { return p < 56 && (p < 0 ? d === 6 : p + d <= 56); }

  /* view model, whatever the mode */
  function view() {
    if (mode === 'online' && mySeat !== hostSeat) return G;
    return S;
  }
  function canAct() {
    var v = view();
    if (!playing || !v || panelOpen || localLock || v.over) return false;
    if (v.phase !== 'roll' && v.phase !== 'move') return false;
    var id = v.seats[v.turn];
    if (!isHumanSeat(id)) return false;
    return mode !== 'online' || id === mySeat;
  }

  /* ---------- computer player (original = Normal) ---------- */
  function dangerAt(k, t) {
    var n = 0, prob = 0;
    for (var o = 0; o < S.seats.length; o++) {
      if (o === k) continue;
      S.pawns[o].forEach(function (q) {
        if (q >= 0 && q <= 50) {
          var d = (t - trackIdx(S.seats, o, q) + 52) % 52;
          if (d >= 1 && d <= 6) { n++; prob += (7 - d) / 36; }
        }
      });
    }
    return { n: n, prob: prob };
  }
  function aiPick(k) {
    if (level === 0 && Math.random() < 0.4)
      return S.movable[(Math.random() * S.movable.length) | 0];
    var best = S.movable[0], bs = -Infinity;
    S.movable.forEach(function (j) {
      var p = S.pawns[k][j], to = p < 0 ? 0 : p + S.dice;
      var s = to - (p < 0 ? -5 : p);
      if (p < 0) s += 30;
      if (to === 56) s += 40;
      if (to > 50 && p <= 50) s += 20;
      if (to <= 50) {
        var t = trackIdx(S.seats, k, to);
        for (var o = 0; o < S.seats.length; o++) if (o !== k)
          S.pawns[o].forEach(function (q) {
            if (q >= 0 && q <= 50 && trackIdx(S.seats, o, q) === t && !SAFE[t]) s += 60 + q;
          });
        if (SAFE[t]) s += 12;
        for (o = 0; o < S.seats.length; o++) if (o !== k)
          S.pawns[o].forEach(function (q) {
            if (q >= 0 && q <= 50) {
              var d = (t - trackIdx(S.seats, o, q) + 52) % 52;
              if (d > 0 && d <= 6 && !SAFE[t]) s -= 14;
            }
          });
      }
      if (level === 2) {
        /* Sharp: rescue a pawn in danger, avoid landing in danger */
        if (p >= 0 && p <= 50 && !SAFE[trackIdx(S.seats, k, p)]) {
          var cur = dangerAt(k, trackIdx(S.seats, k, p));
          if (cur.n) s += 10 + 26 * cur.prob + p * 0.15;
        }
        if (to <= 50 && !SAFE[trackIdx(S.seats, k, to)]) {
          s -= 30 * dangerAt(k, trackIdx(S.seats, k, to)).prob;
          if (p >= 0 && p <= 50 && SAFE[trackIdx(S.seats, k, p)]) s -= 6;
        }
        if (p < 0) s += 4;
        if (to > 44 && to < 56) s += (to - 44) * 0.6;
      }
      if (s > bs) { bs = s; best = j; }
    });
    return best;
  }

  /* ---------- authoritative flow ---------- */
  function doRoll() {
    if (!S || S.over || S.phase !== 'roll') return false;
    S.phase = 'rolling';
    S.dice = 1 + ((Math.random() * 6) | 0);
    sDice();
    afterAction();
    after(reduced ? 0.15 : 0.6, afterRoll);
    return true;
  }
  function afterRoll() {
    if (!S || S.phase !== 'rolling') return;
    S.sixes = S.dice === 6 ? S.sixes + 1 : 0;
    var k = S.turn;
    S.movable = S.pawns[k].map(function (_, j) { return j; })
      .filter(function (j) { return canMove(S.pawns[k][j], S.dice); });
    if (S.sixes === 3) {
      S.movable = [];
      S.last = { kind: 'threesixes', k: k };
      S.phase = 'move';
      afterAction();
      after(reduced ? 0.3 : 0.9, function () { endTurn(false); });
      return;
    }
    if (!S.movable.length) {
      S.last = { kind: 'nomove', k: k, dice: S.dice };
      S.phase = 'move';
      afterAction();
      after(reduced ? 0.3 : 0.9, function () { endTurn(false); });
      return;
    }
    S.phase = 'move';
    S.last = { kind: 'rolled', k: k, dice: S.dice };
    afterAction();
    advance();
  }
  function doMove(k, j) {
    if (!S || S.over || S.phase !== 'move' || S.turn !== k) return false;
    if (S.movable.indexOf(j) < 0) return false;
    var from = S.pawns[k][j];
    var to = from < 0 ? 0 : from + S.dice;
    S.pawns[k][j] = to;
    S.movable = [];
    S.phase = 'anim';
    anim = { k: k, j: j, from: from, to: to, t: 0, id: ++animId };
    S.anim = { k: k, j: j, from: from, to: to, id: animId };
    sStep();
    afterAction();
    return true;
  }
  function landed() {
    var k = anim.k, j = anim.j;
    anim = null; S.anim = null;
    var p = S.pawns[k][j];
    var bonus = S.dice === 6 && S.sixes < 3;
    var captured = [], home = false;
    if (p >= 56) {
      home = true; bonus = true; sHome();
      if (S.pawns[k].every(function (x) { return x >= 56; })) {
        S.finished.push(k);
        S.last = { kind: 'finished', k: k };
        if (isHumanSeat(S.seats[k]) || S.finished.length >= S.seats.length - 1)
          return finishGame();
      }
    } else if (p <= 50) {
      var t = trackIdx(S.seats, k, p);
      if (!SAFE[t]) for (var o = 0; o < S.seats.length; o++) {
        if (o === k) continue;
        S.pawns[o].forEach(function (q, m) {
          if (q >= 0 && q <= 50 && trackIdx(S.seats, o, q) === t) {
            S.pawns[o][m] = -1; bonus = true;
            if (captured.indexOf(o) < 0) captured.push(o);
          }
        });
      }
      if (captured.length) sCapture();
    }
    S.last = { kind: 'landed', k: k, captured: captured, home: home, bonus: bonus };
    endTurn(bonus);
  }
  function endTurn(again) {
    if (!S || S.over) return;
    S.phase = 'roll';
    if (!again) {
      S.sixes = 0;
      do { S.turn = (S.turn + 1) % S.seats.length; }
      while (S.finished.indexOf(S.turn) >= 0);
    }
    afterAction();
    advance();
  }
  function finishGame() {
    S.over = true; S.phase = 'over';
    var winnerK = S.finished[0], winnerId = S.seats[winnerK];
    if (mode === 'cpu' && !counted) {
      counted = true;
      var st = store('stats') || { w: 0, games: 0 };
      st.games++; if (winnerId === 0) st.w++;
      store('stats', st); updateRecord();
    }
    if (mode !== 'duo') { if (isYou(winnerId)) sWin(); else sLose(); }
    afterAction();
    after(reduced ? 0.3 : 1.1, gameOverPanel);
  }
  /* drive computer turns and forced human moves (original timings) */
  function advance() {
    if (!playing || !S || (mode === 'online' && mySeat !== hostSeat)) return;
    if (S.over) return;
    var k = S.turn, id = S.seats[k];
    if (S.phase === 'roll' && !isHumanSeat(id)) {
      after(reduced ? 0.2 : 0.6, function () {
        if (playing && S && S.phase === 'roll' && S.turn === k) doRoll();
      });
    } else if (S.phase === 'move' && S.movable.length) {
      if (!isHumanSeat(id)) {
        after(reduced ? 0.2 : 0.55, function () {
          if (playing && S && S.phase === 'move' && S.turn === k && S.movable.length)
            doMove(k, aiPick(k));
        });
      } else if (S.movable.length === 1 ||
                 new Set(S.movable.map(function (j) { return S.pawns[k][j]; })).size === 1) {
        /* only one real choice: move it, as in the original */
        var j = S.movable[0];
        after(reduced ? 0.15 : 0.35, function () {
          if (playing && S && S.phase === 'move' && S.turn === k &&
              S.movable.indexOf(j) >= 0) doMove(k, j);
        });
      }
    }
  }
  function afterAction() {
    if (mode === 'online') broadcast();
    render();
  }

  /* ---------- text ---------- */
  function lastText() {
    var v = view(); if (!v || !v.last) return '';
    var n = names(), L = v.last;
    var id = v.seats[L.k];
    if (L.kind === 'start')
      return isYou(v.seats[v.turn]) ? 'Your turn: roll the die'
        : n[v.seats[v.turn]] + ' to roll';
    if (L.kind === 'rolled')
      return n[id] + verb(id, ' rolled ', ' rolled ') + L.dice + '.';
    if (L.kind === 'nomove')
      return n[id] + verb(id, ' rolled ', ' rolled ') + L.dice +
        (isYou(id) ? ' — no moves this time.' : ' — no moves.');
    if (L.kind === 'threesixes')
      return isYou(id) ? 'Three sixes: turn lost!'
        : n[id] + ' rolled three sixes — turn lost.';
    if (L.kind === 'finished')
      return n[id] + verb(id, ' brought every pawn home!', ' brought every pawn home!');
    if (L.kind === 'landed') {
      if (L.captured.length)
        return n[id] + verb(id, ' sent ', ' sent ') +
          L.captured.map(function (o) { return n[v.seats[o]]; }).join(' and ') +
          ' back to the yard!';
      if (L.home) return n[id] + verb(id, ' brought a pawn home!', ' brought a pawn home!');
      if (L.bonus) return n[id] + verb(id, ' rolls again!', ' roll again!');
      return n[v.seats[v.turn]] + (isYou(v.seats[v.turn]) ? ' — your turn.' : ' to roll.');
    }
    return '';
  }
  function hintText() {
    var v = view(); if (!v) return '';
    if (v.over) return '';
    var id = v.seats[v.turn], n = names();
    if (canAct()) {
      if (v.phase === 'roll') return 'Tap the die, Roll, or press Space.';
      if (v.phase === 'move' && v.movable.length > 1)
        return 'Tap a raised pawn, its number, or press 1–' + v.pawns[v.turn].length + '.';
      return '';
    }
    if (mode === 'online' && isHumanSeat(id) && id !== mySeat)
      return 'Waiting for your rival…';
    if (isHumanSeat(id)) return n[id] + ' to play.';
    return n[id] + ' is playing…';
  }

  /* ---------- board drawing (canvas, flat shapes from code) ---------- */
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = clamp(Math.round(((n >> 16) & 255) * (1 + f)), 0, 255);
    var g = clamp(Math.round(((n >> 8) & 255) * (1 + f)), 0, 255);
    var b = clamp(Math.round((n & 255) * (1 + f)), 0, 255);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function mixCream(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.round(((n >> 16) & 255) * (1 - f) + 246 * f);
    var g = Math.round(((n >> 8) & 255) * (1 - f) + 238 * f);
    var b = Math.round((n & 255) * (1 - f) + 219 * f);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function star(ctx, x, y, r, col) {
    ctx.fillStyle = col; ctx.beginPath();
    for (var k = 0; k < 10; k++) {
      var a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
  }
  function drawPawn(ctx, x, y, r, seatId, lift, glow) {
    var col = SEATS[seatId].color;
    if (glow) {
      ctx.fillStyle = 'rgba(255,204,51,.5)';
      ctx.beginPath(); ctx.arc(x, y - lift, r * 1.45, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(60,40,20,.35)';
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.62, r * 0.82, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    y -= lift;
    ctx.fillStyle = shade(col, -0.35);
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.5, r * 0.8, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.58, y + r * 0.42);
    ctx.quadraticCurveTo(x - r * 0.2, y - r * 0.05, x - r * 0.22, y - r * 0.5);
    ctx.lineTo(x + r * 0.22, y - r * 0.5);
    ctx.quadraticCurveTo(x + r * 0.2, y - r * 0.05, x + r * 0.58, y + r * 0.42);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.5, r * 0.09);
    ctx.beginPath(); ctx.arc(x, y - r * 0.72, r * 0.4, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = shade(col, -0.18);
    ctx.beginPath(); ctx.arc(x, y - r * 0.72, r * 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '900 ' + Math.round(r * 0.85) + 'px system-ui,sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(MARKS[seatId], x, y - r * 0.7);
  }
  function animSteps(v, a) {
    var steps = [];
    if (a.from < 0) steps.push(cellOf(v.seats, a.k, -1, a.j), cellOf(v.seats, a.k, 0, a.j));
    else for (var p = a.from; p <= a.to; p++) steps.push(cellOf(v.seats, a.k, p, a.j));
    return steps;
  }
  function drawBoard(now) {
    var v = view();
    var size = boardEl.clientWidth;
    if (!size) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (boardEl.width !== Math.round(size * dpr)) {
      boardEl.width = Math.round(size * dpr);
      boardEl.height = Math.round(size * dpr);
    }
    var ctx = boardEl.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var c = size / 15;
    var toXY = function (gx, gy) { return { x: (gx + 0.5) * c, y: (gy + 0.5) * c }; };
    ctx.fillStyle = '#f6eedb';
    ctx.beginPath(); ctx.roundRect(0, 0, size, size, 14); ctx.fill();
    var active = v ? v.seats : [0, 1, 2, 3];
    for (var id = 0; id < 4; id++) {
      var s = SEATS[id], yx = s.yard[0], yy = s.yard[1];
      var on = active.indexOf(id) >= 0;
      ctx.fillStyle = on ? s.color : mixCream(s.color, 0.62);
      ctx.beginPath();
      ctx.roundRect(yx * c + 2, yy * c + 2, 6 * c - 4, 6 * c - 4, c * 0.4);
      ctx.fill();
      if (v && !v.over && v.seats[v.turn] === id) {
        ctx.strokeStyle = '#ffcc33'; ctx.lineWidth = Math.max(3, c * 0.14);
        ctx.beginPath();
        ctx.roundRect(yx * c + 3, yy * c + 3, 6 * c - 6, 6 * c - 6, c * 0.4);
        ctx.stroke();
      }
      ctx.fillStyle = '#fbf6ea';
      ctx.beginPath();
      ctx.roundRect((yx + 0.9) * c, (yy + 0.9) * c, 4.2 * c, 4.2 * c, c * 0.5);
      ctx.fill();
      for (var j = 0; j < 4; j++) {
        var q = toXY(yx + 1.5 + (j % 2) * 2, yy + 1.5 + Math.floor(j / 2) * 2);
        ctx.fillStyle = mixCream(s.color, on ? 0.72 : 0.85);
        ctx.beginPath(); ctx.arc(q.x, q.y, c * 0.55, 0, Math.PI * 2); ctx.fill();
      }
      s.home.forEach(function (h) {
        ctx.fillStyle = on ? s.color : mixCream(s.color, 0.62);
        ctx.fillRect(h[0] * c, h[1] * c, c, c);
      });
      var st = TRACK[s.start];
      ctx.fillStyle = on ? s.color : mixCream(s.color, 0.62);
      ctx.fillRect(st[0] * c, st[1] * c, c, c);
      var sp = toXY(st[0], st[1]);
      star(ctx, sp.x, sp.y, c * 0.3, 'rgba(255,255,255,.9)');
    }
    ctx.strokeStyle = 'rgba(60,40,20,.35)'; ctx.lineWidth = 1;
    for (var i = 0; i < 52; i++) {
      ctx.strokeRect(TRACK[i][0] * c + 0.5, TRACK[i][1] * c + 0.5, c - 1, c - 1);
    }
    SEATS.forEach(function (s) {
      s.home.forEach(function (h) { ctx.strokeRect(h[0] * c + 0.5, h[1] * c + 0.5, c - 1, c - 1); });
    });
    [8, 21, 34, 47].forEach(function (i) {
      var p = toXY(TRACK[i][0], TRACK[i][1]);
      star(ctx, p.x, p.y, c * 0.32, 'rgba(90,70,40,.55)');
    });
    var cx = 7.5 * c, cy = 7.5 * c;
    function tri(ax, ay, bx, by, col) {
      ctx.fillStyle = col; ctx.beginPath();
      ctx.moveTo(ax * c, ay * c); ctx.lineTo(bx * c, by * c);
      ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill();
    }
    tri(6, 6, 6, 9, SEATS[1].color); tri(6, 6, 9, 6, SEATS[2].color);
    tri(9, 6, 9, 9, SEATS[3].color); tri(6, 9, 9, 9, SEATS[0].color);
    ctx.strokeStyle = 'rgba(60,40,20,.35)';
    ctx.strokeRect(6 * c + 0.5, 6 * c + 0.5, 3 * c - 1, 3 * c - 1);
    if (!v) return;
    var list = [];
    v.pawns.forEach(function (arr, k) {
      arr.forEach(function (p, j) {
        if (anim && anim.k === k && anim.j === j) return;
        var cell = cellOf(v.seats, k, p, j);
        list.push({ k: k, j: j, p: p, gx: cell[0], gy: cell[1], off: 0 });
      });
    });
    var count = {};
    list.forEach(function (it) {
      if (it.p >= 0 && it.p < 56) {
        var key = it.gx + ',' + it.gy;
        count[key] = (count[key] || 0) + 1;
        it.off = count[key] - 1;
      }
    });
    list.sort(function (a, b) { return a.gy - b.gy; });
    var r = c * 0.42;
    list.forEach(function (it) {
      var q = toXY(it.gx, it.gy);
      var can = canAct() && v.phase === 'move' && it.k === v.turn &&
        v.movable.indexOf(it.j) >= 0 && !anim;
      var lift = can && !reduced ? 4 + Math.abs(Math.sin(now / 200)) * 4 : can ? 4 : 0;
      drawPawn(ctx, q.x + it.off * r * 0.45, q.y + it.off * r * 0.2, r,
        v.seats[it.k], lift, can);
    });
    if (anim) {
      var steps = animSteps(v, anim);
      var segN = steps.length - 1;
      var t = clamp(anim.t, 0, segN);
      var si = Math.min(segN - 1, Math.floor(t)), f = t - si;
      f = f * f * (3 - 2 * f);
      var a = toXY(steps[si][0], steps[si][1]);
      var b = toXY(steps[si + 1][0], steps[si + 1][1]);
      drawPawn(ctx, a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, r,
        v.seats[anim.k], reduced ? 0 : Math.sin(f * Math.PI) * c * 0.5, false);
    }
  }

  /* ---------- rendering HUD / controls ---------- */
  function pawnWhere(p) {
    if (p < 0) return 'in the yard';
    if (p >= 56) return 'home';
    if (p > 50) return 'in the home lane';
    return 'on the track';
  }
  function render() {
    var v = view(); if (!v) return;
    var n = names(), turnId = v.seats[v.turn];
    hudTurn.textContent = v.over ? 'Game over'
      : MARKS[turnId] + ' ' + n[turnId] + (canAct() ? ' — your turn' : ' to play');
    hudModeName.textContent = mode === 'cpu' ? 'vs Computer'
      : mode === 'duo' ? '2 players' : 'Online';
    hudModeSub.textContent =
      (v.seats.length === 4 ? '4 players' : '2 players') + ' · ' +
      (v.pawns[0].length === 2 ? 'Quick' : 'Classic') +
      (mode === 'cpu' ? ' · CPU ' + ['Easy', 'Normal', 'Sharp'][level]
        : mode === 'online' ? ' · you: ' + SEATS[mySeat].name + ' ' + MARKS[mySeat]
        : '');
    homeSummary = v.seats.map(function (id, k) {
      return MARKS[id] + ' ' + n[id] + ' ' +
        v.pawns[k].filter(function (p) { return p >= 56; }).length +
        '/' + v.pawns[k].length;
    }).join(' · ');
    scoreEl.classList.toggle('seats-2', v.seats.length === 2);
    hudHome.innerHTML = v.seats.map(function (id, k) {
      return '<div class="sb-seat' + (!v.over && k === v.turn ? ' turn' : '') +
        '" style="box-shadow: inset 0 6px 0 ' + SEATS[id].color + '">' +
        '<span class="sb-name">' + MARKS[id] + ' ' + n[id] + '</span> ' +
        '<span class="sb-count">' +
        v.pawns[k].filter(function (p) { return p >= 56; }).length +
        '/' + v.pawns[k].length + '</span></div>';
    }).join('');
    resultEl.textContent = lastText();
    hintEl.textContent = hintText();
    var rolling = v.phase === 'rolling';
    dieEl.dataset.v = String(rolling ? dieFace : v.dice);
    dieEl.classList.toggle('rolling', rolling && !reduced);
    dieEl.classList.toggle('can-roll', canAct() && v.phase === 'roll');
    dieEl.setAttribute('aria-label', rolling ? 'Die rolling'
      : 'Die shows ' + v.dice + (canAct() && v.phase === 'roll' ? '. Tap to roll' : ''));
    var canRoll = canAct() && v.phase === 'roll';
    rollBtn.disabled = !canRoll;
    rollBtn.textContent = v.phase === 'move' || v.phase === 'anim'
      ? 'Rolled ' + v.dice : 'Roll';
    pawnBtnsEl.innerHTML = '';
    v.pawns[v.turn].forEach(function (p, j) {
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'pawn-btn';
      btn.textContent = String(j + 1);
      btn.style.background = SEATS[turnId].color;
      var can = canAct() && v.phase === 'move' && v.movable.indexOf(j) >= 0;
      btn.disabled = !can;
      if (can) btn.classList.add('can');
      btn.setAttribute('aria-label', 'Move ' + SEATS[turnId].name.toLowerCase() +
        ' pawn ' + (j + 1) + ', ' + pawnWhere(p) +
        (can ? '' : ', cannot move now'));
      btn.addEventListener('click', function (e) {
        e.currentTarget.blur(); humanMove(j);
      });
      pawnBtnsEl.appendChild(btn);
    });
    drawBoard(performance.now());
  }

  /* ---------- mini ping, bottom-left, online only ---------- */
  function updatePing() {
    var show = playing && mode === 'online' && pingRtt != null;
    pingEl.classList.toggle('hidden', !show);
    if (show) {
      var ms = Math.round(pingRtt);
      pingMs.textContent = ms + ' ms';
      pingEl.className = ms <= 150 ? '' : ms <= 400 ? 'warn' : 'bad';
    }
  }
  function pingSend(m) { if (room && !room.sendDirect(m, { reliable: true })) room.send(m.k, m); }
  function pingReceive(m) {
    if (!m || (m.k !== 'ping' && m.k !== 'pong')) return false;
    if (m.k === 'ping') { pingSend({ k: 'pong', t: m.t }); return true; }
    if (m.t) { var r = performance.now() - m.t; pingRtt = pingRtt == null ? r : pingRtt + (r - pingRtt) * 0.4; updatePing(); }
    return true;
  }

  /* ---------- human input ---------- */
  function humanRoll() {
    if (!canAct() || view().phase !== 'roll') return;
    sendAction({ k: 'roll' });
  }
  function explainPawn(j) {
    var v = view(), p = v.pawns[v.turn][j];
    if (p >= 56) return 'That pawn is already home.';
    if (p < 0) return 'You need a six to bring a pawn out of the yard.';
    if (p + v.dice > 56) return 'Too far: pawns finish with an exact roll.';
    return 'That pawn cannot move now.';
  }
  function humanMove(j) {
    var v = view();
    if (!canAct() || v.phase !== 'move') return;
    if (v.movable.indexOf(j) < 0) {
      resultEl.textContent = explainPawn(j);
      sBad(); return;
    }
    sendAction({ k: 'move', j: j });
  }
  function sendAction(m) {
    if (mode === 'online' && mySeat !== hostSeat) {
      localLock = true; render();
      if (!room.sendDirect(m, { reliable: true })) room.send(m.k, m);
      return;
    }
    if (m.k === 'roll') doRoll();
    else if (m.k === 'move') doMove(S.turn, m.j);
  }
  rollBtn.addEventListener('click', function (e) { e.currentTarget.blur(); humanRoll(); });
  dieEl.addEventListener('click', function (e) { e.currentTarget.blur(); humanRoll(); });
  boardEl.addEventListener('pointerdown', function (e) {
    var v = view(); if (!v || !canAct()) return;
    if (v.phase === 'roll') { humanRoll(); return; }
    if (v.phase !== 'move') return;
    var rect = boardEl.getBoundingClientRect();
    var gx = (e.clientX - rect.left) / rect.width * 15 - 0.5;
    var gy = (e.clientY - rect.top) / rect.height * 15 - 0.5;
    var best = -1, bd = 0.95;
    v.pawns[v.turn].forEach(function (p, j) {
      var cell = cellOf(v.seats, v.turn, p, j);
      var d = Math.hypot(cell[0] - gx, cell[1] - gy + 0.2);
      if (d < bd) { bd = d; best = j; }
    });
    if (best >= 0) humanMove(best);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && fsElement()) return; // Esc exits fullscreen, no pause
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      if (panelOpen && paused) { hidePanel(); e.preventDefault(); return; }
      if (playing && !panelOpen) { pauseGame(); e.preventDefault(); }
      return;
    }
    if (e.key === 'm' || e.key === 'M') { toggleSound(); return; }
    if (!canAct()) return;
    if (e.key === ' ' || e.key === 'Enter') {
      if (view().phase === 'roll') { e.preventDefault(); humanRoll(); }
    } else if (/^[1-4]$/.test(e.key) && view().phase === 'move') {
      var j = +e.key - 1;
      if (j < view().pawns[view().turn].length) humanMove(j);
    }
  });

  /* ---------- panels ---------- */
  var primaryFn = null, secondaryFn = null;
  function showPanel(eyebrow, title, text, primary, pf, secondary, sf) {
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = title;
    $('ov-text').textContent = text;
    var p = $('ov-primary'), s = $('ov-secondary');
    p.textContent = primary; s.textContent = secondary;
    primaryFn = pf; secondaryFn = sf;
    /* pp-sec-dup: niente secondo pulsante uguale al primo */
    document.getElementById('ov-secondary').style.display = (!secondary || secondary === primary) ? 'none' : '';
    overlayEl.classList.remove('hidden'); panelOpen = true;
    p.focus();
  }
  function hidePanel() { overlayEl.classList.add('hidden'); panelOpen = false; paused = false; }
  $('ov-primary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (primaryFn) primaryFn(); });
  $('ov-secondary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (secondaryFn) secondaryFn(); });

  function gameOverPanel() {
    var v = view();
    if (!v || !v.over || panelOpen) return;
    var n = names(), winnerId = v.seats[v.finished[0]];
    var lines = v.seats.map(function (id, k) {
      return MARKS[id] + ' ' + n[id] + ': ' +
        v.pawns[k].filter(function (p) { return p >= 56; }).length +
        ' of ' + v.pawns[k].length + ' pawns home';
    }).join('\n');
    var title = mode === 'duo' ? n[winnerId] + ' wins!'
      : isYou(winnerId) ? 'You win!' : n[winnerId] + ' wins';
    showPanel('Game over', title,
      lines + (mode === 'online' ? '\nPlay again if your rival agrees too — you swap colours.' : ''),
      'Play again', function () {
        hidePanel();
        if (mode === 'online') requestRematch();
        else startLocal(mode);
      },
      'Main menu', openMenu);
  }

  /* ---------- online: host arbitrates die and moves (turn-based) ---------- */
  /* Firebase RTDB deletes null and empty arrays/objects and stores
     arrays as numeric-keyed objects: movable/finished/captured come
     back missing when empty. Normalize every received snapshot. */
  function asArray(v) {
    if (Array.isArray(v)) return v.slice();
    if (v && typeof v === 'object') {
      var out = [];
      Object.keys(v).forEach(function (k) {
        var i = +k;
        if (i >= 0 && Math.floor(i) === i) out[i] = v[k];
      });
      return out;
    }
    return [];
  }
  function asNum(v, dflt) { return typeof v === 'number' && isFinite(v) ? v : dflt; }
  function normalizeSnapshot(snap) {
    var seats = asArray(snap.seats).map(function (id) { return clamp(asNum(id, 0) | 0, 0, 3); });
    if (seats.length !== 2 && seats.length !== 4) seats = [0, 2];
    var rows = asArray(snap.pawns).map(function (row) {
      return asArray(row).map(function (p) { return clamp(asNum(p, -1) | 0, -1, 56); });
    });
    var n = 2;
    rows.forEach(function (row) { if (row.length > n) n = row.length; });
    var pawns = seats.map(function (_, k) {
      var row = rows[k] || [], out = [];
      for (var j = 0; j < n; j++) out.push(j < row.length ? row[j] : -1);
      return out;
    });
    var last = snap.last && typeof snap.last === 'object' ? snap.last : { kind: 'start' };
    var animIn = snap.anim && typeof snap.anim === 'object' ? snap.anim : null;
    return {
      seq: asNum(snap.seq, 0),
      hostSeat: snap.hostSeat === 2 ? 2 : 0,
      seats: seats, pawns: pawns,
      turn: clamp(asNum(snap.turn, 0) | 0, 0, seats.length - 1),
      dice: clamp(asNum(snap.dice, 1) | 0, 1, 6),
      phase: ['roll', 'rolling', 'move', 'anim', 'over'].indexOf(snap.phase) >= 0
        ? snap.phase : 'roll',
      sixes: clamp(asNum(snap.sixes, 0) | 0, 0, 3),
      movable: asArray(snap.movable).map(function (j) { return asNum(j, -1) | 0; })
        .filter(function (j) { return j >= 0 && j < n; }),
      finished: asArray(snap.finished).map(function (k) { return asNum(k, -1) | 0; })
        .filter(function (k) { return k >= 0 && k < seats.length; }),
      last: {
        kind: typeof last.kind === 'string' ? last.kind : 'start',
        k: clamp(asNum(last.k, 0) | 0, 0, seats.length - 1),
        dice: clamp(asNum(last.dice, 1) | 0, 1, 6),
        captured: asArray(last.captured).map(function (o) { return asNum(o, -1) | 0; })
          .filter(function (o) { return o >= 0 && o < seats.length; }),
        home: !!last.home, bonus: !!last.bonus
      },
      over: !!snap.over,
      anim: animIn ? {
        k: clamp(asNum(animIn.k, 0) | 0, 0, seats.length - 1),
        j: clamp(asNum(animIn.j, 0) | 0, 0, n - 1),
        from: clamp(asNum(animIn.from, -1) | 0, -1, 56),
        to: clamp(asNum(animIn.to, -1) | 0, -1, 56),
        id: asNum(animIn.id, 0)
      } : null
    };
  }
  function snapshot() {
    return {
      seq: ++stateSeq, hostSeat: hostSeat,
      seats: S.seats, pawns: S.pawns, turn: S.turn, dice: S.dice,
      phase: S.phase, sixes: S.sixes, movable: S.movable,
      finished: S.finished, last: S.last, over: S.over,
      anim: S.anim || null
    };
  }
  function broadcast() { if (room) room.replaceState(snapshot()); }
  function hostReceive(m) {
    if (!room || !room.isHost || !S) return;
    var guestId = 2 - hostSeat;
    if (m.k === 'roll') {
      if (S.seats[S.turn] === guestId) doRoll();   // host rolls the die
    } else if (m.k === 'move') {
      if (S.seats[S.turn] === guestId) doMove(S.turn, m.j);  // validates pawn
    } else if (m.k === 'again') { againPeer = true; checkRematch(); }
  }
  function applySnapshot(raw) {
    if (!raw || typeof raw !== 'object') return;
    var snap = normalizeSnapshot(raw);
    if (snap.seq <= appliedSeq) return;
    if (room && room.isHost) { appliedSeq = snap.seq; return; }
    var wasOver = G && G.over;
    var prevLast = G && G.last ? JSON.stringify(G.last) : '';
    appliedSeq = snap.seq; G = snap; localLock = false;
    hostSeat = snap.hostSeat; mySeat = 2 - hostSeat;
    playersIdx = snap.seats.length === 4 ? 0 : 1;
    if (snap.anim && (!anim || anim.id !== snap.anim.id)) {
      anim = { k: snap.anim.k, j: snap.anim.j, from: snap.anim.from,
               to: snap.anim.to, t: 0, id: snap.anim.id };
      sStep();
    }
    if (!snap.anim && anim && snap.phase !== 'anim') anim = null;
    if (snap.last && JSON.stringify(snap.last) !== prevLast) {
      if (snap.last.kind === 'landed' && snap.last.captured.length) sCapture();
      else if (snap.last.kind === 'landed' && snap.last.home) sHome();
      else if (snap.last.kind === 'finished') { if (isYou(snap.seats[snap.last.k])) sWin(); else sLose(); }
    }
    if (snap.phase === 'rolling') sDice();
    if (!snap.over && panelOpen) hidePanel();   // rematch started
    if (!snap.over) { againMe = false; againPeer = false; }
    render();
    if (snap.over && !wasOver) after(reduced ? 0.3 : 1.1, gameOverPanel);
  }
  function requestRematch() {
    againMe = true;
    if (room) { if (!room.sendDirect({ k: 'again' }, { reliable: true })) room.send('again', { k: 'again' }); }
    showPanel('Game over', 'Rematch?', 'Waiting for your rival to accept the rematch…',
      'Waiting…', function () {}, 'Leave game', openMenu);
    checkRematch();
  }
  function checkRematch() {
    if (!room || !room.isHost || !againMe || !againPeer) return;
    againMe = false; againPeer = false;
    hidePanel(); counted = false; timers = [];
    hostSeat = 2 - hostSeat;               // swap colours for the rematch
    mySeat = hostSeat;
    resetGame();
    broadcast(); render(); advance();
  }
  function startOnline(r) {
    room = r; mode = 'online'; hostSeat = 0;
    mySeat = r.isHost ? 0 : 2;
    playing = true; paused = false; counted = false;
    localLock = false; againMe = false; againPeer = false; timers = [];
    stateSeq = 0; appliedSeq = 0; G = null; anim = null; waitingShown = false;
    lastPeerSeen = performance.now(); lastPeerBeat = 0; beatTimer = 0;
    store('played', (store('played') || 0) + 1);
    document.body.classList.add('in-game');
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden');
    hudModeEl.classList.remove('hidden'); scoreEl.classList.remove('hidden');
    hidePanel();
    if (r.isHost) {
      resetGame();
      broadcast(); render(); advance();
    } else {
      resultEl.textContent = 'Setting up the board…';
    }
    r.on('state', function (s) { lastPeerSeen = performance.now(); if (s) applySnapshot(s); });
    function onMsg(m) {
      if (!m || m.mine) return;
      lastPeerSeen = performance.now();
      var d = m.d || m;
      if (!d.k && m.type) d = { k: m.type, j: d.j };
      if (pingReceive(d)) return;
      hostReceive(d);
    }
    r.on('event', onMsg);
    r.on('direct-message', onMsg);
    r.on('players-data', function (all) {
      Object.keys(all || {}).forEach(function (uid) {
        if (uid !== r.uid && all[uid] && all[uid].t && all[uid].t !== lastPeerBeat) {
          lastPeerBeat = all[uid].t; lastPeerSeen = performance.now();
        }
      });
    });
    r.on('player-left', function () { leftAlone('Your rival left the game.'); });
    r.on('closed', function (ev) { if (ev && ev.reason !== 'left') leftAlone('The game was closed.'); });
  }
  function leftAlone(text) {
    if (!playing || mode !== 'online') return;
    showPanel('Online', 'Game over', text, 'Main menu', openMenu, 'Main menu', openMenu);
  }
  function leaveOnline() {
    pingRtt = null; updatePing();
    if (room) { var r = room; room = null; try { r.leave(); } catch (e) {} }
  }

  /* ---------- screens ---------- */
  function startLocal(m) {
    leaveOnline();
    mode = m; playing = true; paused = false; counted = false; timers = [];
    hostSeat = 0; mySeat = 0;
    store('played', (store('played') || 0) + 1);
    document.body.classList.add('in-game');
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden');
    hudModeEl.classList.remove('hidden'); scoreEl.classList.remove('hidden');
    hidePanel();
    resetGame();
    render(); advance();
  }
  function openMenu() {
    leaveOnline();
    playing = false; paused = false; timers = []; anim = null;
    hidePanel();
    document.body.classList.remove('in-game');
    stageEl.classList.add('hidden');
    hudModeEl.classList.add('hidden'); scoreEl.classList.add('hidden');
    startEl.classList.remove('hidden');
    updateRecord();
  }
  function pauseGame() {
    if (!playing || panelOpen) return;
    var v = view(); if (!v || v.over) return;
    if (mode === 'online') {
      showPanel('Paused', 'Ludo', 'Online games keep going — the board can still play.',
        'Resume', hidePanel, 'Leave game', openMenu);
    } else {
      paused = true;
      showPanel('Paused', 'Ludo', homeSummary + '.',
        'Resume', hidePanel, 'Main menu', openMenu);
    }
  }
  function updateRecord() {
    var st = store('stats') || { w: 0, games: 0 };
    var played = store('played') || 0;
    recordEl.textContent = played
      ? 'Games won vs Computer: ' + st.w + ' of ' + st.games +
        ' · games started: ' + played : '';
  }
  function segGroup(selector, attr, current, apply) {
    document.querySelectorAll(selector).forEach(function (b) {
      var val = +b.dataset[attr];
      b.setAttribute('aria-pressed', String(val === current));
      b.classList.toggle('on', val === current);
      b.addEventListener('click', function () {
        apply(val); sClick();
        document.querySelectorAll(selector).forEach(function (x) {
          var xv = +x.dataset[attr];
          x.classList.toggle('on', xv === val);
          x.setAttribute('aria-pressed', String(xv === val));
        });
        b.blur();
      });
    });
  }
  segGroup('.seg-btn.lvl', 'level', level, function (v) { level = v; store('level', v); });
  segGroup('.seg-btn.ply', 'players', playersIdx, function (v) { playersIdx = v; store('mode', v); });
  segGroup('.seg-btn.tok', 'tokens', tokIdx, function (v) { tokIdx = v; store('tok', v); });
  $('btn-cpu').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('cpu'); });
  $('btn-duo').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('duo'); });
  $('btn-online').addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Ludo', onReady: startOnline, onCancel: openMenu });
  });
  $('btn-pause').addEventListener('click', function (e) { e.currentTarget.blur(); pauseGame(); });
  /* fullscreen: red button in-game and in the menu; hidden on iPhone
     Safari (no element fullscreen) and if a request is refused. */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur();
    try {
      var el = document.documentElement, pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  var soundBtn = $('btn-sound');
  function syncSound() {
    soundBtn.setAttribute('aria-pressed', String(!muted));
    soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  function toggleSound() {
    muted = !muted; store('muted', muted); syncSound();
    if (!muted) sClick();
  }
  soundBtn.addEventListener('click', function (e) { e.currentTarget.blur(); toggleSound(); });
  syncSound(); updateRecord();
  window.addEventListener('resize', function () { if (playing) render(); });
  document.addEventListener('pewplay-theme', function () { if (playing) render(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenSince = performance.now();
      if (playing && mode !== 'online' && !panelOpen) pauseGame();
    } else hiddenSince = 0;
  });
  window.addEventListener('pagehide', leaveOnline);

  /* demo positions for screenshots, as in the original (?demo=1..3) */
  function demo(n) {
    playersIdx = 0; tokIdx = 0; mode = 'cpu';
    playing = true; paused = false; timers = [];
    document.body.classList.add('in-game');
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden');
    hudModeEl.classList.remove('hidden'); scoreEl.classList.remove('hidden');
    resetGame();
    var set = { 1: [[5, 12], [-1, 2], [20, -1], [33, 7]],
                2: [[30, 52], [40, 3], [10, 18], [44, 25]],
                3: [[0, -1], [6, -1], [14, 2], [-1, -1]] }[n];
    if (set) S.pawns = S.pawns.map(function (arr, k) {
      return arr.map(function (_, j) { return set[k][j % 2]; });
    });
    S.dice = [1, 5, 6, 6][n] || 1;
    S.turn = 0;
    if (n === 1) { S.phase = 'roll'; S.last = { kind: 'start' }; }
    else {
      S.phase = 'move';
      S.movable = S.pawns[0].map(function (_, j) { return j; })
        .filter(function (j) { return canMove(S.pawns[0][j], S.dice); });
      S.last = { kind: 'rolled', k: 0, dice: S.dice };
    }
    render();
  }

  /* ---------- main loop: timers, pawn animation, heartbeat ---------- */
  var last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (playing && (!paused || mode === 'online')) {
      for (var i = timers.length - 1; i >= 0; i--) {
        timers[i].t -= dt;
        if (timers[i].t <= 0) { var fn = timers[i].fn; timers.splice(i, 1); fn(); }
      }
      var v = view();
      if (v && v.phase === 'rolling') {
        dieTumble -= dt;
        if (dieTumble <= 0) {
          dieTumble = 0.09;
          dieFace = 1 + ((Math.random() * 6) | 0);
          dieEl.dataset.v = String(dieFace);
        }
      }
      if (anim && v) {
        anim.t += dt * 9;
        var segN = animSteps(v, anim).length - 1;
        if (anim.t >= segN) {
          if (mode === 'online' && mySeat !== hostSeat) { /* host resolves */ }
          else if (S && S.phase === 'anim') landed();
        }
      }
      if (playing && stageEl && !stageEl.classList.contains('hidden')) {
        drawBoard(now);
        if (v && v.phase !== 'rolling' && dieEl.dataset.v !== String(v.dice))
          dieEl.dataset.v = String(v.dice);
      }
    }
    if (mode === 'online' && room && playing) {
      pingTimer -= dt;
      if (pingTimer <= 0) { pingTimer = 2; pingSend({ k: 'ping', t: performance.now() }); }
      beatTimer -= dt;
      if (beatTimer <= 0) { beatTimer = 2; try { room.setMine({ t: Date.now() }); } catch (e) {} }
      var vv = view();
      var silent = (now - lastPeerSeen) / 1000;
      if (silent > 30 && vv && !vv.over) { leftAlone('Your rival lost the connection or closed the game.'); lastPeerSeen = now; }
      else if (silent > 9 && !panelOpen && vv && !vv.over && !waitingShown) {
        waitingShown = true;
        showPanel('Online', 'Waiting…', 'Waiting for your rival…', 'Keep waiting', hidePanel, 'Leave game', openMenu);
      }
      if (silent <= 9) waitingShown = false;
      if (hiddenSince && now - hiddenSince > 15000) openMenu();
    }
  }
  resetGame();
  playing = false;
  var demoN = /[?&]demo=([1-3])/.exec(location.search);
  if (demoN) demo(+demoN[1]);
  requestAnimationFrame(frame);
})();
