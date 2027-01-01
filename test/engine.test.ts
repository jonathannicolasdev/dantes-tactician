import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBoat, loadPack, packProblems } from '../src/config.ts';
import { add, diff, dir, mag, rangeBearing, toMagnetic, toTrue, vec } from '../src/engine/geo.ts';
import { parsePosition, parseWind } from '../src/engine/parse.ts';
import { laylines, lineBias, pace, reefAdvice, routeToMark, shift } from '../src/engine/sailing.ts';

const boat = loadBoat('boats/dantes.json'),
  slack = { set: 0, speed: 0 };
const near = (a: number, b: number, tol = 0.6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not near ${b}`);

test('REGRESSION: starboard and port are not swapped (wind 052)', () => {
  const l = laylines(boat, { direction: 52, speed: 20 }, slack);
  near(l.starboard.heading, 4);
  near(l.port.heading, 100);
});
test('starboard tack always has the wind on the starboard side', () => {
  for (let d = 0; d < 360; d += 15)
    for (const up of [true, false]) {
      const l = laylines(boat, { direction: d, speed: 15 }, slack, up);
      assert.ok(diff(d, l.starboard.heading) > 0);
      assert.ok(diff(d, l.port.heading) < 0);
    }
});
test('leeway pushes away from the wind on both tacks', () => {
  const l = laylines(boat, { direction: 0, speed: 20 }, slack);
  near(l.starboard.track, 360 - 48 - 3);
  near(l.port.track, 48 + 3);
});
test('current bends the track the way it flows', () => {
  const l = laylines(boat, { direction: 0, speed: 20 }, { set: 90, speed: 2 });
  assert.ok(diff(l.port.track, 51) > 0);
  assert.ok(diff(l.starboard.track, 309) > 0);
});
test('routes really arrive at the mark, from all around the compass', () => {
  const from = { lat: 11.9, lon: 121.9 },
    current = { set: 225, speed: 1.6 },
    wind = { direction: 40, speed: 20 },
    seen = new Set<string>();
  for (let b = 0; b < 360; b += 7) {
    const to = {
      lat: from.lat + 0.05 * Math.cos((b * Math.PI) / 180),
      lon: from.lon + 0.05 * Math.sin((b * Math.PI) / 180),
    };
    const r = routeToMark(boat, from, to, wind, current),
      rb = rangeBearing(from, to);
    seen.add(r.kind);
    assert.notEqual(r.kind, 'unreachable');
    if (r.kind === 'beat' || r.kind === 'run') {
      const l = laylines(boat, wind, current, r.kind === 'beat');
      const end = add(
        vec(l.starboard.track, (l.starboard.sog * r.starboardMinutes) / 60),
        vec(l.port.track, (l.port.sog * r.portMinutes) / 60),
      );
      near(mag(end), rb.distanceNm, 0.05);
      near(Math.abs(diff(dir(end), rb.bearing)), 0, 1);
    }
  }
  assert.deepEqual([...seen].sort(), ['beat', 'direct', 'run']);
});
test('a current stronger than the boat is reported as unreachable', () => {
  const r = routeToMark(
    boat,
    { lat: 0, lon: 0 },
    { lat: 1, lon: 0 },
    { direction: 0, speed: 4 },
    { set: 180, speed: 5 },
  );
  assert.equal(r.kind, 'unreachable');
});
test('wind reports that should work', () => {
  const cases: [string, number, number, number?][] = [
    ['wind 33 from 052 gusting 42', 52, 33, 42],
    ['wind 33 from 052 g42', 52, 33, 42],
    ['33kts from 52', 52, 33],
    ['wind sw 25', 225, 25],
    ['wind ne 28 gusting 35', 45, 28, 35],
    ['wind 20 from 000', 0, 20],
    ['wind 20 from 360', 0, 20],
    ['wind 25 gusting 35 from 050', 50, 25, 35],
    ['wind 052 at 33', 52, 33],
    ['wind 18.5 from 050', 50, 18.5],
    ['wind 24kt 050', 50, 24],
  ];
  for (const [t, d, s, g] of cases) {
    const p = parseWind(t);
    assert.ok(p.ok, `${t}: ${p.ok ? '' : p.reason}`);
    assert.deepEqual([p.value.direction, p.value.speed, p.value.gust], [d, s, g], t);
  }
});
test('wind reports that must be refused, not guessed', () => {
  for (const t of [
    'wind',
    'wind 25',
    'wind 20 from 999',
    'wind 30 50',
    'wind 30 from 050 g20',
    'wind 300 from 050',
    'wind from 050',
    'wind 20-25 from 050',
    'wind ne sw 20',
  ])
    assert.equal(parseWind(t).ok, false, t);
});
test('explicit true and magnetic are read', () => {
  const p = parseWind('wind 20 from 050t');
  assert.ok(p.ok);
  assert.equal(p.value.reference, 'true');
  near(toMagnetic(50, -2.3), 52.3);
  near(toTrue(52.3, -2.3), 50);
});
test('positions', () => {
  const p = parsePosition('pos 14 26.2 121 45.8');
  assert.ok(p.ok);
  near(p.value.lat, 14.4367, 0.001);
  near(p.value.lon, 121.7633, 0.001);
  assert.equal(parsePosition('pos 14 75 121 45').ok, false);
  assert.equal(parsePosition('pos 95 121').ok, false);
});
test('reefing uses reported gusts and never invents them', () => {
  assert.equal(reefAdvice(boat, { direction: 0, speed: 24 }).level, 'REEF WATCH');
  assert.equal(reefAdvice(boat, { direction: 0, speed: 24, gust: 30 }).level, 'REEF');
  assert.equal(reefAdvice(boat, { direction: 0, speed: 33, gust: 42 }).level, 'DEEP REEF');
  assert.equal(reefAdvice(boat, { direction: 0, speed: 46 }).level, 'CONSIDER RETIRING');
});
test('line and gate bias respond to the wind', () => {
  assert.equal(lineBias(90, 0).favoured, 'even');
  assert.equal(lineBias(90, 10).favoured, 'right');
  assert.equal(lineBias(90, 350).favoured, 'left');
  assert.equal(lineBias(270, 0).looksReversed, true);
});
test('shifts head the correct tack', () => {
  assert.equal(shift(40, 50).headed, 'port');
  assert.equal(shift(40, 30).headed, 'starboard');
  assert.equal(shift(355, 5).degrees, 10);
});
test('pace', () => {
  near(pace(60, 10).requiredKts, 6, 0.01);
  near(pace(60, 12, 6).bufferHours!, 2, 0.01);
});
test('pack check catches copied coordinates', () => {
  const p = structuredClone(loadPack('packs/boracay-2026.json'));
  assert.deepEqual(packProblems(p), []);
  delete p.marks.tablas!.disputed;
  assert.match(packProblems(p).join(), /identical/);
});
