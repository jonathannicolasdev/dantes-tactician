// Fastest-route search (isochrone method). Spreads out from the start in equal time steps, keeps the furthest points,
// and traces back from the finish. "Fastest" means for THIS boat model, THIS wind field and THIS coastline. No depths.
import type { Boat } from '../config.ts';
import { add, cosd, diff, dir, mag, norm, rangeBearing, sind, vec, type LatLon } from './geo.ts';
import { crossesLand, planRoute, type Ring, type Step } from './plan.ts';
import { boatSpeed, overGround, routeToMark, targets, type Current, type Tack, type Wind } from './sailing.ts';

/** Wind at a place, a number of minutes after the race clock starts. */
export type Field = (p: LatLon, minutes: number) => Wind;
export type Box = { w: number; e: number; s: number; n: number };
export type Avoid = LatLon & { radiusNm: number };
/** One instruction. `path` can bend gently where the boat follows a shifting wind; `endHeading` is where it finishes. */
export type FastStep = Step & { wind: Wind; path: LatLon[]; endHeading: number };
export type Found = { steps: FastStep[]; minutes: number; rings: LatLon[][] };

const move = (p: LatLon, v: { n: number; e: number }, hours: number): LatLon => {
  const lat = p.lat + (v.n * hours) / 60;
  return { lat, lon: p.lon + (v.e * hours) / 60 / cosd((lat + p.lat) / 2) };
};
const between = (a: LatLon, b: LatLon, k: number): LatLon => ({
  lat: a.lat + (b.lat - a.lat) * k,
  lon: a.lon + (b.lon - a.lon) * k,
});

/** A map of water to keep out of: a margin along every coast, and circles round known hazards. */
export class Water {
  private cells: Uint8Array;
  private nx: number;
  private ny: number;
  private dLat: number;
  private dLon: number;
  readonly box: Box;
  readonly land: Ring[];
  readonly avoid: Avoid[];
  readonly margin: number;
  constructor(box: Box, land: Ring[], margin: number, avoid: Avoid[] = []) {
    this.box = box;
    this.land = land;
    this.avoid = avoid;
    this.margin = margin;
    const k = cosd((box.s + box.n) / 2),
      cell = margin / 3;
    this.dLat = cell / 60;
    this.dLon = cell / 60 / k;
    this.nx = Math.ceil((box.e - box.w) / this.dLon) + 1;
    this.ny = Math.ceil((box.n - box.s) / this.dLat) + 1;
    this.cells = new Uint8Array(this.nx * this.ny);
    const stamp = (lon: number, lat: number) => {
      const x = Math.round((lon - box.w) / this.dLon),
        y = Math.round((lat - box.s) / this.dLat);
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++)
          if (i * i + j * j <= 10 && x + i >= 0 && y + j >= 0 && x + i < this.nx && y + j < this.ny)
            this.cells[(y + j) * this.nx + x + i] = 1;
    };
    for (const r of land)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [x1, y1] = r[j]!,
          [x2, y2] = r[i]!,
          n = Math.ceil(Math.max(Math.abs(x2 - x1) / this.dLon, Math.abs(y2 - y1) / this.dLat)) || 1;
        for (let q = 0; q <= n; q++) stamp(x1 + ((x2 - x1) * q) / n, y1 + ((y2 - y1) * q) / n);
      }
  }
  private near(p: LatLon) {
    const x = Math.round((p.lon - this.box.w) / this.dLon),
      y = Math.round((p.lat - this.box.s) / this.dLat);
    return x < 0 || y < 0 || x >= this.nx || y >= this.ny || this.cells[y * this.nx + x] === 1;
  }
  /** True if a straight line is clear. Close to the two ends the margin relaxes, because marks can sit near land, but land itself never does. */
  clear(a: LatLon, b: LatLon, ends: LatLon[]) {
    const len = Math.hypot((b.lat - a.lat) * 60, (b.lon - a.lon) * 60 * cosd(a.lat)),
      n = Math.max(1, Math.ceil(len / (this.margin / 2.5)));
    let relaxed = false;
    for (let i = 0; i <= n; i++) {
      const p = between(a, b, i / n);
      if (p.lat < this.box.s || p.lat > this.box.n || p.lon < this.box.w || p.lon > this.box.e) return false;
      for (const h of this.avoid)
        if (Math.hypot((p.lat - h.lat) * 60, (p.lon - h.lon) * 60 * cosd(h.lat)) < h.radiusNm) return false;
      if (this.near(p)) {
        if (!ends.some((e) => Math.hypot((p.lat - e.lat) * 60, (p.lon - e.lon) * 60 * cosd(e.lat)) < this.margin * 3))
          return false;
        relaxed = true;
      }
    }
    return !relaxed || !crossesLand(a, b, this.land);
  }
}

const PINCH = 4; // degrees past the best angle that a helm can hold for a while, slowly
function ground(boat: Boat, h: number, w: Wind, current: Current, g: ReturnType<typeof targets>) {
  const rel = diff(w.direction, h),
    a = Math.abs(rel);
  if (a >= g.beat.twa) return overGround(boat, h, w, current);
  const v = add(
    vec(
      norm(h - Math.sign(rel) * boat.leewayDeg),
      boatSpeed(boat, g.beat.twa, w.speed) * Math.max(0, 1 - 0.06 * (g.beat.twa - a)),
    ),
    vec(current.set, current.speed),
  );
  return { v, track: dir(v), sog: mag(v) };
}
/** Sails one straight line through changing wind. Undefined if the boat can't hold that line. */
function sailLine(boat: Boat, a: LatLon, b: LatLon, t0: number, field: Field, current: Current): FastStep | undefined {
  const { distanceNm, bearing } = rangeBearing(a, b);
  if (distanceNm < 1e-6) return undefined;
  const n = Math.max(1, Math.min(24, Math.ceil(distanceNm / 1.5))),
    part = distanceNm / n;
  let t = t0,
    tack: Tack | undefined,
    mid: { h: number; w: Wind; twa: number } | undefined;
  for (let i = 0; i < n; i++) {
    const w = field(between(a, b, (i + 0.5) / n), t),
      g = targets(boat, w.speed);
    let h = bearing,
      o = ground(boat, h, w, current, g);
    for (let q = 0; q < 6; q++) {
      const e = diff(bearing, o.track);
      if (Math.abs(e) < 0.05) break;
      h = norm(h + e);
      o = ground(boat, h, w, current, g);
    }
    const rel = diff(w.direction, h),
      twa = Math.abs(rel),
      side: Tack = rel > 0 ? 'starboard' : 'port';
    if (
      twa < g.beat.twa - PINCH ||
      twa > g.run.twa + PINCH ||
      Math.abs(diff(bearing, o.track)) > 1 ||
      o.sog < 0.15 ||
      (tack && tack !== side)
    )
      return undefined;
    tack = side;
    if (i === Math.floor(n / 2)) mid = { h, w, twa };
    t += (part / o.sog) * 60;
  }
  return {
    tack: tack!,
    heading: mid!.h,
    twa: mid!.twa,
    wind: mid!.w,
    minutes: t - t0,
    distanceNm,
    sog: distanceNm / ((t - t0) / 60),
    from: a,
    to: b,
    path: [a, b],
    endHeading: mid!.h,
  };
}
const turnCost = (boat: Boat, a: { tack: Tack; twa: number }, b: { tack: Tack; twa: number }) =>
  a.tack === b.tack ? 0 : (a.twa + b.twa < 180 ? boat.tackSeconds : boat.gybeSeconds) / 60;

/** A short stretch the wind has just made impossible is timed as a quick zigzag, which is what a crew would do. Never used for long legs. */
function shortZigzag(
  boat: Boat,
  a: LatLon,
  b: LatLon,
  t: number,
  field: Field,
  current: Current,
  upTo: number,
): FastStep | undefined {
  const d = rangeBearing(a, b).distanceNm;
  if (d > upTo || d < 1e-6) return undefined;
  const w = field(a, t),
    r = routeToMark(boat, a, b, w, current);
  if (r.kind === 'unreachable' || r.kind === 'direct') return undefined;
  const heading = r.longTack === 'starboard' ? r.starboardHeading : r.portHeading,
    minutes = r.starboardMinutes + r.portMinutes;
  return {
    tack: r.longTack,
    heading,
    endHeading: heading,
    twa: Math.abs(diff(w.direction, heading)),
    wind: w,
    minutes,
    distanceNm: d,
    sog: d / (minutes / 60),
    from: a,
    to: b,
    path: [a, b],
  };
}
function sailAll(boat: Boat, pts: LatLon[], t0: number, field: Field, current: Current, before?: FastStep, small = 0) {
  const steps: FastStep[] = [];
  let t = t0,
    last = before;
  for (let i = 1; i < pts.length; i++) {
    const probe =
      sailLine(boat, pts[i - 1]!, pts[i]!, t, field, current) ??
      shortZigzag(boat, pts[i - 1]!, pts[i]!, t, field, current, small);
    if (!probe) return undefined;
    t += (last ? turnCost(boat, last, probe) : 0) + probe.minutes;
    steps.push(probe);
    last = probe;
  }
  return { steps, minutes: t - t0 };
}

/** Time for the simple route through the same changing wind, so the comparison is fair. Where the wind makes a line impossible, it zigzags. */
export function timeThrough(boat: Boat, pts: LatLon[], t0: number, field: Field, current: Current) {
  let t = t0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!,
      b = pts[i]!,
      n = Math.max(1, Math.ceil(rangeBearing(a, b).distanceNm / 1.5));
    for (let q = 0; q < n; q++) {
      const x = between(a, b, q / n),
        y = between(a, b, (q + 1) / n),
        r = routeToMark(boat, x, y, field(between(x, y, 0.5), t), current);
      if (r.kind === 'unreachable') return Infinity;
      t += r.kind === 'direct' ? r.minutes : r.starboardMinutes + r.portMinutes;
    }
  }
  return t - t0;
}

/** Sails a set path through any wind and notes the time at each point on the way. In a hole the boat barely moves, but it never stops for good. */
export function sailPath(boat: Boat, path: LatLon[], t0: number, field: Field, current: Current, pieceNm = 1) {
  const log = [{ nm: 0, minutes: 0 }];
  let t = t0,
    nm = 0,
    stuck = 0; // minutes in which wind and current together give no real progress
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!,
      d = rangeBearing(a, b).distanceNm,
      n = Math.max(1, Math.min(80, Math.ceil(d / pieceNm)));
    for (let q = 0; q < n; q++) {
      const x = between(a, b, q / n),
        y = between(a, b, (q + 1) / n),
        r = routeToMark(boat, x, y, field(between(x, y, 0.5), t), current),
        part = d / n,
        slowest = (part / 0.25) * 60;
      const took =
        r.kind === 'unreachable' ? slowest : r.kind === 'direct' ? r.minutes : r.starboardMinutes + r.portMinutes;
      if (took >= slowest) stuck += slowest;
      t += Math.min(slowest, took);
      nm += part;
      log.push({ nm, minutes: t - t0 });
    }
  }
  return { minutes: t - t0, log, stuck };
}

/** Seconds lost in turns along a set of steps, in minutes. */
export const turnTime = (boat: Boat, steps: Step[]) =>
  steps.slice(1).reduce((a, s, i) => a + turnCost(boat, steps[i]!, s), 0);

/** Yields each ring as it is found (and empty ones while fine-tuning), so a screen can show the search spreading. Returns undefined if nothing gets there. */
export function* search(
  boat: Boat,
  from: LatLon,
  to: LatLon,
  t0: number,
  field: Field,
  current: Current,
  water: Water,
  before?: FastStep,
): Generator<LatLon[], Found | undefined> {
  type Node = { p: LatLon; up?: Node; tack?: Tack; twa: number };
  const ends = [from, to],
    { distanceNm: total } = rangeBearing(from, to);
  if (total < 0.01) return undefined;
  const guess = timeThrough(boat, [from, to], t0, field, current),
    dt = Math.max(0.5, Math.min(30, (Number.isFinite(guess) ? guess : (total / 3) * 60) / 36)),
    rings: LatLon[][] = [];
  let front: Node[] = [{ p: from, tack: before?.tack, twa: before?.twa ?? 90 }],
    best: { t: number; node: Node; tail: LatLon[] } | undefined;
  for (let k = 0; k < 130 && front.length; k++) {
    const t = t0 + k * dt;
    if (best && best.t <= t) break;
    const keep = new Map<number, { n: Node; d: number }>();
    for (const node of front) {
      const w = field(node.p, t),
        g = targets(boat, w.speed),
        aim = rangeBearing(node.p, to);
      if (k === 0 || aim.distanceNm < ((9 * dt) / 60) * 4) {
        // close enough to finish from here: straight in, or with one more turn
        const r = planRoute(boat, node.p, to, w, current),
          last = node.tack ? ({ tack: node.tack, twa: node.twa } as FastStep) : before;
        const mid = r.steps.slice(0, -1).map((x) => x.to),
          other = mid[0] && { lat: node.p.lat + to.lat - mid[0].lat, lon: node.p.lon + to.lon - mid[0].lon };
        for (const tail of [
          [to],
          ...(other
            ? [
                [...mid, to],
                [other, to],
              ]
            : []),
        ]) {
          const way = [node.p, ...tail];
          if (!way.slice(1).every((q, i) => water.clear(way[i]!, q, ends))) continue;
          const done = sailAll(boat, way, t, field, current, last);
          if (done && (!best || t + done.minutes < best.t)) best = { t: t + done.minutes, node, tail };
        }
      }
      const tries: number[] = [];
      for (let h = -108; h <= 108; h += 6) tries.push(norm(aim.bearing + h));
      for (const twa of [g.beat.twa, g.run.twa]) tries.push(norm(w.direction - twa), norm(w.direction + twa));
      for (const h of tries) {
        const rel = diff(w.direction, h),
          twa = Math.abs(rel);
        if (twa < g.beat.twa - 0.01 || twa > g.run.twa + 0.01) continue;
        const tack: Tack = rel > 0 ? 'starboard' : 'port',
          lost =
            node.tack && node.tack !== tack ? turnCost(boat, { tack: node.tack, twa: node.twa }, { tack, twa }) : 0;
        const o = overGround(boat, h, w, current),
          p = move(node.p, o.v, Math.max(0, dt - lost) / 60),
          r = rangeBearing(from, p);
        const bin = Math.round(r.bearing / 1.5) * 2 + (tack === 'port' ? 1 : 0),
          old = keep.get(bin);
        if (old && old.d >= r.distanceNm) continue;
        if (r.distanceNm > total * 1.7 + 1 || !water.clear(node.p, p, ends)) continue;
        keep.set(bin, { n: { p, up: node, tack, twa }, d: r.distanceNm });
      }
    }
    front = [...keep.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v.n);
    const ring = outline(
      from,
      front.map((n) => n.p),
    );
    rings.push(ring);
    yield ring;
  }
  if (!best) return undefined;
  const pts: LatLon[] = [...best.tail];
  for (let n: Node | undefined = best.node; n; n = n.up) pts.unshift(n.p);
  const simple = planRoute(boat, from, to, field(from, t0), current, water.land),
    options: LatLon[][] = [pts, ...(simple.steps.length ? [[from, ...simple.steps.map((x) => x.to)]] : [])];
  let win: { way: LatLon[]; steps: FastStep[]; minutes: number } | undefined;
  for (const o of options) {
    const t = yield* tidy(o);
    if (t && (!win || t.minutes < win.minutes)) win = t;
  }
  return win && { steps: join(win.steps), minutes: win.minutes, rings };

  /** Straighten, then nudge each corner to see if it gets faster. */
  function* tidy(
    start: LatLon[],
  ): Generator<LatLon[], { way: LatLon[]; steps: FastStep[]; minutes: number } | undefined> {
    const ok = (q: LatLon[], i: number) => water.clear(q[i - 1]!, q[i]!, ends) && water.clear(q[i]!, q[i + 1]!, ends);
    if (!start.slice(1).every((q, i) => water.clear(start[i]!, q, ends))) return undefined;
    let way = start,
      now = sailAll(boat, way, t0, field, current, before, total * 0.06);
    if (!now) return undefined;
    const limit = now.minutes * 1.006;
    const straighten = () => {
      for (let pass = 0; pass < 4; pass++) {
        let changed = false;
        for (let i = way.length - 2; i > 0; i--) {
          if (!water.clear(way[i - 1]!, way[i + 1]!, ends)) continue;
          const q = [...way.slice(0, i), ...way.slice(i + 1)],
            s = sailAll(boat, q, t0, field, current, before, total * 0.06);
          if (s && s.minutes <= Math.min(limit, now!.minutes * 1.002)) {
            now = s;
            way = q;
            changed = true;
          }
        }
        if (!changed) break;
      }
    };
    straighten();
    if (way.length <= 16) {
      for (let size = total / way.length / 5, n = 0; n < 6; n++, size /= 2)
        for (let i = 1; i < way.length - 1; i++) {
          yield [];
          for (let a = 0; a < 360; a += 45) {
            const c = way[i]!,
              q = [...way];
            q[i] = { lat: c.lat + (cosd(a) * size) / 60, lon: c.lon + (sind(a) * size) / 60 / cosd(c.lat) };
            if (!ok(q, i)) continue;
            const s = sailAll(boat, q, t0, field, current, before, total * 0.06);
            if (s && s.minutes < now!.minutes - 0.001) {
              now = s;
              way = q;
            }
          }
        }
      straighten();
    }
    return { way, ...now };
  }
}
/** Legs on the same side with the wind at about the same angle are one instruction: keep following the wind. */
function join(steps: FastStep[]) {
  const out: FastStep[] = [];
  for (const s of steps) {
    const a = out.at(-1);
    if (!a || a.tack !== s.tack || Math.abs(a.twa - s.twa) > 9) {
      out.push(s);
      continue;
    }
    const minutes = a.minutes + s.minutes,
      distanceNm = a.distanceNm + s.distanceNm;
    out[out.length - 1] = {
      ...a,
      minutes,
      distanceNm,
      sog: distanceNm / (minutes / 60),
      to: s.to,
      path: [...a.path, s.to],
      endHeading: s.endHeading,
      twa: (a.twa * a.minutes + s.twa * s.minutes) / minutes,
      wind: (s.wind.gust ?? s.wind.speed) > (a.wind.gust ?? a.wind.speed) ? s.wind : a.wind,
    };
  }
  return out;
}
/** The outer edge of a set of points, as a smooth line for drawing. */
function outline(from: LatLon, pts: LatLon[]) {
  const far = new Map<number, number>();
  for (const p of pts) {
    const r = rangeBearing(from, p),
      b = Math.floor(r.bearing / 4);
    far.set(b, Math.max(far.get(b) ?? 0, r.distanceNm));
  }
  return [...far.keys()]
    .sort((a, b) => a - b)
    .map((b) => {
      const near = [b - 2, b - 1, b, b + 1, b + 2].map((x) => far.get((x + 90) % 90)).filter((x) => x !== undefined);
      return move(from, vec(b * 4 + 2, near.reduce((a, x) => a + x, 0) / near.length), 1);
    });
}
export function fastest(...a: Parameters<typeof search>): Found | undefined {
  const g = search(...a);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
