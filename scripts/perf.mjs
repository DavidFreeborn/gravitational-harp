import { chromium } from 'playwright-core';
import { serveDist, chrome } from './serve.mjs';
const { server, base: SERVED } = serveDist();
const b = await chromium.launch({ executablePath: chrome(), args: ['--autoplay-policy=no-user-gesture-required'] });
const cases = [[1440, 900, 'greensleeves', false], [1440, 900, 'bach-prelude', false], [390, 844, 'greensleeves', false], [1440, 900, 'laplace', false], [1440, 900, 'inspiral', false],
  [1440, 900, 'shchedryk', false], [1440, 900, 'shchedryk', true], [1440, 900, 'jingle-bells', true], [390, 844, 'jingle-bells', true]];
for (const [vw, vh, id, festive] of cases) {
  const ctx = await b.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: vw < 500 ? 3 : 2 });
  const pg = await ctx.newPage();
  await pg.goto(SERVED + '#piece=' + id);
  await pg.waitForFunction(() => window.harp && harp.doc);
  const staticMs = await pg.evaluate((f) => {
    const v = harp.harpView; v.setFestive(f);
    const t0 = performance.now(); for (let i = 0; i < 10; i++) v._drawStatic(); return (performance.now() - t0) / 10;
  }, festive);
  await pg.click('#play');
  await pg.waitForTimeout(500);
  const r = await pg.evaluate(() => new Promise((res) => {
    const v = harp.harpView; const orig = v.draw.bind(v); const times = [];
    v.draw = (u) => { const t0 = performance.now(); orig(u); times.push(performance.now() - t0); };
    const frames = []; let last = performance.now();
    const tick = (t) => { frames.push(t - last); last = t; if (frames.length < 240) requestAnimationFrame(tick); else { v.draw = orig; times.sort((a, b) => a - b); frames.sort((a, b) => a - b); res({ drawMedian: times[times.length >> 1], draw95: times[Math.floor(times.length * 0.95)], frameMedian: frames[frames.length >> 1], frame95: frames[Math.floor(frames.length * 0.95)], voices: harp.engine.scheduled.length, cache: harp.engine.cache.size }); } };
    requestAnimationFrame(tick);
  }));
  console.log(id.padEnd(13), festive ? 'decorated' : 'plain    ', `${vw}x${vh}@${vw < 500 ? 3 : 2}x`, `static redraw ${staticMs.toFixed(1)} ms; draw median ${r.drawMedian.toFixed(2)} ms, 95% ${r.draw95.toFixed(2)} ms; frame interval median ${r.frameMedian.toFixed(1)} ms, 95% ${r.frame95.toFixed(1)} ms; sources ${r.voices}, cached sounds ${r.cache}`);
  await ctx.close();
}
await b.close();
server.close();
