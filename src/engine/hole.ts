// The calm behind a big island: far less wind than the forecast shows, reaching tens of miles downwind.
// Its shape is a guess to study with: full strength behind the coast, soft edges, narrowing as wind fills in from both sides.
import { cosd, sind, type LatLon } from './geo.ts';
import type { Ring } from './plan.ts';

export type HoleOptions = {
  land: Ring[];
  /** Any point on the island that makes the hole. */
  island: LatLon;
  /** Compass direction the broad wind comes from. */
  from: number;
  /** How far it reaches downwind of the coast, in miles. */
  reachNm: number;
  /** Share of the broad wind left in the middle, 0 to 1. */
  left: number;
  /** How sharply each side bends inwards, in degrees. */
  inward: number;
};

const EDGE = 6; // miles over which the wind drops at the side of the hole
const smooth = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};
const around = (r: Ring, p: LatLon) => {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x1, y1] = r[j]!,
      [x2, y2] = r[i]!;
    if (y1 > p.lat !== y2 > p.lat && p.lon < ((x2 - x1) * (p.lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
};

export class Hole {
  private o: HoleOptions;
  private k: number;
  private shore: Float32Array; // how far downwind the coast lies, for each mile across the wind
  private lo: { u: number; v: number };
  private hi: { u: number; v: number };

  constructor(o: HoleOptions) {
    this.o = o;
    this.k = cosd(o.island.lat);
    const ring = o.land.find((r) => around(r, o.island));
    if (!ring) throw new Error('No island at that point');
    const pts = ring.map(([lon, lat]) => this.axes({ lat, lon }));
    this.lo = pts.reduce((a, b) => (b.v < a.v ? b : a));
    this.hi = pts.reduce((a, b) => (b.v > a.v ? b : a));
    this.shore = new Float32Array(Math.ceil(this.hi.v - this.lo.v) + 1).fill(-1e6);
    pts.forEach((b, i) => {
      const a = pts.at(i - 1)!,
        n = Math.max(1, Math.ceil(Math.abs(b.v - a.v) * 2));
      for (let q = 0; q <= n; q++) {
        const at = Math.round(a.v + ((b.v - a.v) * q) / n - this.lo.v);
        this.shore[at] = Math.max(this.shore[at]!, a.u + ((b.u - a.u) * q) / n);
      }
    });
  }
  /** Miles downwind (u) and across the wind (v) from the island point. */
  private axes(p: LatLon) {
    const n = (p.lat - this.o.island.lat) * 60,
      e = (p.lon - this.o.island.lon) * 60 * this.k,
      s = sind(this.o.from),
      c = cosd(this.o.from);
    return { u: -(e * s + n * c), v: e * c - n * s };
  }
  private place(u: number, v: number): LatLon {
    const s = sind(this.o.from),
      c = cosd(this.o.from);
    return {
      lat: this.o.island.lat + (-u * c - v * s) / 60,
      lon: this.o.island.lon + (-u * s + v * c) / 60 / this.k,
    };
  }

  /** 0 outside the hole, 1 in the middle of it. */
  strength(p: LatLon) {
    const { u, v } = this.axes(p),
      t = sind(this.o.inward) / cosd(this.o.inward),
      side = Math.min(v - this.lo.v - Math.max(0, u - this.lo.u) * t, this.hi.v - v - Math.max(0, u - this.hi.u) * t);
    if (side <= 0) return 0;
    const d = u - this.shore[Math.max(0, Math.min(this.shore.length - 1, Math.round(v - this.lo.v)))]!;
    if (d <= 0 || d >= this.o.reachNm) return 0; // over the land, upwind of it, or past the end
    return smooth(side / EDGE) * (1 - smooth((d / this.o.reachNm - 0.6) / 0.4));
  }

  /** The wind left at a place. It never adds wind, so a forecast that already shows the calm isn't counted twice. */
  speed(p: LatLon, speed: number, broad: number) {
    const s = this.strength(p);
    return s ? Math.min(speed, speed + (broad * this.o.left - speed) * s) : speed;
  }

  /** The two sides, for drawing. */
  sides(): [LatLon, LatLon][] {
    const t = sind(this.o.inward) / cosd(this.o.inward),
      r = this.o.reachNm;
    return [
      [this.place(this.lo.u, this.lo.v), this.place(this.lo.u + r, this.lo.v + r * t)],
      [this.place(this.hi.u, this.hi.v), this.place(this.hi.u + r, this.hi.v - r * t)],
    ];
  }
}
