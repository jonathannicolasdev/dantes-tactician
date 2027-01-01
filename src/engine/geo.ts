// All directions inside the engine are degrees TRUE, all speeds knots.
export type Vec = { n: number; e: number };
export type LatLon = { lat: number; lon: number };

const RAD = Math.PI / 180;
export const norm = (d: number) => ((d % 360) + 360) % 360;
/** Signed smallest turn from b to a: -180..180, positive = clockwise. */
export const diff = (a: number, b: number) => norm(a - b + 180) - 180;
export const cosd = (d: number) => Math.cos(d * RAD);
export const sind = (d: number) => Math.sin(d * RAD);
export const vec = (dir: number, mag: number): Vec => ({ n: mag * cosd(dir), e: mag * sind(dir) });
export const add = (a: Vec, b: Vec): Vec => ({ n: a.n + b.n, e: a.e + b.e });
export const mag = (v: Vec) => Math.hypot(v.n, v.e);
export const dir = (v: Vec) => norm(Math.atan2(v.e, v.n) / RAD);

/** Great-circle distance and initial bearing. */
export function rangeBearing(a: LatLon, b: LatLon) {
  const dLat = (b.lat - a.lat) * RAD,
    dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + cosd(a.lat) * cosd(b.lat) * Math.sin(dLon / 2) ** 2;
  const distanceNm = 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
  const y = Math.sin(dLon) * cosd(b.lat);
  const x = cosd(a.lat) * sind(b.lat) - sind(a.lat) * cosd(b.lat) * Math.cos(dLon);
  return { distanceNm, bearing: norm(Math.atan2(y, x) / RAD) };
}

// Variation: east positive, west negative. Magnetic = true - variation.
export const toMagnetic = (t: number, variation: number) => norm(t - variation);
export const toTrue = (m: number, variation: number) => norm(m + variation);
