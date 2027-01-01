// Wind that changes with place and time, for the fastest-route search.
import { dir, mag, norm, sind, vec, type LatLon } from '../src/engine/geo.ts';
import type { Field } from '../src/engine/isochrone.ts';
import type { Wind } from '../src/engine/sailing.ts';

/** times are minutes from now. speed and dir are [time][lat row][lon column]; south row first. */
export type Grid = {
  lats: number[];
  lons: number[];
  times: number[];
  speed: number[][][];
  dir: number[][][];
  gust: number[][][];
  source: string;
  at: number;
};
const spot = (a: number[], x: number): [number, number] => {
  if (x <= a[0]!) return [0, 0];
  for (let i = 1; i < a.length; i++) if (x <= a[i]!) return [i - 1, (x - a[i - 1]!) / (a[i]! - a[i - 1]!)];
  return [a.length - 2, 1];
};

export function gridField(g: Grid, startsAt: number): Field {
  const late = (startsAt - g.at) / 60000;
  return (p, minutes) => {
    const [k, c] = spot(g.times, minutes + late),
      [i, a] = spot(g.lats, p.lat),
      [j, b] = spot(g.lons, p.lon);
    let n = 0,
      e = 0,
      gust = 0,
      speed = 0;
    for (const [x, wx] of [
      [k, 1 - c],
      [k + 1, c],
    ] as const)
      for (const [y, wy] of [
        [i, 1 - a],
        [i + 1, a],
      ] as const)
        for (const [z, wz] of [
          [j, 1 - b],
          [j + 1, b],
        ] as const) {
          const w = wx * wy * wz;
          if (!w) continue;
          const s = g.speed[x]![y]![z]!,
            v = vec(g.dir[x]![y]![z]!, s);
          n += v.n * w;
          e += v.e * w;
          speed += s * w;
          gust += g.gust[x]![y]![z]! * w;
        }
    return { direction: dir({ n, e }), speed: Math.max(0.5, mag({ n, e })), gust: Math.max(gust, speed) };
  };
}
export const steadyField =
  (w: Wind): Field =>
  () =>
    w;

// A made-up pattern to practise with. The offshore shape follows the 2024 race report: light start, strong near Calavite, light finish.
// The weaker wind close to Mindoro is an assumption. Boracay swings 12 degrees each way, as the local notes describe.
const SHAPE: [number, number][] = [
  [14.12, 0.6],
  [13.9, 1],
  [13.5, 1.5],
  [13.1, 1.1],
  [12.6, 0.9],
  [12.15, 0.5],
];
const along = (lat: number) => {
  if (lat >= SHAPE[0]![0]) return SHAPE[0]![1];
  for (let i = 1; i < SHAPE.length; i++)
    if (lat >= SHAPE[i]![0]) {
      const [a, x] = SHAPE[i - 1]!,
        [b, y] = SHAPE[i]!;
      return x + ((y - x) * (a - lat)) / (a - b);
    }
  return SHAPE.at(-1)![1];
};
export function exampleField(offshore: boolean, w: Wind, route: LatLon[]): Field {
  if (!offshore) return (_p, t) => ({ ...w, direction: norm(w.direction + 12 * sind((t / 24) * 360)) });
  const mean = route.reduce((a, p) => a + along(p.lat), 0) / route.length,
    gusty = w.gust ? w.gust / w.speed : 1;
  return (p, t) => {
    const coast = p.lat > 13.5 ? 120.28 : 120.28 + (13.5 - p.lat) * 0.62,
      lee = p.lat < 13.45 && p.lat > 12.3 ? 1 - 0.35 * Math.max(0, Math.min(1, 1 - (coast - p.lon) / 0.35)) : 1;
    const speed = Math.min(42, Math.max(3, ((w.speed * along(p.lat)) / mean) * lee));
    return {
      direction: norm(w.direction + 14 * sind((t / 720) * 360)),
      speed,
      ...(w.gust ? { gust: speed * gusty } : {}),
    };
  };
}
