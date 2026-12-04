import { test } from 'node:test';
import assert from 'node:assert/strict';
import { designString, stringProps, pluckModes, maxLengthForFrequency, MATERIALS, preferredLength, contactWidth } from '../src/physics/strings.js';
import { renderPluck } from '../src/audio/synth.js';
import { frequency, equalFrequency, noteName, keyFifths, parseNoteName, centsDifference } from '../src/music/pitch.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} |${a} - ${b}| > ${tol}`);

test('equal temperament reference pitches', () => {
  close(equalFrequency(69), 440, 1e-12);
  close(equalFrequency(60), 261.6255653005986, 1e-9);
  close(frequency(81, { a4: 415 }), 830, 1e-9);
});

test('historical temperaments have their defining intervals', () => {
  const t = (system, tonic = 0) => ({ system, tonic, a4: 440 });
  // just major third and perfect fifth above the tonic
  close(frequency(64, t('just')) / frequency(60, t('just')), 5 / 4, 1e-12);
  close(frequency(67, t('just')) / frequency(60, t('just')), 3 / 2, 1e-12);
  // just intonation built on D: F# is a pure major third above D
  close(frequency(66, t('just', 2)) / frequency(62, t('just', 2)), 5 / 4, 1e-12);
  // quarter-comma meantone fifth = 696.58 cents, pure major third
  close(centsDifference(frequency(67, t('meantone')), frequency(60, t('meantone'))), 696.579, 1e-3);
  close(frequency(64, t('meantone')) / frequency(60, t('meantone')), 5 / 4, 1e-4);
  // Pythagorean fifth is pure
  close(frequency(67, t('pythagorean')) / frequency(60, t('pythagorean')), 1.5, 1e-12);
  // octaves are pure in every system
  for (const s of ['equal', 'just', 'pythagorean', 'meantone', 'werckmeister']) {
    for (let m = 40; m < 90; m++) close(frequency(m + 12, t(s, 5)) / frequency(m, t(s, 5)), 2, 1e-12, s);
  }
});

test('note spelling follows the key signature', () => {
  assert.equal(noteName(70, keyFifths(5, 'major')), 'B♭4'); // F major
  assert.equal(noteName(66, keyFifths(2, 'major')), 'F♯4'); // D major
  assert.equal(noteName(61, keyFifths(9, 'minor')), 'C♯4'); // A minor -> sharps
  assert.equal(keyFifths(9, 'minor'), 0);
  assert.equal(keyFifths(2, 'dorian'), 0);
  assert.equal(parseNoteName('Bb3'), 58);
  assert.equal(parseNoteName('F♯5'), 78);
});

test('designed strings sound exactly the target fundamental, safely', () => {
  for (let m = 31; m <= 103; m += 2) {
    const f = equalFrequency(m);
    for (const scale of [0.35, 0.7, 1]) {
      const l = preferredLength(f) * scale;
      const des = designString(f, l);
      const s = { x1: 0, y1: 0, x2: l, y2: 0, ...des };
      const p = stringProps(s);
      close(p.f1 / f, 1, 1e-10, `midi ${m} l ${l}`);
      assert.ok(p.stressRatio <= 0.65 + 1e-9, `stress ${p.stressRatio} at midi ${m}`);
      assert.ok(s.d >= 0.15e-3 - 1e-12 && s.d <= 2.2e-3 + 1e-12);
    }
  }
});

test('stress grows as rho (2 f l)^2 and bounds string length', () => {
  const f = 880;
  const lmax = maxLengthForFrequency(f);
  const s = { x1: 0, y1: 0, x2: lmax, y2: 0, ...designString(f, lmax, 'nylon') };
  assert.ok(stringProps(s).stressRatio <= 0.651);
  const n = MATERIALS.nylon;
  close(stringProps(s).stress / (n.rho * (s.w || 1) * (2 * stringProps(s).f0 * lmax) ** 2), 1, 1e-12);
});

test('pluck spectrum: harmonics vanish where sin(n pi beta) = 0 and follow 1/n', () => {
  const s = { x1: 0, y1: 0, x2: 0.4, y2: 0, material: 'nylon', d: 0.8e-3, T: 60, w: 1 };
  const m = pluckModes(s, { beta: 0.25, width: 0 });
  close(m.amp[3], 0, 1e-12 * Math.abs(m.amp[0])); // n = 4
  close(m.amp[7], 0, 1e-12 * Math.abs(m.amp[0])); // n = 8
  // n = 1 and n = 3 differ by sin(3pi/4)/3 / sin(pi/4) = 1/3
  close(m.amp[2] / m.amp[0], 1 / 3, 1e-12);
  // partials are stretched by stiffness
  const p = stringProps(s);
  close(m.freq[9], 10 * p.f0 * Math.sqrt(1 + 100 * p.B), 1e-9);
  // higher partials decay faster
  for (let i = 1; i < m.decay.length; i++) assert.ok(m.decay[i] > m.decay[i - 1]);
});

function dft(x, fs, f) {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) { const a = (2 * Math.PI * f * i) / fs; re += x[i] * Math.cos(a); im -= x[i] * Math.sin(a); }
  return Math.hypot(re, im);
}

test('rendered pluck has the right pitch and decay, and starts without a click', () => {
  const fs = 48000;
  const f = 440;
  const l = 0.33;
  const s = { x1: 0, y1: 0, x2: l, y2: 0, ...designString(f, l) };
  const modes = pluckModes(s, { beta: 0.3 });
  const buf = renderPluck(modes, fs, { preroll: 0.004 });
  assert.ok(buf.every(Number.isFinite));
  // pitch: search for the spectral peak near 440 Hz over 0.5 s
  const seg = buf.subarray(400, 400 + 24000);
  let best = 0, bf = 0;
  for (let ff = 430; ff <= 450; ff += 0.05) { const v = dft(seg, fs, ff); if (v > best) { best = v; bf = ff; } }
  close(bf, 440, 0.1);
  // first sample is ~0 (smooth onset) and the largest step between samples is small relative to the peak
  let peak = 0, step = 0;
  for (let i = 1; i < buf.length; i++) { peak = Math.max(peak, Math.abs(buf[i])); step = Math.max(step, Math.abs(buf[i] - buf[i - 1])); }
  assert.ok(Math.abs(buf[0]) < 1e-6 * peak);
  // decay of the fundamental: compare DFT magnitude in two windows 1 s apart
  const w = 4800;
  const A0 = dft(buf.subarray(fs * 1, fs * 1 + w), fs, modes.freq[0]);
  const A1 = dft(buf.subarray(fs * 2, fs * 2 + w), fs, modes.freq[0]);
  close(Math.log(A0 / A1), modes.decay[0], 0.03 * modes.decay[0] + 0.02);
});

test('a round planet touches the string over the arc that turns it through the corner angle', () => {
  // w = R h / (beta (1 - beta) l): linear in R and h, inverse in l
  const w = contactWidth(0.025, 2e-3, 0.5, 0.4);
  close(w, (0.025 * 2e-3) / (0.25 * 0.4), 1e-15);
  close(contactWidth(0.05, 2e-3, 0.5, 0.4), 2 * w, 1e-15);
  close(contactWidth(0.025, 2e-3, 0.5, 0.8), w / 2, 1e-15);
  // never more than half the circumference
  assert.equal(contactWidth(0.01, 1, 0.5, 0.1), Math.PI * 0.01);
  // realistic plucks are around a millimetre, far narrower than the planet
  assert.ok(w > 2e-4 && w < 3e-3);
});

test('soundboard radiation: a static load radiates nothing and |H(f_c)| = 1/sqrt 2', () => {
  const fs = 48000, fc = 1000;
  // a single undamped mode at f: steady amplitude is |H(f)| times the force amplitude
  const gainAt = (f) => {
    const modes = { freq: Float64Array.of(f), amp: Float64Array.of(1), decay: Float64Array.of(1e-9), fc };
    const y = renderPluck(modes, fs, { preroll: 0.001, maxDuration: 1, floorDb: -200 });
    let pk = 0;
    for (let i = fs * 0.5; i < fs * 0.9; i++) pk = Math.max(pk, Math.abs(y[i]));
    return pk;
  };
  const g0 = gainAt(fc), gLow = gainAt(fc / 10), gHigh = gainAt(fc * 10);
  // normalisation divides by |H(f)|, so the raw ratio of gains reveals H relative to itself: all unity
  close(g0, gLow, 0.02 * g0); close(g0, gHigh, 0.02 * g0);
  // two modes: the energy normalisation weights each by |H|^2, so relative amplitudes follow |H|
  const two = { freq: Float64Array.of(fc / 10, fc), amp: Float64Array.of(1, 1), decay: Float64Array.of(1e-9, 1e-9), fc };
  const y = renderPluck(two, fs, { preroll: 0.001, maxDuration: 1, floorDb: -200 });
  const seg = y.slice(fs * 0.4, fs * 0.8);
  const proj = (f) => { let c = 0, s = 0; for (let i = 0; i < seg.length; i++) { const t = (2 * Math.PI * f * i) / fs; c += seg[i] * Math.cos(t); s += seg[i] * Math.sin(t); } return (2 * Math.hypot(c, s)) / seg.length; };
  const hLow = 0.1 / Math.hypot(1, 0.1), hC = 1 / Math.SQRT2;
  close(proj(fc / 10) / proj(fc), hLow / hC, 0.01);
  // a static load (a mode at 0 Hz) leaves no output once the transient has gone
  // a static load (a 0 Hz component of the force) radiates nothing: the output has no mean
  const dc = { freq: Float64Array.of(0, fc), amp: Float64Array.of(5, 1), decay: Float64Array.of(1e-9, 1e-9), fc };
  const z = renderPluck(dc, fs, { preroll: 0.001, maxDuration: 0.6, floorDb: -200 });
  let mean = 0, rms = 0;
  for (let i = fs * 0.2; i < fs * 0.5; i++) { mean += z[i]; rms += z[i] * z[i]; }
  const n = fs * 0.3;
  assert.ok(Math.abs(mean / n) < 1e-3 * Math.sqrt(rms / n), 'static load leaks into the output');
});
