// Accessibility audit with axe-core: node scripts/a11y.mjs (expects dist/ served on :8765 or BASE)
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { serveDist, chrome } from './serve.mjs';
const { server, base: SERVED } = serveDist();
const BASE = process.env.BASE || SERVED;
const axe = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const b = await chromium.launch({ executablePath: chrome() });
let total = 0;
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const pg = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  await pg.goto(BASE);
  await pg.waitForFunction(() => window.harp && harp.doc);
  for (const state of ['harp', 'harp+settings+inspector', 'score']) {
    if (state === 'harp+settings+inspector') {
      await pg.click('#settings > summary');
      await pg.click('#help > summary');
      await pg.evaluate(() => harp.select({ type: 'string', id: harp.doc.strings[2].id }));
    }
    if (state === 'score') await pg.click('#tab-score');
    await pg.addScriptTag({ content: axe });
    const res = await pg.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] })).violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, target: v.nodes.slice(0, 3).map((x) => x.target.join(' ')) })));
    total += res.length;
    console.log(`${w}x${h} ${state}: ${res.length ? res.map((r) => `\n   ${r.impact} ${r.id} (${r.n}): ${r.help} -> ${r.target.join(' | ')}`).join('') : 'no violations'}`);
  }
}
await b.close();
server.close();
process.exit(total ? 1 : 0);
