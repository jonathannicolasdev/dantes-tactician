import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadBoat, loadPack } from '../src/config.ts';
import { rangeBearing } from '../src/engine/geo.ts';
import { crossesLand, landDistance, onLand, planRoute, type Ring } from '../src/engine/plan.ts';

const boat = loadBoat('boats/dantes.json'),
  slack = { set: 0, speed: 0 };
const coast = JSON.parse(readFileSync('ui/coast.json', 'utf8')) as Record<'busuanga' | 'boracay', Ring[]>;
const pts = JSON.parse(readFileSync('ui/races.json', 'utf8')).points,
  pt = (k: string) => ({ name: pts[k][0] as string, lat: pts[k][1] as number, lon: pts[k][2] as number });
const start = { name: 'start', lat: 14.12, lon: 120.56 },
  golo = pt('golo'),
  approach = pt('approach'),
  m = loadPack('packs/busuanga-practice.json').marks.finish!,
  finish = { lat: m.lat, lon: m.lon };

test('coastline agrees with known places', () => {
  assert.ok(onLand({ lat: 13.78, lon: 120.17 }, coast.busuanga), 'Lubang');
  assert.ok(onLand({ lat: 13.1, lon: 120.8 }, coast.busuanga), 'Mindoro');
  assert.ok(onLand({ lat: 11.965, lon: 121.925 }, coast.boracay), 'Boracay');
  for (const p of [start, golo, approach, finish]) assert.ok(!onLand(p, coast.busuanga), JSON.stringify(p));
  assert.ok(crossesLand(start, finish, coast.busuanga), 'the straight line to the finish crosses land');
});
test('the planning point sits in the strait, about the published 31nm from the start', () => {
  assert.ok(Math.abs(rangeBearing(start, golo).distanceNm - 31) < 2);
  assert.ok(landDistance(golo, coast.busuanga) > 0.2);
});
test('the guide points give a clear race in typical northeast wind', () => {
  for (const d of [30, 45, 60, 75])
    for (const [a, b] of [
      [start, golo],
      [golo, approach],
      [approach, finish],
    ] as const)
      assert.ok(planRoute(boat, a, b, { direction: d, speed: 20 }, slack, coast.busuanga).clear, `${d} ${a.name}`);
});
test('steps join up, end at the mark and never cross land', () => {
  let kinds = new Set<string>(),
    clear = 0;
  for (let d = 0; d < 360; d += 15)
    for (const [a, b] of [
      [start, golo],
      [golo, approach],
      [approach, finish],
    ] as const) {
      const p = planRoute(boat, a, b, { direction: d, speed: 18 }, slack, coast.busuanga);
      kinds.add(p.kind);
      assert.deepEqual(p.steps.at(-1)!.to, b);
      assert.deepEqual(p.steps[0]!.from, a);
      p.steps.slice(1).forEach((s, i) => assert.deepEqual(s.from, p.steps[i]!.to));
      if (p.clear) {
        clear++;
        for (const s of p.steps) assert.ok(!crossesLand(s.from, s.to, coast.busuanga));
      }
    }
  assert.deepEqual([...kinds].sort(), ['beat', 'direct', 'run']);
  assert.ok(clear > 50, `${clear} of 72 clear`);
});
test('the last step is not bent when snapped to the mark', () => {
  const p = planRoute(
      boat,
      { lat: 11.925, lon: 121.88 },
      { lat: 11.96167, lon: 121.90667 },
      { direction: 40, speed: 18 },
      { set: 225, speed: 1.6 },
      coast.boracay,
    ),
    s = p.steps.at(-1)!;
  assert.ok(Math.abs(rangeBearing(s.from, s.to).distanceNm - s.distanceNm) < 0.05);
});
test('land in the way forces a different plan or an honest no', () => {
  const wall: Ring[] = [
      [
        [0.02, 0.03],
        [0.5, 0.03],
        [0.5, 0.04],
        [0.02, 0.04],
      ],
    ],
    w = { direction: 10, speed: 18 };
  const free = planRoute(boat, { lat: 0, lon: 0 }, { lat: 0.1, lon: 0 }, w, slack),
    p = planRoute(boat, { lat: 0, lon: 0 }, { lat: 0.1, lon: 0 }, w, slack, wall);
  assert.ok(free.clear);
  assert.ok(p.clear);
  assert.ok(p.steps.every((s) => !crossesLand(s.from, s.to, wall)));
  const box: Ring[] = [
    [
      [-1, 0.05],
      [1, 0.05],
      [1, 0.06],
      [-1, 0.06],
    ],
  ];
  assert.equal(planRoute(boat, { lat: 0, lon: 0 }, { lat: 0.1, lon: 0 }, w, slack, box).clear, false);
});
test('asking for more zigzags gives more turns, the same destination and the same distance', () => {
  const a = { lat: 11.95, lon: 121.855 },
    b = { lat: 11.975, lon: 121.878 },
    w = { direction: 42, speed: 16 };
  const [few, normal, lots] = [1, 2, 4].map((z) => planRoute(boat, a, b, w, slack, coast.boracay, z));
  assert.deepEqual(
    [few!, normal!, lots!].map((p) => p.steps.length),
    [2, 4, 8],
  );
  assert.ok(few!.minutes < normal!.minutes && normal!.minutes < lots!.minutes);
  for (const p of [few!, normal!, lots!]) {
    assert.ok(p.clear);
    assert.deepEqual(p.steps.at(-1)!.to, b);
    assert.ok(
      Math.abs(p.steps.reduce((n, s) => n + s.distanceNm, 0) - few!.steps.reduce((n, s) => n + s.distanceNm, 0)) < 0.01,
    );
  }
});
test('a boat almost on the mark still gets a step', () => {
  const p = planRoute(boat, { lat: 0, lon: 0 }, { lat: 0.00003, lon: 0 }, { direction: 0, speed: 16 }, slack);
  assert.ok(p.steps.length >= 1);
});
test('practice gybes: only on request, slower, and still arriving', () => {
  const a = { lat: 13.45, lon: 120.22 },
    b = { lat: 12.67, lon: 119.966 },
    w = { direction: 43, speed: 20 },
    go = (z: number, on: boolean, d = 43) =>
      planRoute(boat, a, b, { ...w, direction: d }, slack, coast.busuanga, z, on);
  assert.equal(go(4, false).steps.length, 1);
  assert.equal(go(1, true).steps.length, 1);
  const n = go(2, true),
    l = go(4, true);
  assert.deepEqual([n.steps.length, l.steps.length], [4, 8]);
  for (const p of [n, l]) {
    assert.ok(p.practice && p.clear && p.minutes > go(1, false).minutes);
    assert.deepEqual(p.steps.at(-1)!.to, b);
    const s = p.steps.at(-1)!;
    assert.ok(Math.abs(rangeBearing(s.from, s.to).distanceNm - s.distanceNm) < 0.3);
    p.steps.slice(1).forEach((q, i) => assert.notEqual(q.tack, p.steps[i]!.tack));
  }
});

test('practice turns work at every wind angle you could sail straight, on every stage', () => {
  const seen = new Set<string>();
  for (const [a, b] of [
    [start, golo],
    [golo, approach],
    [approach, finish],
  ] as const)
    for (const speed of [4, 12, 25])
      for (let direction = 0; direction < 360; direction += 10) {
        const go = (z: number) => planRoute(boat, a, b, { direction, speed }, slack, coast.busuanga, z, true),
          few = go(1),
          normal = go(2),
          lots = go(4),
          at = `${a.name} ${direction} ${speed}`;
        if (few.kind !== 'direct' || !few.clear) continue;
        assert.ok(normal.steps.length >= 4 && lots.steps.length > normal.steps.length, at);
        for (const p of [normal, lots]) {
          assert.ok(
            p.clear && p.minutes > few.minutes && p.minutes < few.minutes * 1.9,
            `${at} ${p.minutes / few.minutes}`,
          );
          const last = p.steps.at(-1)!;
          assert.ok(Math.abs(rangeBearing(last.from, last.to).distanceNm - last.distanceNm) < 0.3, at);
          p.steps.slice(1).forEach((q, i) => {
            if (q.tack !== p.steps[i]!.tack) seen.add(q.twa + p.steps[i]!.twa < 180 ? 'tack' : 'gybe');
          });
        }
      }
  assert.deepEqual([...seen].sort(), ['gybe', 'tack']);
});
