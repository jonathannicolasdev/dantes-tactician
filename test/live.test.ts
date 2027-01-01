import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { request } from 'node:http';
import { afterEach, test } from 'node:test';
import { respond } from '../src/app.ts';
import { loadBoat, loadPack } from '../src/config.ts';
import { forecast, liveConditions, windGrid } from '../src/forecast.ts';
import { mapServer } from '../src/server.ts';
import { State } from '../src/state.ts';
import type { Ctx } from '../src/tactics.ts';

const now = Date.UTC(2027, 0, 1, 12),
  sec = now / 1000,
  p = { lat: 13.5, lon: 120.2 },
  real = globalThis.fetch;
afterEach(() => {
  delete process.env.OPENWEATHER_API_KEY;
  delete process.env.ALLOW_LIVE_DATA_WHILE_RACING;
  globalThis.fetch = real;
});
const meteo = (o = {}, u = {}) => ({
  current_units: { wind_speed_10m: 'kn', wind_gusts_10m: 'kn', ...u },
  current: { time: sec - 600, wind_speed_10m: 20.4, wind_direction_10m: 45, wind_gusts_10m: 28.6, ...o },
});
const sea = (o = {}, u = {}) => ({
  current_units: { ocean_current_velocity: 'km/h', ...u },
  current: { time: sec, ocean_current_velocity: 1.852, ocean_current_direction: 225, ...o },
});
const net = (w: unknown, m: unknown, seen: string[] = []) =>
  (async (u: any) => {
    seen.push(String(u));
    const b = String(u).includes('marine') ? m : w;
    if (b instanceof Error) throw b;
    if (typeof b === 'number') return new Response('{}', { status: b });
    return new Response(JSON.stringify(b));
  }) as typeof fetch;
const ctx = (): Ctx => ({
  boat: loadBoat('boats/dantes.json'),
  pack: loadPack('packs/busuanga-practice.json'),
  state: new State(),
  now: Date.now,
});

test('reads wind and current, converting the units the service reports', async () => {
  const l = await liveConditions(p, net(meteo(), sea()), now);
  assert.deepEqual(l.wind, { direction: 45, speed: 20, gust: 29 });
  assert.deepEqual(l.current, { set: 225, speed: 1 });
  assert.equal(l.at, now - 600000);
  assert.equal(
    (await liveConditions(p, net(meteo({ wind_speed_10m: 37.04 }, { wind_speed_10m: 'km/h' }), sea()), now)).wind.speed,
    20,
  );
});
test('refuses data it cannot trust', async () => {
  for (const w of [
    meteo({ wind_speed_10m: null }),
    meteo({ wind_direction_10m: 999 }),
    meteo({}, { wind_speed_10m: 'furlongs' }),
    meteo({ time: sec - 5 * 3600 }),
    {},
    500,
    new Error('boom'),
  ])
    await assert.rejects(liveConditions(p, net(w, sea()), now), /Live wind unavailable/);
});
test('wind still works without current', async () => {
  for (const m of [404, {}, sea({ ocean_current_velocity: null })]) {
    const l = await liveConditions(p, net(meteo(), m), now);
    assert.equal(l.current, undefined);
    assert.equal(l.wind.speed, 20);
  }
});
test('OpenWeather is used with a key, and the key never leaks', async () => {
  process.env.OPENWEATHER_API_KEY = 'sekret';
  const seen: string[] = [];
  const l = await liveConditions(p, net({ dt: sec, wind: { speed: 10, deg: 360 } }, sea(), seen), now);
  assert.equal(l.wind.speed, 19);
  assert.equal(l.wind.direction, 0);
  assert.equal(l.wind.gust, undefined);
  assert.match(seen[0]!, /openweathermap/);
  await assert.rejects(
    liveConditions(p, net(new Error('failed https://x?appid=sekret'), sea()), now),
    (e: Error) => !e.message.includes('sekret'),
  );
  await assert.rejects(liveConditions(p, net(401, sea()), now), /key was refused/);
});
test('forecast works without a key', async () => {
  const time = Array.from({ length: 24 }, (_, i) => sec + i * 3600),
    f = (v: number) => time.map(() => v);
  const t = await forecast(
    p,
    'Asia/Manila',
    net(
      {
        hourly_units: { wind_speed_10m: 'kn', wind_gusts_10m: 'kn' },
        hourly: { time, wind_speed_10m: f(18), wind_direction_10m: f(50), wind_gusts_10m: f(25) },
      },
      0,
    ),
  );
  assert.equal(t.split('\n').length, 9);
  assert.match(t, /Fri.* 20:00 +18kt from 050°T g25/);
});
test('the live command saves it, labelled as a model', async () => {
  const c = ctx();
  globalThis.fetch = net(meteo({ time: Math.floor(Date.now() / 1000) - 300 }), sea());
  assert.match(await respond(c, undefined, 'live'), /race area[\s\S]*Not measured/);
  assert.match(await respond(c, undefined, 'laylines'), /weather model[\s\S]*ocean-model/);
  c.state.set('mode', 'racing');
  assert.match(await respond(c, undefined, 'live'), /off in racing/);
  assert.match(await respond(c, undefined, 'forecast'), /off in racing/);
});
test('map server: local, read-only, and only its own pages', async () => {
  const c = ctx();
  let calls = 0;
  c.state.record('wind', { direction: 40, speed: 22 }, 'skipper', Date.now());
  const s = mapServer(
    c,
    async () => {
      calls++;
      return { wind: { direction: 45, speed: 20 }, at: Date.now(), source: 'Test model' };
    },
    async () => ({ lats: [], lons: [], times: [], at: 0, source: '', speed: [], dir: [], gust: [] }),
  );
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as AddressInfo).port;
  const go = (path: string, method = 'GET', host = `localhost:${port}`) =>
    new Promise<{ code: number; body: string }>((ok, no) => {
      const r = request({ port, host: '127.0.0.1', path, method, headers: { host } }, (x) => {
        let b = '';
        x.on('data', (d) => (b += d)).on('end', () => ok({ code: x.statusCode!, body: b }));
      });
      r.on('error', no);
      r.end();
    });
  try {
    assert.equal(JSON.parse((await go('/api/state')).body).wind.value.speed, 22);
    assert.match((await go('/')).body, /Dantes tactician/);
    assert.equal((await go('/api/state', 'GET', 'evil.example')).code, 403);
    assert.equal((await go('/api/state', 'GET', 'localhost.evil.example')).code, 403);
    for (const m of ['POST', 'PUT', 'DELETE']) assert.equal((await go('/api/state', m)).code, 405);
    for (const f of ['/.env', '/../.env', '/src/bot.ts', '/%2e%2e/.env', '/tactician.db'])
      assert.equal((await go(f)).code, 404, f);
    assert.equal((await go('/api/live?lat=13.51&lon=120.2')).code, 200);
    await go('/api/live?lat=13.52&lon=120.21');
    assert.equal(calls, 1);
    for (const q of ['', '?lat=x&lon=1', '?lat=999&lon=1']) assert.equal((await go('/api/live' + q)).code, 400, q);
    assert.equal((await go('/api/grid?area=busuanga')).code, 200);
    for (const a of ['', '?area=x', '?area=constructor']) assert.equal((await go('/api/grid' + a)).code, 400, a);
    c.state.set('mode', 'racing');
    assert.equal((await go('/api/live?lat=13.5&lon=120.2')).code, 403);
    assert.equal((await go('/api/grid?area=busuanga')).code, 403);
  } finally {
    s.close();
  }
});

test('area forecast: shaped for the search, and refused if anything is off', async () => {
  const box = { w: 119, e: 121, s: 12, n: 14 },
    time = Array.from({ length: 72 }, (_, i) => sec + i * 3600),
    one = (v: number) => ({
      hourly_units: { wind_speed_10m: 'kn', wind_gusts_10m: 'kn' },
      hourly: {
        time,
        wind_speed_10m: time.map(() => v),
        wind_direction_10m: time.map(() => 45),
        wind_gusts_10m: time.map(() => v + 5),
      },
    });
  const g = await windGrid(box, 3, 2, net([1, 2, 3, 4, 5, 6].map(one), 0), now);
  assert.deepEqual(g.speed[0], [
    [1, 2],
    [3, 4],
    [5, 6],
  ]);
  assert.deepEqual(g.lats, [12, 13, 14]);
  assert.equal(g.times[1], 60);
  for (const bad of [[one(1)], one(1), 500, [1, 2, 3, 4, 5, 6].map(() => ({ hourly: {} }))])
    await assert.rejects(windGrid(box, 3, 2, net(bad, 0), now), /Live forecast unavailable/);
});
