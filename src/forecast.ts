// Weather from the internet. OpenWeather if you have a key, otherwise Open-Meteo, which needs none (non-commercial use).
// These are computer-model values near a position, never measurements from the boat. Directions are true.
import { norm, type LatLon } from './engine/geo.ts';
import { NeedInfo } from './tactics.ts';

type Get = typeof fetch;
export type Live = {
  wind: { direction: number; speed: number; gust?: number };
  at: number;
  source: string;
  current?: { set: number; speed: number };
};
const KNOTS: Record<string, number> = {
  kn: 1,
  'km/h': 1 / 1.852,
  'm/s': 3600 / 1852,
  'mp/h': 1609.344 / 1852,
  mph: 1609.344 / 1852,
};
const num = (x: unknown, lo: number, hi: number) => {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < lo || x > hi) throw new Error('unexpected data');
  return x;
};
// Converts using the unit the service says it sent, and refuses a unit it doesn't know.
const knots = (x: unknown, unit: unknown) => {
  const k = KNOTS[String(unit)];
  if (!k) throw new Error('unexpected units');
  return num(x, 0, 400) * k;
};

async function json(get: Get, url: string): Promise<any> {
  const r = await get(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(r.status === 401 ? 'the weather key was refused' : `HTTP ${r.status}`);
  return r.json();
}
// Error text never includes the address, because it can hold your key.
const reason = (e: unknown) =>
  e instanceof Error && /^(HTTP \d+|unexpected (data|units)|the weather key was refused)$/.test(e.message)
    ? e.message
    : 'no connection';
const q = (p: LatLon, more: Record<string, string>) =>
  new URLSearchParams({ latitude: p.lat.toFixed(4), longitude: p.lon.toFixed(4), timeformat: 'unixtime', ...more });

export async function liveConditions(p: LatLon, get: Get = fetch, now = Date.now()): Promise<Live> {
  const key = process.env.OPENWEATHER_API_KEY;
  const wind = async (): Promise<Live> => {
    if (key) {
      const d = await json(
        get,
        `https://api.openweathermap.org/data/2.5/weather?${new URLSearchParams({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), units: 'metric', appid: key })}`,
      );
      const speed = knots(d.wind?.speed, 'm/s');
      return {
        wind: {
          direction: norm(num(d.wind?.deg, 0, 360)),
          speed: Math.round(speed),
          ...(d.wind.gust !== undefined ? { gust: Math.round(Math.max(speed, knots(d.wind.gust, 'm/s'))) } : {}),
        },
        at: num(d.dt, 1e9, 1e10) * 1000,
        source: 'OpenWeather model',
      };
    }
    const d = await json(
      get,
      `https://api.open-meteo.com/v1/forecast?${q(p, { current: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m', wind_speed_unit: 'kn' })}`,
    );
    const c = d.current ?? {},
      u = d.current_units ?? {},
      speed = knots(c.wind_speed_10m, u.wind_speed_10m);
    return {
      wind: {
        direction: norm(num(c.wind_direction_10m, 0, 360)),
        speed: Math.round(speed),
        ...(typeof c.wind_gusts_10m === 'number'
          ? { gust: Math.round(Math.max(speed, knots(c.wind_gusts_10m, u.wind_gusts_10m))) }
          : {}),
      },
      at: num(c.time, 1e9, 1e10) * 1000,
      source: 'Open-Meteo model',
    };
  };
  // The current is a bonus: the wind is still useful without it.
  const water = async () => {
    const d = await json(
        get,
        `https://marine-api.open-meteo.com/v1/marine?${q(p, { current: 'ocean_current_velocity,ocean_current_direction' })}`,
      ),
      c = d.current,
      u = d.current_units;
    return {
      set: norm(num(c.ocean_current_direction, 0, 360)),
      speed: Math.round(num(knots(c.ocean_current_velocity, u.ocean_current_velocity), 0, 8) * 10) / 10,
    };
  };
  const [w, c] = await Promise.allSettled([wind(), water()]);
  if (w.status === 'rejected') throw new NeedInfo(`Live wind unavailable (${reason(w.reason)}).`);
  const live = { ...w.value, at: Math.min(w.value.at, now), ...(c.status === 'fulfilled' ? { current: c.value } : {}) };
  if (now - live.at > 3 * 3.6e6) throw new NeedInfo('Live wind unavailable (the service sent old data).');
  return live;
}

/** Hourly wind over a whole race area for the next three days, for the fastest-route search. Always Open-Meteo. */
export async function windGrid(
  box: { w: number; e: number; s: number; n: number },
  rows: number,
  cols: number,
  get: Get = fetch,
  now = Date.now(),
) {
  const line = (a: number, b: number, n: number) =>
      Array.from({ length: n }, (_, i) => +(a + ((b - a) * i) / (n - 1)).toFixed(3)),
    lats = line(box.s, box.n, rows),
    lons = line(box.w, box.e, cols);
  const spots = lats.flatMap((lat) => lons.map((lon) => [lat, lon] as const));
  try {
    const d = await json(
      get,
      `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({ latitude: spots.map((x) => x[0]).join(), longitude: spots.map((x) => x[1]).join(), hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m', forecast_hours: '72', wind_speed_unit: 'kn', timeformat: 'unixtime' })}`,
    );
    if (!Array.isArray(d) || d.length !== spots.length) throw new Error('unexpected data');
    const times = d[0].hourly.time.map((t: unknown) => Math.round((num(t, 1e9, 1e10) * 1000 - now) / 60000));
    if (times.length < 24) throw new Error('unexpected data');
    const cube = (f: (x: any, k: number) => number) =>
      times.map((_: number, k: number) => lats.map((_a, i) => lons.map((_b, j) => f(d[i * cols + j], k))));
    return {
      lats,
      lons,
      times,
      at: now,
      source: 'Open-Meteo forecast',
      speed: cube((x, k) => +knots(x.hourly.wind_speed_10m[k], x.hourly_units.wind_speed_10m).toFixed(1)),
      dir: cube((x, k) => num(x.hourly.wind_direction_10m[k], 0, 360)),
      gust: cube((x, k) => +knots(x.hourly.wind_gusts_10m[k], x.hourly_units.wind_gusts_10m).toFixed(1)),
    };
  } catch (e) {
    throw new NeedInfo(`Live forecast unavailable (${reason(e)}).`);
  }
}

/** Next 24 hours, every three hours. */
export async function forecast(p: LatLon, tz: string, get: Get = fetch) {
  const key = process.env.OPENWEATHER_API_KEY;
  let rows: { t: number; s: number; d: number; g?: number }[];
  try {
    if (key) {
      const d = await json(
        get,
        `https://api.openweathermap.org/data/2.5/forecast?${new URLSearchParams({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), units: 'metric', cnt: '8', appid: key })}`,
      );
      rows = d.list.map((e: any) => ({
        t: num(e.dt, 1e9, 1e10),
        s: knots(e.wind?.speed, 'm/s'),
        d: num(e.wind?.deg, 0, 360),
        ...(e.wind.gust !== undefined ? { g: knots(e.wind.gust, 'm/s') } : {}),
      }));
    } else {
      const d = await json(
          get,
          `https://api.open-meteo.com/v1/forecast?${q(p, { hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m', forecast_hours: '24', wind_speed_unit: 'kn' })}`,
        ),
        h = d.hourly,
        u = d.hourly_units;
      rows = h.time
        .map((t: number, i: number) => ({
          t: num(t, 1e9, 1e10),
          s: knots(h.wind_speed_10m[i], u.wind_speed_10m),
          d: num(h.wind_direction_10m[i], 0, 360),
          g: knots(h.wind_gusts_10m[i], u.wind_gusts_10m),
        }))
        .filter((_: unknown, i: number) => i % 3 === 0);
    }
  } catch (e) {
    throw new NeedInfo(`Forecast unavailable (${reason(e)}).`);
  }
  const when = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return [
    `🌬 Forecast from ${key ? 'OpenWeather' : 'Open-Meteo'}, near ${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`,
    ...rows.map(
      (r) =>
        `${when.format(r.t * 1000)}  ${Math.round(r.s)}kt from ${String(Math.round(r.d) % 360).padStart(3, '0')}°T${r.g !== undefined ? ` g${Math.round(r.g)}` : ''}`,
    ),
  ].join('\n');
}
