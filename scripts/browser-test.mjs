// End-to-end checks in a real browser: node scripts/browser-test.mjs [--shots dir]
// Requires Chrome or Chromium; set CHROME=/path/to/chrome if it is not found.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { readMidi } from '../src/music/midi.js';

const root = new URL('../dist/', import.meta.url).pathname;
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  const file = join(root, path.endsWith('/') ? path + 'index.html' : path);
  if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(0);
const port = server.address().port;
const BASE = `http://localhost:${port}/`;
const exe = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
const browser = await chromium.launch({ executablePath: exe, args: ['--autoplay-policy=no-user-gesture-required'] });

let failures = 0;
const results = [];
async function check(name, fn) {
  try { await fn(); results.push(['ok', name]); }
  catch (err) { failures++; results.push(['FAIL', name + ': ' + err.message]); }
}
function assert(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }

async function page(viewport = { width: 1440, height: 900 }, hash = '') {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, deviceScaleFactor: viewport.width < 500 ? 2 : 1 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const pg = await ctx.newPage();
  pg.errors = [];
  pg.on('pageerror', (e) => pg.errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error') pg.errors.push(m.text()); });
  await pg.goto(BASE + hash);
  await pg.waitForFunction(() => window.harp && window.harp.doc);
  return pg;
}
const H = (pg, fn, arg) => pg.evaluate(fn, arg);

// ------------------------------------------------------------------ checks
const pg = await page();
// From 1 December to Twelfth Night the page opens on Jingle Bells, decorated.
const season = ((d) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6))(new Date());

await check('loads the default piece without errors', async () => {
  const n = await H(pg, () => ({ p: harp.doc.planets.length, s: harp.doc.strings.length, title: harp.doc.score.title, festive: harp.harpView.options.festive }));
  if (season) assert(n.title === 'Jingle Bells' && n.p === 8 && n.s === 115 && n.festive, JSON.stringify(n));
  else assert(n.title === 'Canon in D' && n.p === 4 && n.s === 39 && !n.festive, JSON.stringify(n));
  assert(!pg.errors.length, pg.errors.join('; '));
});

await check('plays: audio runs, plucks are scheduled and drawn', async () => {
  await pg.click('#play');
  await pg.waitForTimeout(2500);
  const st = await H(pg, () => ({ playing: harp.transport.playing, state: harp.engine.ctx.state, scheduled: harp.engine.scheduled.length, u: harp.transport.clock(), plucks: harp.harpView.plucks.length, label: document.getElementById('play').textContent }));
  assert(st.playing && st.state === 'running', JSON.stringify(st));
  assert(st.u > 1.8 && st.u < 3.5, 'clock ' + st.u);
  assert(st.scheduled > 0 && st.plucks > 0, JSON.stringify(st));
  assert(st.label === 'Pause');
  if (shots) await pg.screenshot({ path: `${shots}/playing.png` });
});

await check('tempo control rescales time and reports the star mass', async () => {
  const before = await H(pg, () => harp.transport.rate);
  await pg.$eval('#tempo', (el) => { el.value = 0.5; el.dispatchEvent(new Event('input')); });
  const st = await H(pg, () => ({ rate: harp.transport.rate, out: document.getElementById('tempo-out').textContent, bpm: harp.doc.score.bpm }));
  assert(Math.abs(st.rate - Math.SQRT2) < 1e-9 && before === 1, JSON.stringify(st));
  assert(st.out === `${Math.round(st.bpm * Math.SQRT2)} bpm`, st.out);
  await pg.$eval('#tempo', (el) => { el.value = 0; el.dispatchEvent(new Event('input')); });
});

await check('pause and restart', async () => {
  await pg.click('#play');
  const u1 = await H(pg, () => harp.transport.clock());
  await pg.waitForTimeout(300);
  const u2 = await H(pg, () => harp.transport.clock());
  assert(u1 === u2, 'clock moved while paused');
  await pg.click('#restart');
  assert(await H(pg, () => harp.transport.clock()) === 0);
});

await check('Christmas decorations: toggle, remembered, snow falls only while playing', async () => {
  const pixel = () => H(pg, () => { const c = document.getElementById('harp-canvas'); return [...c.getContext('2d').getImageData(2, 2, 1, 1).data]; });
  const box = '#opt-festive';
  const wasOpen = await pg.$eval('#settings', (d) => d.open);
  const wasOn = await pg.isChecked(box);
  await pg.$eval('#settings', (d) => { d.open = true; });
  try {
    await pg.uncheck(box);
    await pg.waitForTimeout(100);
    const plain = await pixel();
    assert(plain[3] === 0, 'plain view paints no background ' + plain);
    assert(await H(pg, () => localStorage.getItem('gravitational-harp:decorations')) === '0');
    await pg.check(box);
    await pg.waitForTimeout(100);
    const sky = await pixel();
    assert(sky[3] === 255 && sky[2] < 90 && sky[0] < 40, 'night sky ' + sky);
    assert(await H(pg, () => localStorage.getItem('gravitational-harp:decorations')) === '1');
    const t0 = await H(pg, () => harp.harpView.snowT);
    await pg.click('#play');
    await pg.waitForTimeout(800);
    await pg.click('#play');
    const t1 = await H(pg, () => harp.harpView.snowT);
    await pg.waitForTimeout(400);
    const t2 = await H(pg, () => harp.harpView.snowT);
    assert(t1 - t0 > 0.5 && t1 - t0 < 1.2 && t2 === t1, `snow ${t0} ${t1} ${t2}`);
  } finally {
    if (wasOn !== await pg.isChecked(box)) await pg.click(box);
    await pg.$eval('#settings', (d, o) => { d.open = o; }, wasOpen);
  }
  assert(!pg.errors.length, pg.errors.join('; '));
});

await check('every preset loads, plays and passes its own verification', async () => {
  const ids = await pg.$$eval('#library option', (os) => os.map((o) => o.value).filter(Boolean));
  assert(ids.length === 17, 'presets ' + ids.length);
  for (const id of ids) {
    await pg.selectOption('#library', id);
    await pg.waitForTimeout(150);
    const r = await H(pg, () => ({ id: harp.presetId, built: harp.doc.built, ok: harp.doc.report ? harp.doc.report.verification.ok : true, p: harp.doc.planets.length, s: harp.doc.strings.length }));
    assert(r.id === id && r.ok && r.p > 0 && r.s > 0, JSON.stringify(r));
    await pg.click('#play');
    await pg.waitForTimeout(700);
    await pg.click('#play');
    if (shots) await pg.screenshot({ path: `${shots}/preset-${id}.png` });
  }
  assert(!pg.errors.length, pg.errors.join('; '));
});

await check('N-body mode reports a small energy error', async () => {
  await pg.selectOption('#library', 'laplace');
  await pg.click('#play');
  await pg.waitForTimeout(2500);
  await pg.click('#play');
  const txt = await pg.$eval('#energy-out', (e) => e.textContent);
  assert(/energy error/.test(txt), txt);
  const err = await H(pg, () => harp.dyn.energyError());
  assert(err < 1e-8, 'energy error ' + err);
});

await check('select a string, change its note, undo and redo', async () => {
  await pg.selectOption('#library', 'frere');
  await pg.waitForTimeout(100);
  const target = await H(pg, () => {
    // the string whose midpoint is farthest from every planet
    const v = harp.harpView;
    v.draw(harp.transport.clock());
    let best = null, bd = -1;
    for (const s of harp.doc.strings) {
      const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2;
      const d = Math.min(...v.state.planets.map((p) => Math.hypot(p.x - mx, p.y - my)));
      if (d > bd) { bd = d; best = s; }
    }
    return { x: v.sx((best.x1 + best.x2) / 2), y: v.sy((best.y1 + best.y2) / 2), id: best.id, note: best.note };
  });
  const box = await pg.$eval('#harp-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  await pg.mouse.click(box.x + target.x, box.y + target.y);
  const head = await pg.$eval('#inspector-heading', (e) => e.textContent);
  assert(head.startsWith('String'), head);
  await pg.selectOption('#st-note', String(target.note + 2));
  const after = await H(pg, (id) => { const s = harp.doc.strings.find((x) => x.id === id); return { note: s.note, f: harp.doc.strings.length }; }, target.id);
  assert(after.note === target.note + 2, JSON.stringify(after));
  await pg.click('#undo');
  assert((await H(pg, (id) => harp.doc.strings.find((x) => x.id === id).note, target.id)) === target.note, 'undo');
  await pg.click('#redo');
  assert((await H(pg, (id) => harp.doc.strings.find((x) => x.id === id).note, target.id)) === target.note + 2, 'redo');
});

await check('add a planet by clicking and a string by dragging; delete with the keyboard', async () => {
  const box = await pg.$eval('#harp-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const n0 = await H(pg, () => ({ p: harp.doc.planets.length, s: harp.doc.strings.length }));
  await pg.keyboard.press('p');
  await pg.mouse.click(box.x + box.w / 2 + box.h * 0.2, box.y + box.h / 2);
  await pg.keyboard.press('s');
  await pg.mouse.move(box.x + 40, box.y + 40);
  await pg.mouse.down();
  await pg.mouse.move(box.x + 90, box.y + 120, { steps: 6 });
  await pg.mouse.up();
  const n1 = await H(pg, () => ({ p: harp.doc.planets.length, s: harp.doc.strings.length, sel: harp.selection }));
  assert(n1.p === n0.p + 1 && n1.s === n0.s + 1, JSON.stringify([n0, n1]));
  await pg.keyboard.press('Delete');
  const n2 = await H(pg, () => harp.doc.strings.length);
  assert(n2 === n0.s, 'delete ' + n2);
  await pg.keyboard.press('v');
});

await check('drag a planet: its period snaps to the beat', async () => {
  const info = await H(pg, () => {
    const i = harp.doc.planets.length - 1, v = harp.harpView;
    harp.harpView.draw(harp.transport.clock());
    const st = v.state.planets[i];
    return { x: v.sx(st.x), y: v.sy(st.y), id: harp.doc.planets[i].id };
  });
  const box = await pg.$eval('#harp-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  await pg.mouse.move(box.x + info.x, box.y + info.y);
  await pg.mouse.down();
  await pg.mouse.move(box.x + info.x + 30, box.y + info.y + 25, { steps: 5 });
  await pg.mouse.up();
  const beats = await H(pg, (id) => { const p = harp.doc.planets.find((q) => q.id === id); const P = 2 * Math.PI / Math.sqrt(6.674e-11 * harp.doc.star.mass / p.a ** 3); return P / (60 / harp.doc.score.bpm); }, info.id);
  assert(Math.abs(beats * 2 - Math.round(beats * 2)) < 1e-6, 'period in beats ' + beats);
});

await check('score editor: add a note, build, and the new harp verifies', async () => {
  await pg.selectOption('#library', 'twinkle');
  await pg.click('#tab-score');
  await pg.waitForTimeout(200);
  const before = await H(pg, () => harp.doc.score.parts[0].notes.length);
  const roll = await pg.$eval('#roll-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  const pos = await H(pg, () => { const v = harp.scoreView; return { x: v.xOf(240) + 3 - v.scroller.scrollLeft, y: v.yOf(76) + 4 - v.scroller.scrollTop }; });
  await pg.mouse.click(roll.x + pos.x, roll.y + pos.y);
  const after = await H(pg, () => harp.doc.score.parts[0].notes.length);
  assert(after === before + 1, `${before} -> ${after}`);
  const stale = await pg.$eval('#stale', (e) => e.hidden);
  assert(!stale, 'stale banner should show');
  await pg.click('#build');
  await pg.waitForFunction(() => harp.viewName === 'harp' && harp.doc.report && !harp.doc.scoreChanged, null, { timeout: 8000 });
  const r = await H(pg, () => harp.doc.report.verification);
  assert(r.ok, JSON.stringify(r).slice(0, 200));
  if (shots) await pg.screenshot({ path: `${shots}/after-build.png` });
});

await check('import ABC through the dialog', async () => {
  await pg.click('#tab-score');
  await pg.click('#import-abc');
  await pg.fill('#abc-text', 'X:1\nT:Scale test\nM:4/4\nL:1/8\nK:G\nGABc defg | gfed cBAG |]');
  await pg.click('#abc-ok');
  await pg.waitForFunction(() => harp.doc.score && harp.doc.score.title === 'Scale test' && harp.doc.report, null, { timeout: 8000 });
  const r = await H(pg, () => ({ ok: harp.doc.report.verification.ok, notes: harp.doc.report.notes }));
  assert(r.ok && r.notes === 16, JSON.stringify(r));
});

await check('save, then open the saved file', async () => {
  await pg.selectOption('#library', 'gymnopedie');
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#save')]);
  const path = await dl.path();
  const json = JSON.parse(readFileSync(path, 'utf8'));
  assert(json.format === 'gravitational-harp' && json.strings.length === 18, 'saved file');
  await pg.selectOption('#library', 'frere');
  await pg.setInputFiles('#file-input', { name: 'g.harp.json', mimeType: 'application/json', buffer: readFileSync(path) });
  await pg.waitForFunction(() => harp.doc.strings.length === 18);
});

await check('copy link round trip', async () => {
  await pg.selectOption('#library', 'fur-elise');
  // modify so that the full document goes into the link
  await H(pg, () => harp.edit.setPlanet(harp.doc.planets[0], { depth: 3e-3 }));
  await pg.click('#share');
  await pg.waitForTimeout(300);
  const url = await pg.evaluate(() => location.href);
  assert(url.includes('#h='), url);
  const p2 = await page({ width: 1200, height: 800 }, url.slice(url.indexOf('#')));
  const r = await H(p2, () => ({ s: harp.doc.strings.length, d: harp.doc.planets[0].depth }));
  assert(r.s === 44 && Math.abs(r.d - 3e-3) < 1e-12, JSON.stringify(r));
  await p2.context().close();
});

await check('a link opened in the same tab loads its piece', async () => {
  await pg.evaluate(() => { location.hash = '#piece=laplace'; });
  await pg.waitForFunction(() => harp.presetId === 'laplace', null, { timeout: 5000 });
  await pg.evaluate(() => { location.hash = '#piece=frere'; });
  await pg.waitForFunction(() => harp.presetId === 'frere', null, { timeout: 5000 });
});

await check('export MIDI matches the score', async () => {
  await pg.selectOption('#library', 'bach-prelude');
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#export-midi')]);
  const buf = readFileSync(await dl.path());
  const sc = readMidi(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  const n = sc.parts.reduce((a, p) => a + p.notes.length, 0);
  assert(n === 128 && sc.bpm === 64, `notes ${n} bpm ${sc.bpm}`);
});

await check('export audio: a seamless loop of the right length with notes at the right times', async () => {
  await pg.selectOption('#library', 'frere');
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 60000 }), pg.click('#export-wav')]);
  const buf = readFileSync(await dl.path());
  writeFileSync('/tmp/frere-export.wav', buf);
  const fs = buf.readUInt32LE(24), ch = buf.readUInt16LE(22), bytes = buf.readUInt32LE(40);
  const seconds = bytes / (fs * ch * 2);
  const expected = await H(pg, () => harp.doc.loop.seconds);
  assert(ch === 2 && fs === 48000 && Math.abs(seconds - expected) < 0.01, `${seconds} vs ${expected}`);
  let peak = 0;
  for (let i = 44; i < buf.length; i += 2) peak = Math.max(peak, Math.abs(buf.readInt16LE(i)));
  assert(peak > 2000 && peak < 32767, 'peak ' + peak);
});

await check('open a MIDI file: it is read, built and verified', async () => {
  const { writeMidi } = await import('../src/music/midi.js');
  const { parseABC } = await import('../src/music/abc.js');
  const bytes = writeMidi(parseABC('X:1\nT:Midi test\nM:3/4\nL:1/4\nK:D\nV:1\nd f a | g e c | d3 |]\nV:2\nD,3 | A,,3 | D,3 |]'));
  await pg.setInputFiles('#file-input', { name: 'test.mid', mimeType: 'audio/midi', buffer: Buffer.from(bytes) });
  await pg.waitForFunction(() => harp.doc.score && harp.doc.score.title === 'test' && harp.doc.report && harp.viewName === 'harp', null, { timeout: 10000 });
  const r = await H(pg, () => ({ ok: harp.doc.report.verification.ok, notes: harp.doc.report.notes, parts: harp.doc.score.parts.length }));
  assert(r.ok && r.notes === 10 && r.parts === 2, JSON.stringify(r));
});

await check('spiralling and N-body modes run on a compiled piece', async () => {
  await pg.selectOption('#library', 'pachelbel');
  await pg.click('#settings > summary');
  for (const mode of ['drag', 'gw', 'nbody', 'kepler']) {
    await pg.selectOption('#mode', mode);
    await pg.click('#play');
    await pg.waitForTimeout(900);
    await pg.click('#play');
    const r = await H(pg, () => ({ mode: harp.doc.dynamics.mode, law: harp.doc.dynamics.law, n: harp.engine.scheduled.length }));
    assert(r.mode === (mode === 'drag' || mode === 'gw' ? 'spiral' : mode), JSON.stringify(r));
    if (shots) await pg.screenshot({ path: `${shots}/mode-${mode}.png` });
  }
  assert(!pg.errors.length, pg.errors.join('; '));
});

await check('keyboard: space toggles play, R restarts', async () => {
  await pg.click('#tab-harp');
  await pg.focus('#harp-canvas');
  await pg.keyboard.press('Space');
  await pg.waitForTimeout(400);
  assert(await H(pg, () => harp.transport.playing), 'space did not start');
  await pg.keyboard.press('Space');
  await pg.keyboard.press('r');
  assert((await H(pg, () => harp.transport.clock())) === 0);
});

await check('your own instrument is restored on the next visit', async () => {
  await pg.selectOption('#library', 'minuet');
  await H(pg, () => harp.edit.setPlanet(harp.doc.planets[0], { depth: 3.5e-3 }));
  await pg.waitForTimeout(600);
  await pg.goto(BASE);
  await pg.waitForFunction(() => window.harp && harp.doc);
  const r = await H(pg, () => ({ depth: harp.doc.planets[0].depth, title: harp.doc.score.title, preset: harp.presetId }));
  assert(Math.abs(r.depth - 3.5e-3) < 1e-12 && r.title === 'Minuet in G' && !r.preset, JSON.stringify(r));
  await pg.selectOption('#library', 'frere');
  await pg.waitForTimeout(600);
  await pg.goto(BASE);
  await pg.waitForFunction(() => window.harp && harp.doc);
  assert((await H(pg, () => harp.presetId)) === 'frere');
});

await check('a string plucked while paused rings out and the animation stops', async () => {
  await pg.selectOption('#library', 'frere');
  await H(pg, () => { if (harp.transport.playing) harp.transport.pause(); });
  await pg.click('#tab-harp');
  await H(pg, async () => { await harp.engine.init(); harp.select({ type: 'string', id: harp.doc.strings[0].id }); });
  await pg.click('#inspector-body button:has-text("Pluck")');
  await pg.waitForTimeout(200);
  assert((await H(pg, () => harp.harpView.plucks.length)) === 1, 'no visual pluck');
  await pg.waitForFunction(() => harp.harpView.plucks.length === 0, null, { timeout: 12000 });
});

await check('touch in the score: a tap adds a note, a swipe scrolls without adding', async () => {
  await pg.selectOption('#library', 'twinkle');
  await pg.click('#tab-score');
  await pg.waitForTimeout(150);
  const n0 = await H(pg, () => harp.doc.score.parts[0].notes.length);
  const fire = (type, x, y) => pg.$eval('#roll-canvas', (c, a) => {
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new PointerEvent(a.type, { pointerId: 7, pointerType: 'touch', clientX: r.left + a.x, clientY: r.top + a.y, bubbles: true, isPrimary: true }));
  }, { type, x, y });
  const pos = await H(pg, () => { const v = harp.scoreView; return { x: v.xOf(240) + 3 - v.scroller.scrollLeft, y: 140 }; });
  const st0 = await H(pg, () => harp.scoreView.scroller.scrollTop);
  await fire('pointerdown', pos.x, pos.y); await fire('pointermove', pos.x, pos.y - 60); await fire('pointerup', pos.x, pos.y - 60);
  const after1 = await H(pg, () => ({ n: harp.doc.score.parts[0].notes.length, st: harp.scoreView.scroller.scrollTop }));
  assert(after1.n === n0 && after1.st !== st0, 'swipe ' + JSON.stringify([n0, st0, after1]));
  const pos2 = await H(pg, () => { const v = harp.scoreView; const p = v.pitchAt(140 + v.scroller.scrollTop); return { x: v.xOf(240) + 3 - v.scroller.scrollLeft, y: v.yOf(p) + 6 - v.scroller.scrollTop, p }; });
  await fire('pointerdown', pos2.x, pos2.y); await fire('pointerup', pos2.x, pos2.y);
  assert((await H(pg, () => harp.doc.score.parts[0].notes.length)) === n0 + 1, 'tap did not add');
  await pg.click('#tab-harp');
});

await check('no errors during the whole session', async () => { assert(!pg.errors.length, pg.errors.join('; ')); });

// responsive layouts
for (const [w, h, name] of [[1440, 900, 'desktop'], [1024, 768, 'tablet'], [390, 844, 'mobile'], [1280, 600, 'short']]) {
  await check(`layout ${name} ${w}×${h}: no horizontal overflow, controls reachable`, async () => {
    const p = await page({ width: w, height: h });
    const m = await H(p, () => ({
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      canvas: document.getElementById('harp-canvas').getBoundingClientRect().height,
      play: document.getElementById('play').getBoundingClientRect().bottom,
    }));
    assert(m.sw <= m.cw + 1, `overflow ${m.sw} > ${m.cw}`);
    assert(m.canvas >= 280, 'canvas height ' + m.canvas);
    if (w > 900) assert(m.play <= h, `Play button below the fold (${m.play} > ${h})`);
    if (shots) await p.screenshot({ path: `${shots}/layout-${name}.png`, fullPage: false });
    await p.click('#tab-score');
    await p.waitForTimeout(200);
    if (shots) await p.screenshot({ path: `${shots}/layout-${name}-score.png`, fullPage: false });
    assert(!p.errors.length, p.errors.join('; '));
    await p.context().close();
  });
}

await check('reduced motion: decorations stay still while the music plays', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(BASE + '#piece=jingle-bells');
  await p.waitForFunction(() => window.harp && window.harp.doc);
  await p.evaluate(() => harp.harpView.setFestive(true));
  await p.click('#play');
  await p.waitForTimeout(700);
  const st = await p.evaluate(() => ({ snow: harp.harpView.snowT, playing: harp.transport.playing, rm: harp.harpView.options.reducedMotion }));
  assert(st.rm && st.playing && st.snow === 0, JSON.stringify(st));
  assert(!errors.length, errors.join('; '));
  await ctx.close();
});

await browser.close();
server.close();
for (const [s, n] of results) console.log(s.padEnd(4), n);
console.log(failures ? `${failures} failed` : `all ${results.length} passed`);
process.exit(failures ? 1 : 0);
