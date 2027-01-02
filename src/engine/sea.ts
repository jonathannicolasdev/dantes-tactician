// A believable sea on top of a broad wind: shadows behind land, stronger wind off headlands, and puffs and holes that
// drift downwind. The broad wind can be a real forecast. The detail is simulated, because no service can see single puffs.
import { cosd, diff, dir, mag, norm, sind, vec, type LatLon } from './geo.ts';
import type { Hole } from './hole.ts';
import type { Box, Field } from './isochrone.ts';
import type { Ring } from './plan.ts';
import type { Wind } from './sailing.ts';

/** A place known for more (or less) wind, such as a headland: wind times `boost` at the centre, fading to nothing at `radiusNm`. */
export type Zone = LatLon & { radiusNm: number; boost: number };
export type SeaOptions = {
  box: Box;
  land: Ring[];
  base: Field;
  /** Compass direction the broad wind comes from, used to work out the shadows. */
  from: number;
  /** Size of one grid cell for shadows, in miles. */
  cellNm: number;
  /** Typical size of a puff, in miles. */
  patchNm: number;
  /** The longest shadow any land can throw, in miles. */
  longestShadowNm: number;
  zones?: Zone[];
  seed?: number;
  /** A big calm behind an island, and the broad wind speed it takes its share from. */
  hole?: { at: Hole; broad: number };
};

const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Repeatable noise from -1 to 1 that changes smoothly in x, y and z. */
function noise(x: number, y: number, z: number, seed: number) {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    zi = Math.floor(z),
    u = smooth(x - xi),
    v = smooth(y - yi),
    w = smooth(z - zi);
  const at = (i: number, j: number, k: number) => {
    let h = Math.imul(xi + i, 374761393) ^ Math.imul(yi + j, 668265263) ^ Math.imul(zi + k, 2147483647) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const plane = (k: number) => mix(mix(at(0, 0, k), at(1, 0, k), u), mix(at(0, 1, k), at(1, 1, k), u), v);
  return mix(plane(0), plane(1), w);
}

export class Sea {
  private shadow: Float32Array;
  private fetch: Float32Array;
  private nx: number;
  private ny: number;
  private o: SeaOptions;
  private k: number;
  private seed: number;

  constructor(o: SeaOptions) {
    this.o = o;
    this.k = cosd((o.box.s + o.box.n) / 2);
    this.seed = o.seed ?? 1;
    this.nx = Math.ceil(((o.box.e - o.box.w) * 60 * this.k) / o.cellNm) + 1;
    this.ny = Math.ceil(((o.box.n - o.box.s) * 60) / o.cellNm) + 1;
    const ground = this.raster();
    const shade = new Float32Array(this.nx * this.ny);
    this.fetch = new Float32Array(this.nx * this.ny);
    // Walk upwind from every cell until land, then measure how much land is there. More land throws a longer shadow.
    const dx = sind(o.from),
      dy = cosd(o.from),
      far = Math.ceil(60 / o.cellNm),
      hit = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < this.nx && y < this.ny && ground[Math.round(y) * this.nx + Math.round(x)] === 1;
    for (let y = 0; y < this.ny; y++)
      for (let x = 0; x < this.nx; x++) {
        let d = 1;
        while (d < far && !hit(x + dx * d, y + dy * d)) d++;
        this.fetch[y * this.nx + x] = d * o.cellNm;
        if (d >= far) continue;
        let thick = 0;
        for (let q = d; q < d + Math.ceil((o.longestShadowNm * 2) / o.cellNm); q++)
          if (hit(x + dx * q, y + dy * q)) thick++;
        const reach = Math.min(o.longestShadowNm, thick * o.cellNm * 1.5 + o.cellNm),
          away = (d * o.cellNm) / reach;
        if (away < 1) shade[y * this.nx + x] = 0.75 * (1 - away) ** 0.8;
      }
    // Shadows have soft edges
    this.shadow = this.blur(this.blur(shade));
  }

  private raster() {
    const g = new Uint8Array(this.nx * this.ny),
      { box, cellNm, land } = this.o;
    for (let y = 0; y < this.ny; y++) {
      const lat = box.s + (y * cellNm) / 60,
        cuts: number[][] = [];
      for (const r of land) {
        const c: number[] = [];
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [x1, y1] = r[j]!,
            [x2, y2] = r[i]!;
          if (y1 > lat !== y2 > lat) c.push(((x2 - x1) * (lat - y1)) / (y2 - y1) + x1);
        }
        if (c.length) cuts.push(c.sort((a, b) => a - b));
      }
      const col = (lon: number) => ((lon - box.w) * 60 * this.k) / cellNm;
      for (const c of cuts)
        for (let i = 0; i + 1 < c.length; i += 2)
          for (let x = Math.max(0, Math.ceil(col(c[i]!))); x <= Math.min(this.nx - 1, Math.floor(col(c[i + 1]!))); x++)
            g[y * this.nx + x] = 1;
    }
    return g;
  }
  private blur(a: Float32Array) {
    const b = new Float32Array(a.length);
    for (let y = 0; y < this.ny; y++)
      for (let x = 0; x < this.nx; x++) {
        let sum = 0,
          n = 0;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++)
            if (x + i >= 0 && y + j >= 0 && x + i < this.nx && y + j < this.ny) {
              sum += a[(y + j) * this.nx + x + i]!;
              n++;
            }
        b[y * this.nx + x] = sum / n;
      }
    return b;
  }
  private read(a: Float32Array, p: LatLon) {
    const x = Math.max(0, Math.min(this.nx - 1.001, ((p.lon - this.o.box.w) * 60 * this.k) / this.o.cellNm)),
      y = Math.max(0, Math.min(this.ny - 1.001, ((p.lat - this.o.box.s) * 60) / this.o.cellNm)),
      i = Math.floor(x),
      j = Math.floor(y),
      c = (q: number, r: number) => a[(j + r) * this.nx + i + q]!;
    return mix(mix(c(0, 0), c(1, 0), x - i), mix(c(0, 1), c(1, 1), x - i), y - j);
  }

  /** What a sailor can work out beforehand: the broad wind, shadows and headlands. No puffs, because nobody can predict those. */
  expected: Field = (p, minutes) => {
    const w = this.o.base(p, minutes);
    let f = 1 - this.read(this.shadow, p);
    for (const z of this.o.zones ?? []) {
      const d = Math.hypot((p.lat - z.lat) * 60, (p.lon - z.lon) * 60 * this.k) / z.radiusNm;
      if (d < 1) f *= 1 + (z.boost - 1) * smooth(1 - d);
    }
    let speed = w.speed * f;
    if (this.o.hole) {
      const less = this.o.hole.at.speed(p, speed, this.o.hole.broad);
      f *= less / Math.max(speed, 0.01);
      speed = less;
    }
    return { direction: w.direction, speed: Math.max(0.3, speed), ...(w.gust ? { gust: w.gust * f } : {}) };
  };

  /** Only the speed, for painting thousands of points quickly. */
  speed(p: LatLon, minutes: number) {
    return this.detail(p, minutes, false).speed;
  }

  /** What is really there at this moment, puffs and holes included. */
  actual: Field = (p, minutes) => this.detail(p, minutes, true);

  private detail(p: LatLon, minutes: number, turn: boolean): Wind {
    const w = this.expected(p, minutes),
      { patchNm, box, from } = this.o,
      drift = (this.o.base(p, 0).speed * 0.6 * minutes) / 60; // puffs travel downwind, slower than the wind itself
    const x = ((p.lon - box.w) * 60 * this.k + sind(from) * drift) / patchNm,
      y = ((p.lat - box.s) * 60 + cosd(from) * drift) / patchNm,
      age = minutes / (patchNm * 25); // and they change shape as they go
    const n = noise(x, y, age, this.seed) * 0.75 + noise(x * 2.3 + 7, y * 2.3, age * 2, this.seed + 1) * 0.35,
      rough = 0.28 + 0.34 * Math.max(0, 1 - w.speed / 14), // light wind is far patchier than strong wind
      veer = !turn ? 0 : noise(x * 0.8 + 31, y * 0.8, age, this.seed + 2) * (8 + 12 * Math.max(0, 1 - w.speed / 12));
    return { direction: norm(w.direction + veer), speed: Math.max(0.2, w.speed * (1 + n * rough * 1.5)) };
  }

  /** Rough wave height in metres, from the wind and how much open water it has crossed. */
  waves(p: LatLon, wind: Wind) {
    const u = wind.speed * 0.5144,
      f = this.read(this.fetch, p) * 1852;
    return u < 0.5 ? 0 : ((0.283 * u * u) / 9.81) * Math.tanh(0.0125 * ((9.81 * f) / (u * u)) ** 0.42);
  }
}

/** Averages nearby readings, as a masthead reading does, so one sample can't mislead. */
export function around(field: Field, p: LatLon, minutes: number, radiusNm: number): Wind {
  let n = 0,
    e = 0,
    s = 0;
  const pts = [0, 90, 180, 270].map((a) => ({
    lat: p.lat + (cosd(a) * radiusNm) / 60,
    lon: p.lon + (sind(a) * radiusNm) / 60 / cosd(p.lat),
  }));
  for (const q of [p, ...pts]) {
    const w = field(q, minutes),
      v = vec(w.direction, w.speed);
    n += v.n;
    e += v.e;
    s += w.speed;
  }
  return { direction: mag({ n, e }) > 0.01 ? dir({ n, e }) : field(p, minutes).direction, speed: s / 5 };
}

/** Which way you would look for it: "left", "ahead" and so on, from the boat's heading. */
export function sideOf(heading: number, bearing: number) {
  const a = diff(bearing, heading),
    b = Math.abs(a);
  return b < 20
    ? 'ahead'
    : b > 150
      ? 'behind you'
      : `${b < 65 ? 'ahead to your' : b < 110 ? 'to your' : 'behind, to your'} ${a < 0 ? 'left' : 'right'}`;
}
