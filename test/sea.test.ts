import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadBoat } from '../src/config.ts';
import { fastest, sailPath, timeThrough, Water } from '../src/engine/isochrone.ts';
import type { Ring } from '../src/engine/plan.ts';
import { around, Sea, sideOf } from '../src/engine/sea.ts';

const boat = loadBoat('boats/dantes.json'),
  slack = { set: 0, speed: 0 },
  D = JSON.parse(readFileSync('ui/races.json', 'utf8')),
  coast = JSON.parse(readFileSync('ui/coast.json', 'utf8')) as Record<string, Ring[]>;
const make = (area: string, speed: number, from = 43, seed = 1) => {
  const a = D.areas[area];
  return new Sea({
    box: a.chart,
    land: coast[a.pack]!,
    base: () => ({ direction: from, speed }),
    from,
    ...a.sea,
    seed,
  });
};
const west = (lat: number, lon: number, nm: number) => ({ lat, lon: lon - nm / 60 / Math.cos((lat * Math.PI) / 180) });

test('wind is weak behind land and comes back further out', () => {
  const s = make('busuanga', 16),
    coastLon = 120.72,
    at = [1, 5, 10, 20, 35].map((d) => s.expected(west(13.1, coastLon, d), 0).speed);
  assert.ok(at[0]! < 7, `close: ${at}`);
  for (let i = 1; i < 4; i++) assert.ok(at[i]! > at[i - 1]!, `${at}`);
  assert.ok(at[4]! > 15, `far out: ${at}`);
});
test('the shadow moves to the other side when the wind does', () => {
  const p = { lat: 11.965, lon: 121.91 };
  assert.ok(make('boracay', 15, 80).expected(p, 0).speed < 12);
  assert.ok(make('boracay', 15, 260).expected(p, 0).speed > 14);
});
test('light wind has real holes and puffs, strong wind is steadier', () => {
  const spread = (speed: number) => {
    const s = make('boracay', speed),
      v: number[] = [];
    for (let i = 0; i < 40; i++)
      for (let j = 0; j < 30; j++) v.push(s.actual({ lat: 11.9 + i * 0.002, lon: 121.8 + j * 0.002 }, 0).speed / speed);
    v.sort((a, b) => a - b);
    return [v[60]!, v.reduce((a, b) => a + b) / v.length, v[1140]!];
  };
  const light = spread(6),
    strong = spread(25);
  assert.ok(light[0]! < 0.6 && light[2]! > 1.35, `${light}`);
  assert.ok(strong[2]! - strong[0]! < light[2]! - light[0]!);
  for (const m of [light[1]!, strong[1]!]) assert.ok(Math.abs(m - 1) < 0.12, `average ${m}`);
});
test('puffs drift downwind, and the same seed gives the same sea', () => {
  const s = make('boracay', 12, 0),
    p = { lat: 11.95, lon: 121.83 },
    t = 3,
    d = (12 * 0.6 * t) / 60 / 60;
  let moved = 0,
    still = 0;
  for (let i = 0; i < 60; i++) {
    const q = { lat: p.lat + (i % 8) * 0.003, lon: p.lon + Math.floor(i / 8) * 0.003 },
      was = s.actual(q, 0).speed;
    moved += Math.abs(s.actual({ lat: q.lat - d, lon: q.lon }, t).speed - was);
    still += Math.abs(s.actual(q, t).speed - was);
  }
  assert.ok(moved < still, `${moved} ${still}`);
  assert.deepEqual(make('boracay', 12).actual(p, 5), make('boracay', 12).actual(p, 5));
  assert.notDeepEqual(make('boracay', 12, 43, 1).actual(p, 5), make('boracay', 12, 43, 2).actual(p, 5));
});
test('waves grow with wind and open water', () => {
  const s = make('busuanga', 20),
    near = west(13.1, 120.72, 2),
    far = west(13.1, 120.72, 45),
    w = (speed: number) => ({ direction: 43, speed });
  assert.ok(s.waves(far, w(20)) > s.waves(near, w(20)));
  assert.ok(s.waves(far, w(30)) > s.waves(far, w(12)));
  assert.ok(s.waves(far, w(20)) > 0.5 && s.waves(far, w(20)) < 4);
  assert.equal(s.waves(far, w(0)), 0);
});
test('a hole slows the boat but never traps it', () => {
  const a = { lat: 0, lon: 0 },
    b = { lat: 0.1, lon: 0 },
    hole = (p: { lat: number }) => ({ direction: 90, speed: p.lat > 0.03 && p.lat < 0.06 ? 0.3 : 14 }),
    x = sailPath(boat, [a, b], 0, hole, slack, 0.2),
    y = sailPath(boat, [a, b], 0, () => ({ direction: 90, speed: 14 }), slack, 0.2);
  assert.ok(x.minutes > y.minutes * 3 && Number.isFinite(x.minutes));
  x.log.slice(1).forEach((q, i) => assert.ok(q.minutes > x.log[i]!.minutes));
  assert.ok(Math.abs(x.log.at(-1)!.nm - 6) < 0.05);
  assert.ok(x.stuck > 0 && y.stuck === 0);
});
test('going wide round a wind shadow beats the straight line, and the search finds it', () => {
  const a = D.areas.busuanga,
    s = make('busuanga', 9),
    from = { lat: 13.3, lon: 120.42 },
    to = { lat: 12.85, lon: 120.68 },
    water = new Water(a.chart, coast.busuanga!, a.margin, [{ lat: 12.67, lon: 120.43, radiusNm: 8 }]);
  const straight = timeThrough(boat, [from, to], 0, s.expected, slack),
    f = fastest(boat, from, to, 0, s.expected, slack, water)!;
  console.log(`straight ${straight.toFixed(0)} min, wide ${f.minutes.toFixed(0)} min`);
  assert.ok(f && f.minutes < straight * 0.97, `${f?.minutes} ${straight}`);
});
test('directions are described from the boat', () => {
  assert.equal(sideOf(200, 205), 'ahead');
  assert.equal(sideOf(0, 300), 'ahead to your left');
  assert.equal(sideOf(350, 90), 'to your right');
  assert.equal(sideOf(0, 180), 'behind you');
  assert.ok(around(() => ({ direction: 10, speed: 5 }), { lat: 0, lon: 0 }, 0, 1).speed === 5);
});
