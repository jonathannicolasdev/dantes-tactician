import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Hole } from '../src/engine/hole.ts';
import type { Ring } from '../src/engine/plan.ts';
import { Sea } from '../src/engine/sea.ts';

const A = JSON.parse(readFileSync('ui/races.json', 'utf8')).areas.busuanga,
  land = (JSON.parse(readFileSync('ui/coast.json', 'utf8')) as Record<string, Ring[]>).busuanga!,
  make = (from = 43, reachNm = 70, left = 0.33) =>
    new Hole({ land, island: A.hole, from, reachNm, left, inward: A.hole.inward });
const sheltered = { lat: 13.0, lon: 120.4 },
  offshore = { lat: 13.0, lon: 119.7 },
  farDown = { lat: 12.25, lon: 120.3 };

test('the hole sits behind Mindoro, and the open sea to the west keeps its wind', () => {
  const h = make();
  assert.ok(h.strength(sheltered) > 0.95);
  assert.equal(h.strength(offshore), 0);
  assert.equal(h.strength({ lat: 13.6, lon: 120.1 }), 0); // north of the island
  assert.equal(h.strength({ lat: 13.0, lon: 120.95 }), 0); // on the island
});
test('its edge matches the forecast map it was drawn from, within a few miles', () => {
  // Places read off a northeast-wind forecast map: [latitude, longitude of the edge]
  for (const [lat, lon] of [
    [12.98, 120.22],
    [12.74, 120.03],
  ] as const) {
    assert.ok(make().strength({ lat, lon: lon - 0.15 }) < 0.3, `west of the edge at ${lat}`);
    assert.ok(make().strength({ lat, lon: lon + 0.15 }) > 0.7, `east of the edge at ${lat}`);
  }
});
test('the reach and the wind left both do what they say', () => {
  assert.ok(make(43, 70).strength(farDown) > 0.5);
  assert.equal(make(43, 25).strength(farDown), 0);
  assert.ok(Math.abs(make(43, 70, 0.1).speed(sheltered, 20, 20) - 2) < 0.3);
  assert.ok(Math.abs(make(43, 70, 0.5).speed(sheltered, 20, 20) - 10) < 0.5);
});
test('it only ever takes wind away, so a forecast that already shows the calm is not cut twice', () => {
  assert.equal(make().speed(sheltered, 3, 20), 3);
  assert.equal(make().speed(offshore, 14, 20), 14);
});
test('with southwest wind the hole moves to the other side of the island', () => {
  assert.equal(make(223).strength(sheltered), 0);
});
test('the sea keeps the same wind outside the hole and less inside it', () => {
  const o = { box: A.chart, land, base: () => ({ direction: 43, speed: 12 }), from: 43, ...A.sea },
    plain = new Sea(o),
    holed = new Sea({ ...o, hole: { at: make(), broad: 12 } });
  assert.deepEqual(holed.expected(offshore, 0), plain.expected(offshore, 0));
  assert.ok(holed.expected(sheltered, 0).speed < 4.5);
  assert.ok(
    holed.expected({ lat: 12.8, lon: 120.25 }, 0).speed < plain.expected({ lat: 12.8, lon: 120.25 }, 0).speed * 0.5,
  );
});

test('a wider hole reaches further out to sea, and far out stays clear of both', () => {
  const wide = new Hole({ land, island: A.hole, from: 43, reachNm: 70, left: 0.33, inward: A.hole.inwardWide }),
    lat = A.hole.line[0],
    edge = (h: Hole) => {
      let lon = 119.2;
      while (h.strength({ lat, lon }) < 0.5) lon += 0.01;
      return lon;
    },
    miles = (edge(make()) - edge(wide)) * 58.5;
  assert.ok(miles > 7 && miles < 13, `${miles}`);
  assert.equal(wide.strength({ lat, lon: A.hole.line[1] - 20 / 58.5 }), 0);
});
