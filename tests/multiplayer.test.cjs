// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// ludo online relay, finto Firebase semantica RTDB vera, diretto off.
// Quick 2 pedine, duello 2 giocatori (rosso host vs giallo ospite).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    try {
      localStorage.setItem('ludo:muted', 'true');
      localStorage.setItem('ludo:mode', '1'); // 2 players
      localStorage.setItem('ludo:tok', '0');  // Quick, 2 pawns
    } catch (e) {}
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logs.push(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logs.push(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(3000);

  const info = async p => p.evaluate(() => ({
    hudTurn: document.getElementById('hud-turn').textContent,
    hudHome: document.getElementById('hud-home').textContent,
    result: document.getElementById('result').textContent,
    hint: document.getElementById('hint').textContent,
    rollDisabled: document.getElementById('btn-roll').disabled,
    pawnBtns: [...document.querySelectorAll('#pawn-btns .pawn-btn')].map(b => ({
      can: b.classList.contains('can'), disabled: b.disabled, label: b.getAttribute('aria-label'),
    })),
    panel: !document.getElementById('overlay').classList.contains('hidden'),
    ovName: document.getElementById('ov-name').textContent,
    ovText: document.getElementById('ov-text').textContent,
  }));
  const show = async label => {
    const h = await info(host), g = await info(guest);
    console.log(label, 'HOST', h.hudTurn, '|', h.hudHome, '|', h.result, '|| GUEST', g.hudTurn, '|', g.hudHome, '|', g.result);
  };
  await show('join');
  const j = await info(guest), jh = await info(host);
  const joinOk = /Rival to play/.test(j.hudTurn) && /Rival 0\/2/.test(j.hudHome)
    && /You 0\/2/.test(j.hudHome) && /Rival to roll/.test(j.result)
    && j.pawnBtns.length === 2 && j.rollDisabled
    && /your turn/.test(jh.hudTurn) && !jh.rollDisabled;
  console.log('join ok', joinOk);

  // un'azione per pagina: tira se puo', altrimenti muovi la pedina migliore
  const act = async p => p.evaluate(() => {
    if (!document.getElementById('overlay').classList.contains('hidden')) return 'panel';
    const roll = document.getElementById('btn-roll');
    if (!roll.disabled) { roll.click(); return 'roll'; }
    const cans = [...document.querySelectorAll('#pawn-btns .pawn-btn.can')];
    if (cans.length) {
      const score = b => {
        const l = b.getAttribute('aria-label') || '';
        return /home lane/.test(l) ? 3 : /on the track/.test(l) ? 2 : 1;
      };
      cans.sort((a, b) => score(b) - score(a));
      cans[0].click();
      return 'move';
    }
    return '';
  });

  async function fullMatch(label) {
    let rolls = 0, moves = 0, idle = 0;
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      const ha = await act(host), ga = await act(guest);
      if (ha === 'panel' && ga === 'panel') break;
      if (ha === 'roll' || ga === 'roll') rolls++;
      if (ha === 'move' || ga === 'move') moves++;
      if (!ha && !ga) {
        if (++idle > 250) { console.log(label, 'STUCK idle'); await show(label); return false; }
        await sleep(90);
      } else { idle = 0; await sleep(60); }
    }
    for (let i = 0; i < 40; i++) {
      const h = await info(host), g = await info(guest);
      if (h.panel && g.panel) break;
      await sleep(300);
    }
    const h = await info(host), g = await info(guest);
    const nums = t => (t.match(/\d+\/\d+/g) || []).join(' ');
    const mirror = (h.ovName === 'You win!' && g.ovName === 'Rival wins')
      || (g.ovName === 'You win!' && h.ovName === 'Rival wins');
    const winnerHome = /2\/2/.test(h.hudHome);
    const ok = h.panel && g.panel && mirror && winnerHome
      && nums(h.hudHome) === nums(g.hudHome);
    console.log(label, 'over rolls', rolls, 'movesClicked', moves,
      'hostPanel', h.ovName, 'guestPanel', g.ovName, 'hudHome', h.hudHome, 'ok', ok);
    await show(label + ' over');
    return ok;
  }
  let ok1 = joinOk && await fullMatch('m1');
  console.log('match1 ok', ok1);

  let ok2 = false;
  if (ok1) {
    await guest.click('#ov-primary');
    await sleep(800);
    await host.click('#ov-primary');
    let started = false;
    for (let i = 0; i < 80 && !started; i++) {
      const h = await info(host), g = await info(guest);
      started = !h.panel && !g.panel
        && /your turn/.test(g.hudTurn) && /●/.test(g.hudTurn) && !g.rollDisabled
        && /Rival to play/.test(h.hudTurn)
        && /0\/2/.test(g.hudHome) && !/2\/2/.test(g.hudHome)
        && /Your turn/.test(g.result);
      if (!started) await sleep(250);
    }
    await show('rematch');
    console.log('rematch started guest red first:', started);
    if (started) {
      ok2 = await fullMatch('m2');
      console.log('match2 ok', ok2);
    }
  }
  console.log('--- ERROR LOGS (' + logs.length + ') ---');
  logs.slice(0, 15).forEach(l => console.log(l));
  await browser.close(); server.close();
  process.exit(logs.length || !ok1 || !ok2 ? 2 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e.message); logs.slice(0, 15).forEach(l => console.log(l)); process.exit(1); });
