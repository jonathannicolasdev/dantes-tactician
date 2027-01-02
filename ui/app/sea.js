// The real sea: paints wind as water colour, tells you where the better wind is, and lets you sail to it.
import boat from '../../boats/dantes.json';
import { cosd, norm, rangeBearing, sind } from '../../src/engine/geo.ts';
import { Hole } from '../../src/engine/hole.ts';
import { sailPath } from '../../src/engine/isochrone.ts';
import { around, Sea, sideOf } from '../../src/engine/sea.ts';
import { startOf } from '../course.ts';
import { gridField, steadyField } from '../windfield.ts';
import { draw, px, unpx } from './chart.js';
import { choice, fast, loadGrid, water } from './fastest.js';
import { $, nm, time } from './format.js';
import { net, served } from './network.js';
import { halt, sail } from './playback.js';
import { change, hint, render } from './screens.js';
import { app, land, left, replan, store, V, wind } from './state.js';

/** `real` off means the same wind everywhere, as before. */
export const sea = {
  real: true,
  live: false,
  seed: 1,
  note: '',
  hole: { on: false, reach: 70, left: 0.33, wide: false, out: 20 },
};

let built = { key: '', plain: null };

/** The sea for this race, or null in steady wind and while trying out wind sliders. With the Mindoro wind hole on, `which` can ask for
 *  'plain' (no hole), 'expected' (the hole you plan for) or 'wide' (wider than you planned for). */
export function seaNow(which) {
  if (!sea.real || app.draft) return null;
  const grid = sea.live ? gridOf() : null,
    key = [
      V().area,
      JSON.stringify(app.run.wind),
      grid?.opened ?? 0,
      sea.seed,
      sea.hole.on,
      sea.hole.reach,
      sea.hole.left,
    ].join('|');
  if (built.key !== key) {
    const base = grid ? gridField(grid, grid.opened) : steadyField(wind(app.run.wind)),
      from = grid ? base(startOf(V()), 0).direction : app.run.wind.direction,
      H = V().hole,
      o = { box: V().chart, land: land(), base, from, seed: sea.seed, ...V().sea };
    built = { key, plain: new Sea(o) };
    if (sea.hole.on && H) {
      // The share of wind left is taken from the open sea, so a forecast that already shows the calm isn't cut twice
      const broad = base({ lat: H.open[0], lon: H.open[1] }, 0).speed,
        make = (inward) => {
          const at = new Hole({ land: land(), island: H, from, reachNm: sea.hole.reach, left: sea.hole.left, inward });
          return { at, sea: new Sea({ ...o, hole: { at, broad } }) };
        };
      built.expected = make(H.inward);
      built.wide = make(H.inwardWide);
    }
  }
  const pick = which ?? (sea.hole.wide ? 'wide' : 'expected');
  return pick === 'plain' ? built.plain : (built[pick]?.sea ?? built.plain);
}
/** The hole that is really there, for drawing. */
export const holeNow = () => seaNow() && built[sea.hole.wide ? 'wide' : 'expected']?.at;
let grids = {};
const gridOf = () => grids[V().area];

/** Minutes since the start, including the part of a step being sailed now. */
export const clockNow = () => app.run.clock + (app.playing ? (app.player.minutes ?? 0) * (app.player.k ?? 0) : 0);

/** The wind where the boat is, as a masthead reading. */
export function windHere(at = app.run.boat) {
  const s = seaNow();
  if (!s) return null;
  const w = around(s.actual, at, clockNow(), V().sea.patchNm * 0.12),
    g = s.expected(at, clockNow()).gust;
  return { ...w, ...(g ? { gust: g } : {}) };
}

/** Gives each step the time it should take through shadows and stronger patches. */
export function retime(plan) {
  const s = seaNow();
  if (!s || plan.bad) return plan;
  let t = app.run.clock,
    stuck = 0,
    slow = 0;
  for (const q of plan.steps) {
    const way = sailPath(boat, [q.from, q.to], t, s.expected, app.run.current, V().sea.patchNm);
    q.minutes = way.minutes;
    // Judge "stuck" with the holes included: the average wind can beat a current that the lulls can't
    const rough = sailPath(boat, [q.from, q.to], t, s.actual, app.run.current, V().sea.patchNm / 2);
    stuck += rough.stuck;
    slow += rough.minutes;
    q.sog = q.distanceNm / (q.minutes / 60);
    t += q.minutes;
  }
  plan.minutes = t - app.run.clock;
  plan.stuck = stuck > slow * 0.2;
  return plan;
}

/** How one step really goes: where the boat is at each moment, puffs and holes included. */
export function sailed(path) {
  const s = seaNow();
  return s && sailPath(boat, path, app.run.clock, s.actual, app.run.current, V().sea.patchNm / 2);
}

// ── Water colour. Paler is calmer, darker is windier, in every light.
const RAMP = {
  bright: [
    [0, 236, 244, 241],
    [3, 217, 237, 241],
    [7, 176, 219, 233],
    [12, 132, 194, 219],
    [18, 96, 167, 201],
    [27, 72, 140, 181],
    [40, 56, 116, 158],
  ],
  dusk: [
    [0, 74, 112, 126],
    [3, 62, 99, 114],
    [7, 45, 80, 96],
    [12, 31, 62, 78],
    [18, 21, 47, 61],
    [27, 14, 35, 47],
    [40, 9, 25, 35],
  ],
  night: [
    [0, 58, 27, 21],
    [3, 47, 21, 17],
    [7, 33, 15, 12],
    [12, 22, 10, 9],
    [18, 14, 7, 7],
    [27, 9, 4, 5],
    [40, 5, 2, 3],
  ],
};
function shade(speed) {
  const r = RAMP[app.light] ?? RAMP.bright;
  for (let i = 1; i < r.length; i++)
    if (speed <= r[i][0]) {
      const [a, b] = [r[i - 1], r[i]],
        k = (speed - a[0]) / (b[0] - a[0]);
      return [1, 2, 3].map((n) => a[n] + (b[n] - a[n]) * k);
    }
  return r.at(-1).slice(1);
}
const small = document.createElement('canvas'),
  sctx = small.getContext('2d');
let painted = { key: '', at: 0 };

export function paintSea(ctx) {
  const s = seaNow();
  if (!s) return;
  const t = clockNow(),
    cell = app.drag?.moved ? 16 : 9,
    w = Math.ceil(app.width / cell) + 1,
    h = Math.ceil(app.height / cell) + 1,
    { lat, lon, k } = app.view,
    place = [built.key, sea.hole.wide, lat, lon, k, w, h, app.light].join('|'),
    key = `${place}|${t.toFixed(1)}`;
  // While the boat sails, repainting a few times a second is enough
  if (painted.key !== key && !(app.playing && painted.place === place && performance.now() - painted.at < 130)) {
    if (small.width !== w || small.height !== h) Object.assign(small, { width: w, height: h });
    const img = sctx.createImageData(w, h);
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i += 4) {
        const [r, g, b] = shade(s.speed(unpx(x * cell, y * cell), t));
        img.data[i] = r;
        img.data[i + 1] = g;
        img.data[i + 2] = b;
        img.data[i + 3] = 255;
      }
    sctx.putImageData(img, 0, 0);
    painted = { key, place, at: performance.now() };
  }
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, -cell / 2, -cell / 2, w * cell, h * cell);
  // Whitecaps start at about 11 knots and get thicker
  ctx.strokeStyle = app.light === 'bright' ? '#fff' : app.light === 'dusk' ? '#cfe3ea' : '#b05747';
  ctx.lineCap = 'round';
  const beat = Math.floor(t / (V().sea.patchNm * 2)),
    step = 24;
  for (let y = 0; y < app.height; y += step)
    for (let x = 0; x < app.width; x += step) {
      const chance = Math.abs(Math.sin(x * 12.9898 + y * 78.233 + beat * 3.7) * 43758.5453) % 1,
        at = [x + chance * 17, y + ((chance * 97) % 17)],
        speed = s.speed(unpx(...at), t);
      if (speed < 11 || chance > (speed - 9) / 26) continue;
      const size = 2 + Math.min(4, speed / 9);
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = speed > 22 ? 2 : 1.4;
      ctx.beginPath();
      ctx.arc(at[0], at[1], size, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  ctx.globalAlpha = 1;
}

// ── Reading the water: the best wind within sight, and whether it pays to go there
let seen = { key: '' };
export function lookAround() {
  const s = seaNow(),
    next = left()[0];
  if (!s || !next || app.playing || app.plan.bad) return null;
  const { boat: me, clock, detour, current } = app.run,
    key = [built.key, sea.hole.wide, me.lat, me.lon, clock, next.stop.name, !!detour, current.set, current.speed].join(
      '|',
    );
  if (seen.key === key) return seen;
  const R = V().sea.lookNm,
    here = windHere().speed,
    aim = rangeBearing(me, next.stop),
    far = Math.min(1, (R * 3.5) / Math.max(aim.distanceNm, 0.01)),
    ahead = { lat: me.lat + (next.stop.lat - me.lat) * far, lon: me.lon + (next.stop.lon - me.lon) * far },
    W = water();
  const spots = [];
  for (let a = 0; a < 360; a += 15)
    for (const d of [0.5, 0.8, 1]) {
      const p = { lat: me.lat + (cosd(a) * d * R) / 60, lon: me.lon + (sind(a) * d * R) / 60 / cosd(me.lat) };
      if (!W.clear(me, p, [me])) continue;
      const speed = around(s.actual, p, clock, V().sea.patchNm * 0.12).speed;
      if (speed > here * 1.2 && speed > here + 1.2) spots.push({ p, speed, bearing: a, nm: d * R });
    }
  // Time the best few: straight on, against going there first
  const t = (path) => sailPath(boat, path, clock, s.actual, current, V().sea.patchNm / 2).minutes,
    straight = t([me, ahead]);
  const best = spots
    .sort((a, b) => b.speed - a.speed)
    .filter((x, i, all) => !all.slice(0, i).some((y) => rangeBearing(x.p, y.p).distanceNm < R * 0.3))
    .slice(0, 7)
    .map((x) => ({ ...x, saves: straight - t([me, x.p, ahead]) }))
    .sort((a, b) => b.saves - a.saves)[0];
  return (seen = { key, here, best, heading: next.heading });
}

export function showSea() {
  const s = seaNow();
  for (const b of $('seapick').children) b.setAttribute('aria-pressed', (b.dataset.v === 'real') === sea.real);
  $('seabody').hidden = !sea.real;
  for (const b of $('days').children)
    b.setAttribute('aria-pressed', b.dataset.k ? !sea.live && +b.dataset.k === app.run.wind.speed : sea.live);
  $('daylive').hidden = !served;
  $('seanote').textContent =
    sea.note ||
    (sea.live
      ? 'The broad wind is the live forecast for now. Puffs, holes and wind shadows are simulated on top, because no service can see them.'
      : 'Shadows, puffs and holes are simulated from the wind above.');
  const look = s && lookAround(),
    box = $('water');
  box.hidden = !look;
  if (!look) return;
  const { best, here } = look,
    hole = here < 3.5 ? "You're in a hole. " : '';
  app.better = best && best.saves > -6 ? best : null;
  $('watergo').hidden = !app.better;
  box.firstElementChild.textContent = !best
    ? `${hole}No darker water within ${nm(V().sea.lookNm)}. Keep going.`
    : `${hole}Darker water ${sideOf(look.heading, best.bearing)}, ${nm(best.nm)} away: about ${Math.round(best.speed)} knots, against ${Math.round(here)} here. ${
        best.saves > 0.7
          ? `Going there first saves about ${time(best.saves)}.`
          : best.saves > -0.7
            ? 'It costs nothing to go that way.'
            : `But the detour costs about ${time(-best.saves)}.`
      }`;
}

/** Rings on the map: the better wind in sight, and a place you tapped. */
export function drawSpots(ctx, colour, paper) {
  const ring = (p, dash) => {
    const [x, y] = px(p);
    for (const [c, w] of [
      [paper, 6],
      [colour, 2.5],
    ]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.arc(x, y, 15, 0, 7);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  };
  if (!sea.real || app.mode !== 'plan' || app.playing) return;
  if (app.better && !app.run.detour) ring(app.better.p, [5, 5]);
  if (app.spot) ring(app.spot, []);
}

// ── Sailing to a place you choose
function go(p, name) {
  closeSpot();
  change(() => {
    app.run.detour = { ...p, name };
  }).then(() => sail('spot'));
  render();
}
function closeSpot() {
  app.spot = null;
  $('spot').hidden = true;
}
export function tapped(p) {
  if (!sea.real) return;
  const B = V().bounds;
  if (p.lat < B.s || p.lat > B.n || p.lon < B.w || p.lon > B.e || !left().length) return closeSpot();
  if (!water().clear(app.run.boat, p, [app.run.boat])) {
    closeSpot();
    draw();
    return hint("There's land or shallow reef between you and that spot.", 3000);
  }
  app.spot = p;
  hint('');
  const w = windHere(p),
    d = rangeBearing(app.run.boat, p).distanceNm;
  $('spot').hidden = false;
  $('spot').firstElementChild.textContent = `${Math.round(w.speed)} knots there, ${nm(d)} away`;
  draw();
}
$('spotgo').onclick = () => go(app.spot, 'your spot');
$('spotx').onclick = () => {
  closeSpot();
  draw();
};
$('watergo').onclick = () => app.better && go(app.better.p, 'the darker water');
export const clearSpot = closeSpot;

// ── Controls
export async function useLive() {
  sea.note = 'Getting the live forecast…';
  render();
  try {
    const area = V().area;
    grids = { ...grids, [area]: await loadGrid(area) };
    const w = gridField(grids[area], grids[area].opened)(app.run.boat, 0);
    Object.assign(app.run, {
      wind: { direction: norm(w.direction), speed: Math.round(w.speed), gust: Math.round(w.gust ?? 0) },
      windAt: Date.now(),
      windSrc: 'Open-Meteo model',
    });
    sea.live = true;
    sea.note = '';
  } catch (e) {
    sea.live = false;
    sea.note = `${e.message} Using the wind above.`;
  }
  replan();
  render();
}
$('seapick').onclick = (e) => {
  const v = e.target.dataset?.v;
  if (!v || (v === 'real') === sea.real) return;
  halt(true);
  sea.real = v === 'real';
  if (!sea.real) {
    sea.hole.on = false;
    if (choice() === 'study') delete fast.on[app.run.venue];
  }
  app.better = null;
  closeSpot();
  delete app.run.detour;
  replan();
  render();
};
$('days').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  halt(true);
  closeSpot();
  net.wind = false;
  net.note = '';
  if (!b.dataset.k) return sea.live ? ((sea.live = false), replan(), render()) : useLive();
  sea.live = false;
  sea.note = '';
  change(() => {
    app.run.wind = { ...app.run.wind, speed: +b.dataset.k, gust: 0 };
    app.run.windAt = 0;
    app.run.windSrc = '';
  });
  render();
};
$('newsea').onclick = () => {
  halt(true);
  closeSpot();
  sea.seed = (sea.seed % 9999) + 1;
  store.set();
  replan();
  render();
};
