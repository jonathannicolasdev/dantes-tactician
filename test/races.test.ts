import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadBoat, loadPack } from '../src/config.ts';
import { rangeBearing, toTrue } from '../src/engine/geo.ts';
import { crossesLand, landDistance, onLand, planRoute, type Ring } from '../src/engine/plan.ts';
import { passedSouth, startOf, stopsFor, type Race } from '../ui/course.ts';
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8')),
  D = read('ui/races.json'),
  coast = read('ui/coast.json') as Record<string, Ring[]>,
  boat = loadBoat('boats/dantes.json');
const packs = {
  busuanga: loadPack('packs/busuanga-practice.json'),
  boracay: loadPack('packs/boracay-2026.json'),
} as const;
const stops = (r: Race, axis: number) => {
  const k = D.areas[r.area].pack as keyof typeof packs;
  return stopsFor(r, axis, packs[k].marks, D.points, coast[k]!);
};

test('every race can be sailed in its own wind without crossing land', () => {
  for (const r of D.races as Race[]) {
    const k = D.areas[r.area].pack as keyof typeof packs,
      land = coast[k]!,
      w = toTrue(r.wind[0], packs[k].magneticVariation),
      cur = r.calm ? { set: 0, speed: 0 } : packs[k].typicalCurrent;
    for (const z of [1, 2, 4]) {
      let from = startOf(r);
      assert.ok(!onLand(from, land), r.id);
      for (const s of stops(r, w)) {
        const p = planRoute(boat, from, s, { direction: w, speed: r.wind[1] }, cur, land, z);
        assert.ok(p.clear && p.kind !== 'unreachable', `${r.id} ${s.name} x${z}`);
        from = s;
      }
    }
  }
});
test('laid marks never end up on land, whatever the wind', () => {
  for (const r of (D.races as Race[]).filter((x) => x.area === 'boracay'))
    for (let a = 0; a < 360; a += 10)
      for (const s of stops(r, a)) assert.ok(!onLand(s, coast.boracay!), `${r.id} ${a} ${s.name}`);
});
test('Busuanga stages join up and match the whole race', () => {
  const S = (D.races as Race[]).filter((r) => /^bus-\d$/.test(r.id));
  assert.equal(S.length, 4);
  S.forEach((r, i) => {
    const end = stops(r, 0).at(-1)!;
    if (S[i + 1]) {
      assert.equal(r.next, S[i + 1]!.id);
      assert.ok(rangeBearing(end, startOf(S[i + 1]!)).distanceNm < 0.01);
    } else assert.match(end.name, /Finish/);
  });
  const all = stops(
    (D.races as Race[]).find((r) => r.id === 'bus-all')!,
    0,
  );
  assert.equal(passedSouth(all, { lat: 14.1, lon: 120.5 }), 0);
  assert.equal(passedSouth(all, { lat: 13, lon: 120 }), 1);
  assert.equal(passedSouth(all, { lat: 12.2, lon: 119.82 }), 2);
  for (const k of ['golo', 'calavite', 'apo', 'approach']) {
    const [, lat, lon] = D.points[k];
    assert.ok(landDistance({ lat, lon }, coast.busuanga!) > 0.2, k);
  }
});
test('Boracay courses follow the race data', () => {
  const legs = (id: string) => packs.boracay.courses[id]!.legs.map((l) => l.mark),
    mine = (id: string) =>
      (D.races as Race[])
        .find((r) => r.id === id)!
        .stops.slice(0, -1)
        .map((s) => s.split(' ')[0]!.replace('@', '').replace(/^ww$/, 'ww').replace(/^lw$/, 'mark2'));
  for (const [a, b] of [
    ['c8', '8'],
    ['c10', '10'],
  ] as const)
    assert.deepEqual(mine(a), legs(b));
  for (const n of ['1', '2', '3'])
    assert.deepEqual(
      mine('wl' + n).map((x) => (x === 'ww' ? 'mark1' : x)),
      legs('WL' + n),
    );
  assert.ok(crossesLand({ lat: 11.965, lon: 121.9 }, { lat: 11.965, lon: 121.95 }, coast.boracay!));
});
