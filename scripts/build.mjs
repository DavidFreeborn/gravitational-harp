// Build the static release in dist/: bundle, inline styles, prerender equations.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import katex from 'katex';

const root = new URL('..', import.meta.url).pathname;
const dist = root + 'dist/';
mkdirSync(dist + 'katex/fonts', { recursive: true });

// 1. the compiler as a self-contained worker script
const worker = await build({
  entryPoints: [root + 'src/compile/worker.js'], bundle: true, minify: true, format: 'iife', target: ['es2020'],
  write: false, legalComments: 'none',
});
const workerSource = worker.outputFiles[0].text;

// 2. presets compiled ahead of time (the compiler is deterministic)
const { compileScore } = await import(root + 'src/compile/compiler.js');
const { parseABC } = await import(root + 'src/music/abc.js');
const { SCORES } = await import(root + 'src/presets/scores.js');
const precompiled = {};
for (const p of SCORES) {
  const score = parseABC(p.abc);
  const { doc, report } = compileScore(score, { tuning: { system: 'equal', a4: 440, tonic: score.key.tonic } });
  if (!report.verification.ok || report.failures.length) throw new Error('preset failed verification: ' + p.id);
  delete doc.report.ms;  // wall-clock compile time; dropped so builds are reproducible
  precompiled[p.id] = doc;
}

// 3. the application
await build({
  entryPoints: [root + 'src/main.js'], bundle: true, minify: !process.env.DEV, format: 'iife', target: ['es2020'],
  outfile: dist + 'app.js', legalComments: 'none', sourcemap: process.env.DEV ? 'inline' : false,
  define: { __COMPILER_WORKER__: JSON.stringify(workerSource), __PRESETS__: JSON.stringify(precompiled) },
});

// Methodology: render \( \) and \[ \] with KaTeX at build time
let method = readFileSync(root + 'src/methodology.html', 'utf8');
const render = (tex, display) => katex.renderToString(tex, { displayMode: display, throwOnError: true, output: 'htmlAndMathml', strict: 'error' });
method = method.replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => render(t.trim(), true));
method = method.replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => render(t.trim(), false));

const font = readFileSync(root + 'scripts/ebgaramond_fontface.css', 'utf8').trim();
const shell = readFileSync(root + 'scripts/tool-shell.css', 'utf8').trim();
const tool = readFileSync(root + 'src/styles.css', 'utf8').trim();
const js = readFileSync(dist + 'app.js');
const version = createHash('sha256').update(js).digest('hex').slice(0, 10);
let html = readFileSync(root + 'src/index.template.html', 'utf8');
html = html.replace('/*SHELL*/', `${font}\n${shell}\n${tool}\n`);
html = html.replace('<!--METHODOLOGY-->', method);
html = html.replace('/*VERSION*/', version);
writeFileSync(dist + 'index.html', html);

// KaTeX stylesheet with woff2 fonts only
const kdir = root + 'node_modules/katex/dist/';
let kcss = readFileSync(kdir + 'katex.min.css', 'utf8');
kcss = kcss.replace(/,url\(fonts\/[^)]+\.woff\) format\("woff"\)/g, '').replace(/,url\(fonts\/[^)]+\.ttf\) format\("truetype"\)/g, '');
writeFileSync(dist + 'katex/katex.min.css', kcss);
const used = new Set([...kcss.matchAll(/fonts\/([^)]+\.woff2)/g)].map((m) => m[1]));
for (const f of readdirSync(kdir + 'fonts')) if (used.has(f)) copyFileSync(kdir + 'fonts/' + f, dist + 'katex/fonts/' + f);
copyFileSync(root + 'node_modules/katex/LICENSE', dist + 'katex/LICENSE');
if (!existsSync(dist + 'EB-GARAMOND-OFL.txt')) throw new Error('missing font licence');

// Preview variant for hosts that only allow a page's own files plus Google
// Fonts: EB Garamond from Google, equations as native MathML (no KaTeX files).
if (process.env.PREVIEW) {
  const out = root + 'preview/';
  mkdirSync(out, { recursive: true });
  let m = readFileSync(root + 'src/methodology.html', 'utf8');
  const ml = (tex, display) => katex.renderToString(tex, { displayMode: display, throwOnError: true, output: 'mathml', strict: 'error' });
  m = m.replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => ml(t.trim(), true)).replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => ml(t.trim(), false));
  let p = readFileSync(root + 'src/index.template.html', 'utf8');
  p = p.replace('<link rel="stylesheet" href="./katex/katex.min.css">', '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=EB+Garamond:wght@400..800&display=swap">');
  p = p.replace('/*SHELL*/', `${shell}\n${tool}\nmath{font-size:1.05em}math[display=block]{margin:.6em 0;overflow-x:auto}\n`);
  p = p.replace('<!--METHODOLOGY-->', m).replace('/*VERSION*/', version);
  writeFileSync(out + 'index.html', p);
  copyFileSync(dist + 'app.js', out + 'app.js');
  console.log('preview written to preview/');
}

const size = (f) => readFileSync(dist + f).length;
console.log(`built ${version}: index.html ${(size('index.html') / 1024).toFixed(0)} KB, app.js ${(size('app.js') / 1024).toFixed(0)} KB`);
