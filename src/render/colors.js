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
