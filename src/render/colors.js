// Colour roles. Parts use the Okabe-Ito colour-blind-safe palette; strings
// follow concert-harp practice (C strings red, F strings dark blue).
export const PART_COLORS = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9'];
export const INK = '#222222';
export const MUTED = '#555555';
export const ORBIT = '#bdbdbd';
export const C_STRING = '#b3261e';
export const F_STRING = '#25408f';
export const STAR_CORE = '#efb94a';
export const STAR_LIMB = '#c4861c';

export function partColor(i) {
  return PART_COLORS[((i % PART_COLORS.length) + PART_COLORS.length) % PART_COLORS.length];
}

export function stringColor(note) {
  if (note === null || note === undefined) return INK;
  const pc = ((note % 12) + 12) % 12;
  return pc === 0 ? C_STRING : pc === 5 ? F_STRING : INK;
}

export function withAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Christmas decorations: a winter night sky, gold garland orbits, silver
// strings hung with fairy lights. C and F strings keep their harp colours.
export const FESTIVE = {
  skyTop: '#0a1a30',
  skyBottom: '#17335a',
  orbit: 'rgba(240, 204, 122, 0.55)',
  ink: '#ffffff',
  label: '#d8e1ee',
  peg: '#e9c463',
  wire: '#bcc6d3',
  cWire: '#ff7d70',
  fWire: '#8fb4ff',
  bulbs: ['#ff4b3e', '#ffd23f', '#3ddc84', '#4aa8ff', '#ff7ad1'],
  gold: '#e3bb57',
};

// Linear mix of two #rrggbb colours (t = 0 gives a, t = 1 gives b).
export function mix(a, b, t) {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((p >> s) & 255) * (1 - t) + ((q >> s) & 255) * t);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}

// 1 December to Twelfth Night.
export function christmasSeason(d = new Date()) {
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
}

// Opaque mix of a colour with white (amount a of the colour): a tint that cannot
// blend with what lies beneath it.
export function tint(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  const m = (c) => Math.round(255 - a * (255 - c));
  return `rgb(${m((n >> 16) & 255)},${m((n >> 8) & 255)},${m(n & 255)})`;
}
