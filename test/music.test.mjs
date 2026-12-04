import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseABC, parseKey } from '../src/music/abc.js';
import { readMidi, writeMidi } from '../src/music/midi.js';
import { TPQ, scoreEvents } from '../src/music/score.js';

const notes = (s, i = 0) => s.parts[i].notes.map((n) => [n.t, n.d, n.p]);

test('ABC: pitches, octaves, lengths, key signature', () => {
  const s = parseABC('X:1\nT:Test\nM:4/4\nL:1/4\nK:G\nG A B c | d2 f2 | C, c\' z2 |]');
  assert.equal(s.title, 'Test');
  assert.deepEqual(notes(s), [[0, 480, 67], [480, 480, 69], [960, 480, 71], [1440, 480, 72], [1920, 960, 74], [2880, 960, 78], [3840, 480, 48], [4320, 480, 84]]);
  assert.equal(s.length, 3 * 4 * TPQ);
  assert.deepEqual(s.key, { tonic: 7, mode: 'major' });
});

test('ABC: accidentals persist within a bar only; flats from the key', () => {
  const s = parseABC('M:4/4\nL:1/4\nK:F\n^F F B =B | F B b2 |');
  assert.deepEqual(notes(s).map((n) => n[2]), [66, 66, 70, 71, 65, 70, 82]);
});

test('ABC: repeats with first and second endings, implicit start', () => {
  const s = parseABC('M:2/4\nL:1/4\nK:C\nC D |1 E F :|2 G A |] c2 |]');
  assert.deepEqual(notes(s).map((n) => n[2]), [60, 62, 64, 65, 60, 62, 67, 69, 72]);
  const s2 = parseABC('M:2/4\nL:1/4\nK:C\n|: C D | E F :|: G A :| c2 |]');
  assert.deepEqual(notes(s2).map((n) => n[2]), [60, 62, 64, 65, 60, 62, 64, 65, 67, 69, 67, 69, 72]);
});

test('ABC: broken rhythm, triplets, chords and ties', () => {
  const s = parseABC('M:4/4\nL:1/8\nK:C\nA>B (3cde [CEG]2 G2- | G2 z6 |');
  assert.deepEqual(notes(s), [
    [0, 360, 69], [360, 120, 71], [480, 160, 72], [640, 160, 74], [800, 160, 76],
    [960, 480, 60], [960, 480, 64], [960, 480, 67], [1440, 960, 67],
  ]);
});

test('ABC: anacrusis is rotated into the final bar of the loop', () => {
  const s = parseABC('M:3/4\nL:1/4\nK:C\nD | E F G | A B c | d2 |]');
  assert.equal(s.length, 3 * 3 * TPQ);
  const ev = scoreEvents(s).map((e) => [e.t, e.p]);
  assert.deepEqual(ev, [[0, 74], [960, 62], [1440, 64], [1920, 65], [2400, 67], [2880, 69], [3360, 71], [3840, 72]]);
});

test('ABC: multiple voices and modal keys', () => {
  const s = parseABC('X:1\nM:4/4\nL:1/2\nK:Ador\nV:1 name="Top"\nc e | a2 |\nV:2 name="Bass"\nA, E, | A,2 |');
  assert.equal(s.parts.length, 2);
  assert.equal(s.parts[0].name, 'Top');
  assert.deepEqual(notes(s, 1).map((n) => n[2]), [57, 52, 57]);
  assert.deepEqual(parseKey('Ador'), { tonic: 9, mode: 'dorian', fifths: 1 });
  assert.equal(parseKey('Bbm').fifths, -5);
  assert.equal(parseKey('F#').fifths, 6);
});

test('MIDI write/read round trip', () => {
  const s = parseABC('X:1\nT:Round trip\nM:6/8\nL:1/8\nQ:3/8=60\nK:D\nV:1\nA2B c2d | e3 f3 |\nV:2\nD,3 A,3 | D,6 |');
  const bytes = writeMidi(s);
  const r = readMidi(bytes.buffer);
  assert.deepEqual(r.meter, [6, 8]);
  assert.equal(r.bpm, s.bpm);
  assert.equal(r.parts.length, 2);
  assert.deepEqual(notes(r, 0), notes(s, 0));
  assert.deepEqual(notes(r, 1), notes(s, 1));
  assert.equal(r.length, s.length);
});
