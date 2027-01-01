// Turns a route into ordered steps and rejects any that cross land. Coastline only: knows nothing about depth, reefs or traffic.
import type { Boat } from '../config.ts';
import { cosd, diff, rangeBearing, vec, type LatLon } from './geo.ts';
import { headingFor, laylines, overGround, routeToMark, type Current, type Tack, type Wind } from './sailing.ts';

export type Ring = [number, number][]; // [lon, lat]
export type Step = {
  tack: Tack;
  heading: number;
  sog: number;
  minutes: number;
  distanceNm: number;
  from: LatLon;
  to: LatLon;
  twa: number;
};
export type Plan = {
  kind: 'direct' | 'beat' | 'run' | 'unreachable';
  steps: Step[];
  minutes: number;
  distanceNm: number;
  bearing: number;
  clear: boolean;
  landChangedPlan: boolean;
  longTack?: Tack;
  nearestLandNm?: number;
  practice?: boolean;
};

const side = (ax: number, ay: number, bx: number, by: number, px: number, py: number) =>
  (bx - ax) * (py - ay) - (by - ay) * (px - ax);
export function crossesLand(a: LatLon, b: LatLon, land: Ring[]) {
  const w = Math.min(a.lon, b.lon),
    e = Math.max(a.lon, b.lon),
    s = Math.min(a.lat, b.lat),
    n = Math.max(a.lat, b.lat);
  for (const r of land)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [x1, y1] = r[j]!,
        [x2, y2] = r[i]!;
      if (Math.max(x1, x2) < w || Math.min(x1, x2) > e || Math.max(y1, y2) < s || Math.min(y1, y2) > n) continue;
      if (
        side(a.lon, a.lat, b.lon, b.lat, x1, y1) * side(a.lon, a.lat, b.lon, b.lat, x2, y2) <= 0 &&
        side(x1, y1, x2, y2, a.lon, a.lat) * side(x1, y1, x2, y2, b.lon, b.lat) <= 0
      )
        return true;
    }
  return false;
}
export function onLand(p: LatLon, land: Ring[]) {
  return land.some((r) => {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i]!,
        [xj, yj] = r[j]!;
      if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}
/** Distance to the nearest coastline, in nm. */
export function landDistance(p: LatLon, land: Ring[]) {
  const k = cosd(p.lat);
  let best = Infinity;
  for (const r of land)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const ax = (r[j]![0] - p.lon) * k,
        ay = r[j]![1] - p.lat,
        bx = (r[i]![0] - p.lon) * k,
        by = r[i]![1] - p.lat;
      const dx = bx - ax,
        dy = by - ay,
        t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  return best * 60;
}
const move = (p: LatLon, v: { n: number; e: number }, hours: number): LatLon => {
  const lat = p.lat + (v.n * hours) / 60;
  return { lat, lon: p.lon + (v.e * hours) / 60 / cosd((lat + p.lat) / 2) };
};
function nearest(steps: Step[], land: Ring[]) {
  let best = Infinity;
  const ends = [steps[0]!.from, steps.at(-1)!.to];
  for (const s of steps) {
    const n = Math.max(2, Math.min(60, Math.ceil(s.distanceNm)));
    for (let i = 0; i <= n; i++) {
      const p = {
        lat: s.from.lat + ((s.to.lat - s.from.lat) * i) / n,
        lon: s.from.lon + ((s.to.lon - s.from.lon) * i) / n,
      };
      if (ends.every((x) => rangeBearing(x, p).distanceNm > 0.5)) best = Math.min(best, landDistance(p, land));
    }
  }
  return Number.isFinite(best) ? best : undefined;
}

/** Extra gybes on a leg that could be sailed straight. Slower on purpose: it steers 20 degrees hotter on each side. Only with the wind well behind. */
function practiceGybes(
  boat: Boat,
  from: LatLon,
  to: LatLon,
  heading: number,
  distanceNm: number,
  bearing: number,
  wind: Wind,
  current: Current,
  pairs: number,
): Step[] | undefined {
  const straight = Math.abs(diff(wind.direction, heading));
  if (straight < 120) return undefined;
  const twa = straight - 20,
    one = (tack: Tack) => {
      const h = headingFor(tack, wind.direction, twa);
      return { tack, h, ...overGround(boat, h, wind, current) };
    },
    S = one('starboard'),
    P = one('port');
  const d = vec(bearing, distanceNm),
    det = S.v.n * P.v.e - S.v.e * P.v.n,
    hs = (d.n * P.v.e - d.e * P.v.n) / det,
    hp = (S.v.n * d.e - S.v.e * d.n) / det;
  if (!(hs > 0.01 && hp > 0.01)) return undefined;
  const order =
      hs >= hp
        ? [
            { ...S, t: hs },
            { ...P, t: hp },
          ]
        : [
            { ...P, t: hp },
            { ...S, t: hs },
          ],
    steps: Step[] = [];
  let p = from;
  for (let i = 0; i < pairs; i++)
    for (const g of order) {
      const q = move(p, g.v, g.t / pairs);
      steps.push({
        tack: g.tack,
        heading: g.h,
        sog: g.sog,
        minutes: (g.t / pairs) * 60,
        distanceNm: (g.sog * g.t) / pairs,
        from: p,
        to: q,
        twa,
      });
      p = q;
    }
  steps.at(-1)!.to = to;
  return steps;
}

export function planRoute(
  boat: Boat,
  from: LatLon,
  to: LatLon,
  wind: Wind,
  current: Current,
  land: Ring[] = [],
  zigzags = 1,
  practice = false,
): Plan {
  const r = routeToMark(boat, from, to, wind, current),
    base = { distanceNm: r.distanceNm, bearing: r.bearing, landChangedPlan: false };
  const clear = (steps: Step[]) => steps.every((s) => !crossesLand(s.from, s.to, land));
  if (r.kind === 'unreachable') return { ...base, kind: 'unreachable', steps: [], minutes: 0, clear: false };
  if (r.kind === 'direct') {
    const extra =
      practice && zigzags > 1
        ? practiceGybes(boat, from, to, r.heading, r.distanceNm, r.bearing, wind, current, zigzags)
        : undefined;
    if (extra && clear(extra))
      return {
        ...base,
        kind: 'run',
        steps: extra,
        practice: true,
        longTack: extra[0]!.tack,
        clear: true,
        nearestLandNm: nearest(extra, land),
        minutes: extra.reduce((a, s) => a + s.minutes, 0) + (boat.gybeSeconds / 60) * (extra.length - 1),
      };
    const steps: Step[] = [
      {
        tack: r.tack,
        heading: r.heading,
        sog: r.sog,
        minutes: r.minutes,
        distanceNm: r.distanceNm,
        from,
        to,
        twa: Math.abs(diff(wind.direction, r.heading)),
      },
    ];
    return {
      ...base,
      kind: 'direct',
      steps,
      minutes: r.minutes,
      clear: clear(steps),
      nearestLandNm: nearest(steps, land),
    };
  }
  const l = laylines(boat, wind, current, r.kind === 'beat'),
    other: Tack = r.longTack === 'port' ? 'starboard' : 'port';
  const total = { starboard: r.starboardMinutes, port: r.portMinutes },
    penalty = (r.kind === 'beat' ? boat.tackSeconds : boat.gybeSeconds) / 60;
  const build = (first: Tack, pairs: number) => {
    const order = [first, first === 'port' ? 'starboard' : 'port'] as const,
      steps: Step[] = [];
    let p = from;
    for (let i = 0; i < pairs; i++)
      for (const tack of order) {
        const minutes = total[tack] / pairs;
        if (minutes < 0.05 && total[tack] < Math.max(total.starboard, total.port)) continue; // always keep at least one step
        const g = l[tack],
          q = move(p, g.v, minutes / 60);
        steps.push({
          tack,
          heading: g.heading,
          sog: g.sog,
          minutes,
          distanceNm: (g.sog * minutes) / 60,
          from: p,
          to: q,
          twa: Math.abs(diff(wind.direction, g.heading)),
        });
        p = q;
      }
    steps.at(-1)!.to = to;
    return steps;
  };
  const wrap = (steps: Step[], ok: boolean, changed: boolean): Plan => ({
    ...base,
    kind: r.kind,
    steps,
    longTack: r.longTack,
    clear: ok,
    landChangedPlan: changed,
    minutes: r.starboardMinutes + r.portMinutes + penalty * (steps.length - 1),
    nearestLandNm: ok ? nearest(steps, land) : undefined,
  });
  // As many zigzags as asked for, long side first. If that hits land, try more, then fewer.
  const tries = [
    ...Array.from({ length: 8 }, (_, i) => zigzags + i),
    ...Array.from({ length: zigzags - 1 }, (_, i) => zigzags - 1 - i),
  ];
  for (const pairs of tries)
    for (const first of [r.longTack, other]) {
      const steps = build(first, pairs);
      if (clear(steps)) return wrap(steps, true, pairs !== zigzags || first !== r.longTack);
    }
  return wrap(build(r.longTack, 1), false, false);
}
