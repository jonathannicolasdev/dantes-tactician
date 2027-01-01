import type { Boat } from '../config.ts';
import { add, cosd, diff, dir, mag, norm, rangeBearing, vec, type LatLon } from './geo.ts';

export type Wind = { direction: number; speed: number; gust?: number };
export type Current = { set: number; speed: number }; // set = direction it flows TOWARD
export type Tack = 'starboard' | 'port';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Best upwind and downwind angles and speeds for this wind strength. */
export function targets(boat: Boat, tws: number) {
  const rows = boat.polar;
  const first = rows[0]!,
    last = rows.at(-1)!;
  if (tws <= first.tws) {
    const k = Math.max(0, tws / first.tws);
    return {
      beat: { ...first.beat, speed: first.beat.speed * k },
      reach: first.reach * k,
      run: { ...first.run, speed: first.run.speed * k },
    };
  }
  if (tws >= last.tws) return { beat: last.beat, reach: last.reach, run: last.run };
  const i = rows.findIndex((r) => r.tws >= tws);
  const a = rows[i - 1]!,
    b = rows[i]!,
    t = (tws - a.tws) / (b.tws - a.tws);
  return {
    beat: { twa: lerp(a.beat.twa, b.beat.twa, t), speed: lerp(a.beat.speed, b.beat.speed, t) },
    reach: lerp(a.reach, b.reach, t),
    run: { twa: lerp(a.run.twa, b.run.twa, t), speed: lerp(a.run.speed, b.run.speed, t) },
  };
}

/** Boat speed at a true wind angle. Zero inside the no-go zone. */
export function boatSpeed(boat: Boat, twa: number, tws: number) {
  const a = Math.abs(twa),
    g = targets(boat, tws),
    mid = 100;
  if (a < g.beat.twa - 0.01) return 0;
  if (a <= mid) return lerp(g.beat.speed, g.reach, (a - g.beat.twa) / (mid - g.beat.twa));
  if (a <= g.run.twa) return lerp(g.reach, g.run.speed, (a - mid) / (g.run.twa - mid));
  return lerp(g.run.speed, g.run.speed * 0.9, (a - g.run.twa) / (180 - g.run.twa));
}

/** Starboard tack: wind comes over the starboard side, so heading = wind direction MINUS the angle. */
export const headingFor = (tack: Tack, twd: number, twa: number) => norm(tack === 'starboard' ? twd - twa : twd + twa);

/** Motion over the ground, including leeway (pushes away from the wind) and current. */
export function overGround(boat: Boat, heading: number, wind: Wind, current: Current) {
  const rel = diff(wind.direction, heading); // positive = wind on starboard side
  const beatTwa = targets(boat, wind.speed).beat.twa;
  const leeway = (boat.leewayDeg * Math.max(0, cosd(rel))) / cosd(beatTwa);
  const water = vec(norm(heading - Math.sign(rel) * leeway), boatSpeed(boat, rel, wind.speed));
  const v = add(water, vec(current.set, current.speed));
  return { v, track: dir(v), sog: mag(v) };
}

export function laylines(boat: Boat, wind: Wind, current: Current, upwind = true) {
  const t = targets(boat, wind.speed);
  const twa = upwind ? t.beat.twa : t.run.twa;
  const one = (tack: Tack) => {
    const heading = headingFor(tack, wind.direction, twa);
    const g = overGround(boat, heading, wind, current);
    return { tack, heading, track: g.track, sog: g.sog, v: g.v };
  };
  return { starboard: one('starboard'), port: one('port') };
}

export type Route =
  | { kind: 'direct'; distanceNm: number; bearing: number; heading: number; tack: Tack; sog: number; minutes: number }
  | {
      kind: 'beat' | 'run';
      distanceNm: number;
      bearing: number;
      longTack: Tack;
      starboardMinutes: number;
      portMinutes: number;
      starboardHeading: number;
      portHeading: number;
      minutes: number;
    }
  | { kind: 'unreachable'; distanceNm: number; bearing: number; reason: string };

/** How to sail from here to a mark. Flat-water model: no land, no wind shifts, no shallows. */
export function routeToMark(boat: Boat, from: LatLon, to: LatLon, wind: Wind, current: Current): Route {
  const { distanceNm, bearing } = rangeBearing(from, to);
  const t = targets(boat, wind.speed);
  let best: { heading: number; sog: number } | undefined;
  for (let h = 0; h < 360; h += 0.5) {
    const twa = Math.abs(diff(wind.direction, h));
    if (twa < t.beat.twa - 0.01 || twa > t.run.twa + 0.01) continue;
    const g = overGround(boat, h, wind, current);
    if (g.sog > 0.2 && Math.abs(diff(g.track, bearing)) < 0.75 && g.sog > (best?.sog ?? 0))
      best = { heading: h, sog: g.sog };
  }
  if (best) {
    return {
      kind: 'direct',
      distanceNm,
      bearing,
      heading: best.heading,
      sog: best.sog,
      minutes: (distanceNm / best.sog) * 60,
      tack: diff(wind.direction, best.heading) > 0 ? 'starboard' : 'port',
    };
  }
  const upwind = Math.abs(diff(bearing, wind.direction)) < 90;
  const l = laylines(boat, wind, current, upwind);
  const s = l.starboard.v,
    p = l.port.v,
    d = vec(bearing, distanceNm);
  const det = s.n * p.e - s.e * p.n;
  const hs = (d.n * p.e - d.e * p.n) / det,
    hp = (s.n * d.e - s.e * d.n) / det;
  if (!Number.isFinite(hs) || !Number.isFinite(hp) || hs < -0.01 || hp < -0.01) {
    return { kind: 'unreachable', distanceNm, bearing, reason: 'Not enough boat speed against this current and wind.' };
  }
  const penalty = (upwind ? boat.tackSeconds : boat.gybeSeconds) / 60;
  return {
    kind: upwind ? 'beat' : 'run',
    distanceNm,
    bearing,
    longTack: hs >= hp ? 'starboard' : 'port',
    starboardMinutes: Math.max(0, hs * 60),
    portMinutes: Math.max(0, hp * 60),
    starboardHeading: l.starboard.heading,
    portHeading: l.port.heading,
    minutes: (hs + hp) * 60 + penalty,
  };
}

/** Uses the gust if one was reported, otherwise the steady wind. Never invents a gust. */
export function reefAdvice(boat: Boat, wind: Wind) {
  const basis = Math.max(wind.speed, wind.gust ?? 0),
    r = boat.reef;
  const level =
    basis >= r.retire
      ? 'CONSIDER RETIRING'
      : basis >= r.deep
        ? 'DEEP REEF'
        : basis >= r.first
          ? 'REEF'
          : basis >= r.first - 4
            ? 'REEF WATCH'
            : 'FULL SAIL';
  return { level, basis, gustReported: wind.gust !== undefined };
}

/**
 * Start line or leeward gate. Bearing runs from the left end to the right end as you look upwind.
 * The end further upwind is favoured in both cases.
 */
export function lineBias(bearingLeftToRight: number, twd: number) {
  const biasDeg = (Math.asin(cosd(diff(bearingLeftToRight, twd))) * 180) / Math.PI;
  return {
    favoured: Math.abs(biasDeg) < 2 ? ('even' as const) : biasDeg > 0 ? ('right' as const) : ('left' as const),
    biasDeg: Math.abs(biasDeg),
    looksReversed: Math.abs(diff(bearingLeftToRight, twd + 90)) > 90,
  };
}

/** What a wind shift does to each tack. */
export function shift(before: number, after: number) {
  const d = diff(after, before);
  return {
    degrees: Math.abs(d),
    direction: d > 0 ? ('right' as const) : ('left' as const),
    headed: (d > 0 ? 'port' : 'starboard') as Tack,
  };
}

export function pace(distanceNm: number, hoursLeft: number, speed?: number) {
  return {
    hoursLeft,
    requiredKts: hoursLeft > 0 ? distanceNm / hoursLeft : Infinity,
    bufferHours: speed && speed > 0 ? hoursLeft - distanceNm / speed : undefined,
  };
}
