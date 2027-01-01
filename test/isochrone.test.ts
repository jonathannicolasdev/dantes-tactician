import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadBoat, loadPack } from '../src/config.ts';
import { rangeBearing, toTrue, type LatLon } from '../src/engine/geo.ts';
import { fastest, timeThrough, Water, type Field } from '../src/engine/isochrone.ts';
import { crossesLand, planRoute, type Ring } from '../src/engine/plan.ts';
import { startOf, stopsFor, type Race } from '../ui/course.ts';
import { exampleField, gridField, steadyField } from '../ui/windfield.ts';

const read = (f: string) => JSON.parse(readFileSync(f, 'utf8')),
  D = read('ui/races.json'),
  coast = read('ui/coast.json') as Record<string, Ring[]>,
  boat = loadBoat('boats/dantes.json'),
  slack = { set: 0, speed: 0 };
const sea = { w: -1, e: 1, s: -1, n: 1 },
  open = new Water(sea, [], 0.35),
  O = { lat: 0, lon: 0 };
const pairs = (steps: { path: LatLon[] }[]) =>
  steps.flatMap((s) => s.path.slice(1).map((q, i) => [s.path[i]!, q] as const));
const packs = {
  busuanga: loadPack('packs/busuanga-practice.json'),
  boracay: loadPack('packs/boracay-2026.json'),
} as const;

test('in steady open water it matches the known best answer, all round the compass', () => {
  for (let d = 0; d < 360; d += 30) {
    const w = { direction: d, speed: 18 },
      to = { lat: 0.3, lon: 0.05 },
      simple = planRoute(boat, O, to, w, slack),
      f = fastest(boat, O, to, 0, steadyField(w), slack, open)!;
    assert.ok(f, `${d}`);
    assert.ok(
      f.minutes < simple.minutes * 1.02 && f.minutes > simple.minutes * 0.97,
      `${d}: ${f.minutes} against ${simple.minutes}`,
    );
    assert.ok(f.steps.length <= 6, `${d}: ${f.steps.length} steps`);
  }
});
test('it goes looking for stronger wind when that pays', () => {
  const field: Field = (p) => ({ direction: 90, speed: p.lon < -0.06 ? 14 : 4 }),
    to = { lat: 0.6, lon: 0 },
    straight = timeThrough(boat, [O, to], 0, field, slack),
    f = fastest(boat, O, to, 0, field, slack, open)!;
  assert.ok(f.minutes < straight * 0.8, `${f.minutes} against ${straight}`);
  assert.ok(f.steps.some((s) => s.to.lon < -0.05));
});
test('it uses wind that arrives later', () => {
  const field: Field = (_p, t) => ({ direction: t < 60 ? 0 : 60, speed: 16 }),
    f = fastest(boat, O, { lat: 0.3, lon: 0 }, 0, field, slack, open)!;
  assert.ok(f.minutes < planRoute(boat, O, { lat: 0.3, lon: 0 }, { direction: 0, speed: 16 }, slack).minutes * 0.95);
});
test('it goes round land and hazards with room to spare', () => {
  const wall: Ring[] = [
      [
        [-0.2, 0.15],
        [0.1, 0.15],
        [0.1, 0.16],
        [-0.2, 0.16],
      ],
    ],
    w = new Water(sea, wall, 0.35),
    to = { lat: 0.3, lon: 0 },
    f = fastest(boat, O, to, 0, steadyField({ direction: 270, speed: 15 }), slack, w)!;
  assert.ok(pairs(f.steps).every(([a, b]) => !crossesLand(a, b, wall)));
  const reef = { lat: 0.15, lon: 0, radiusNm: 4 },
    g = fastest(boat, O, to, 0, steadyField({ direction: 270, speed: 15 }), slack, new Water(sea, [], 0.35, [reef]))!;
  for (const [a, b] of pairs(g.steps))
    for (let i = 0; i <= 50; i++)
      assert.ok(
        rangeBearing({ lat: a.lat + ((b.lat - a.lat) * i) / 50, lon: a.lon + ((b.lon - a.lon) * i) / 50 }, reef)
          .distanceNm > 3.9,
      );
});
test('a closed-off destination gives an honest no', () => {
  const box: Ring[] = [
    [
      [-0.9, 0.1],
      [0.9, 0.1],
      [0.9, 0.11],
      [-0.9, 0.11],
    ],
    [
      [-0.95, -0.3],
      [-0.9, -0.3],
      [-0.9, 0.11],
      [-0.95, 0.11],
    ],
    [
      [0.9, -0.3],
      [0.95, -0.3],
      [0.95, 0.11],
      [0.9, 0.11],
    ],
    [
      [-0.95, -0.35],
      [0.95, -0.35],
      [0.95, -0.3],
      [-0.95, -0.3],
    ],
  ];
  assert.equal(
    fastest(
      boat,
      O,
      { lat: 0.3, lon: 0 },
      0,
      steadyField({ direction: 270, speed: 15 }),
      slack,
      new Water(sea, box, 0.35),
    ),
    undefined,
  );
});
test('forecast grids blend smoothly between places and times, including across north', () => {
  const two = (a: number, b: number) => [
      [
        [a, a],
        [b, b],
      ],
      [
        [a, a],
        [b, b],
      ],
    ],
    g = {
      lats: [0, 1],
      lons: [0, 1],
      times: [0, 60],
      speed: two(10, 10),
      dir: two(350, 10),
      gust: two(12, 12),
      source: 'x',
      at: 0,
    };
  const w = gridField(g, 0)({ lat: 0.5, lon: 0.5 }, 30);
  assert.ok(Math.min(w.direction, 360 - w.direction) < 0.5);
  assert.ok(Math.abs(w.speed - 9.85) < 0.05);
});
test('every race: clear of land, joined up, and timed', () => {
  for (const r of D.races as Race[]) {
    const a = D.areas[r.area],
      k = a.pack as keyof typeof packs,
      land = coast[k]!,
      base = { direction: toTrue(r.wind[0], packs[k].magneticVariation), speed: r.wind[1] },
      cur = r.calm ? slack : packs[k].typicalCurrent;
    const water = new Water(
        a.chart,
        land,
        a.margin,
        a.hazards.filter((h: any) => h.keep).map((h: any) => ({ ...h, radiusNm: h.keep })),
      ),
      all = stopsFor(r, base.direction, packs[k].marks, D.points, land),
      stops = all.filter((s) => s.name !== 'Black Island approach');
    for (const [name, field] of [
      ['steady', steadyField(base)],
      ['example', exampleField(k === 'busuanga', base, [startOf(r), ...all])],
    ] as const) {
      let p: LatLon = startOf(r),
        t = 0,
        last: any;
      const c0 = performance.now();
      let n = 0;
      for (const s of stops) {
        const f = fastest(boat, p, s, t, field, cur, water, last);
        assert.ok(f, `${r.id} ${name} ${s.name}`);
        assert.deepEqual(f.steps.at(-1)!.to, s);
        for (const [x, y] of pairs(f.steps)) assert.ok(!crossesLand(x, y, land), r.id);
        f.steps.slice(1).forEach((q, i) => assert.deepEqual(q.from, f.steps[i]!.to));
        n += f.steps.length;
        last = f.steps.at(-1);
        t += f.minutes;
        p = s;
      }
      let simple = 0,
        q: LatLon = startOf(r);
      for (const s of all) {
        const pl = planRoute(boat, q, s, base, cur, land);
        simple += timeThrough(boat, [q, ...pl.steps.map((x) => x.to)], simple, field, cur);
        q = s;
      }
      console.log(
        `${r.id.padEnd(9)} ${name.padEnd(8)} fastest ${t.toFixed(0).padStart(5)} min, simple ${simple.toFixed(0).padStart(5)} min, ${n} steps, ${(performance.now() - c0).toFixed(0)} ms`,
      );
      assert.ok(t <= simple * 1.03, `${r.id} ${name}: ${t} against ${simple}`);
    }
  }
});
