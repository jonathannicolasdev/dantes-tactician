// Small helpers for words, numbers and page elements.
import boracay from '../../packs/boracay-2026.json';
import busuanga from '../../packs/busuanga-practice.json';
import { norm } from '../../src/engine/geo.ts';

export const $ = (id) => document.getElementById(id),
  packs = {
    busuanga,
    boracay,
  };

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const POINTS = [
  'north',
  'north-northeast',
  'northeast',
  'east-northeast',
  'east',
  'east-southeast',
  'southeast',
  'south-southeast',
  'south',
  'south-southwest',
  'southwest',
  'west-southwest',
  'west',
  'west-northwest',
  'northwest',
  'north-northwest',
];

export const word = (d) => POINTS[Math.round(norm(d) / 22.5) % 16];

export const three = (d) => String(Math.round(norm(d)) % 360).padStart(3, '0');

export const time = (m) => {
  const r = Math.round(m);
  return r < 1 ? 'under 1 min' : r < 60 ? `${r} min` : `${Math.floor(r / 60)} h${r % 60 ? ` ${r % 60} min` : ''}`;
};

export const nm = (d) => `${d < 10 ? d.toFixed(1) : Math.round(d)} miles`;

export const side = (t) => (t === 'starboard' ? 'right' : 'left');

export const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

// ── State. Directions are stored in true degrees and shown in magnetic.
