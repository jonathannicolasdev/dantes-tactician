// Turns a race description into real positions. Pure, so it can be tested without a browser.
import type { Pack } from '../src/config.ts';
import { cosd, rangeBearing, sind, type LatLon } from '../src/engine/geo.ts';
import { crossesLand, onLand, type Ring } from '../src/engine/plan.ts';

export type Race = {
  id: string;
  area: string;
  group?: string;
  name: string;
  about: string;
  start: [number, number];
  stops: string[];
  wind: [number, number, number];
  south?: boolean;
  calm?: boolean;
  next?: string;
};
export type Stop = LatLon & { name: string; side?: 'port' | 'starboard'; guide?: boolean; soft?: boolean };
export const startOf = (r: Race): LatLon => ({ lat: r.start[0], lon: r.start[1] });

/** "ww 2" = windward mark 2 miles upwind, "lw 0.4" = leeward mark, "finish" = the start line, "@id" = mark in the race pack, otherwise a guide point. */
export function stopsFor(
  r: Race,
  axis: number,
  marks: Pack['marks'],
  points: Record<string, [string, number, number]>,
  land: Ring[],
): Stop[] {
  const from = startOf(r);
  const laid = (name: string, d: number): Stop => {
    const p = { lat: from.lat + (d / 60) * cosd(axis), lon: from.lon + ((d / 60) * sind(axis)) / cosd(from.lat) };
    return d > 0.3 && (onLand(p, land) || crossesLand(from, p, land)) ? laid(name, d * 0.8) : { name, ...p };
  };
  return r.stops.map((text) => {
    const [id = '', a, b] = text.split(' '),
      side = [a, b].find((x) => x === 'port' || x === 'starboard') as Stop['side'],
      extra = side ? { side } : {};
    if (id === 'ww') return { ...laid('Windward mark', Number(a)), ...extra };
    if (id === 'lw') return { ...laid('Leeward mark', Number(a)), ...extra };
    if (id === 'finish') return { name: 'Finish', ...from };
    if (id[0] === '@') {
      const m = marks[id.slice(1)];
      if (!m || m.disputed) throw new Error(`${r.id}: mark ${id} can't be used`);
      return { name: m.name.replace(' (wreck buoy)', ''), lat: m.lat, lon: m.lon, ...extra };
    }
    const p = points[id];
    if (!p) throw new Error(`${r.id}: unknown point ${id}`);
    return { name: p[0], lat: p[1], lon: p[2], guide: true, ...(id === 'approach' ? { soft: true } : {}) }; // soft = only there to help the simple route past land
  });
}
/** Southbound races: how many stops are already behind the boat. */
export const passedSouth = (stops: Stop[], boat: LatLon) => {
  let n = 0;
  while (n < stops.length - 1 && (stops[n]!.lat > boat.lat + 0.004 || rangeBearing(stops[n]!, boat).distanceNm < 0.3))
    n++;
  return n;
};
