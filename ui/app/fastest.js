// The optional fastest-route add-on: runs the search and draws its switch.
import boat from '../../boats/dantes.json';
import { Water, search, timeThrough, turnTime } from '../../src/engine/isochrone.ts';
import { startOf } from '../course.ts';
import { exampleField, gridField, steadyField } from '../windfield.ts';
import { draw } from './chart.js';
import { $, time } from './format.js';
import { ask, served } from './network.js';
import { holeOn } from './hole.js';
import { halt } from './playback.js';
import { render } from './screens.js';
import { sea, seaNow, windHere } from './sea.js';
import { V, app, land, left, replan, store, wind } from './state.js';

app.simplePlan = app.plan;

const waters = {};

export const fast = {
  on: {},
  kind: 'example',
  rings: true,
  plan: null,
  show: [],
  note: '',
  busy: 0,
  job: 0,
  grid: {},
  simpleMin: 0,
};

export const water = () => {
  const R = V();
  return (waters[R.pack] ??= new Water(
    R.chart,
    land(),
    R.margin,
    R.hazards
      .filter((h) => h.keep)
      .map((h) => ({
        lat: h.lat,
        lon: h.lon,
        radiusNm: h.keep,
      })),
  ));
};

export const choice = () => fast.on[app.run.venue]; // undefined, 'simple', 'fast' or 'study' (a way past the wind hole)

// undefined, 'simple' or 'fast'
export const following = () => !!app.plan.fast;

export function field() {
  const real = seaNow();
  if (real) return real.expected; // shadows and headlands, but not puffs: nobody can predict those
  const g = fast.grid[V().area];
  if (fast.kind === 'live' && g) return gridField(g, g.opened);
  return fast.kind === 'same'
    ? steadyField(wind(app.run.wind))
    : exampleField(!!V().south, wind(app.run.wind), [startOf(V()), ...app.simplePlan.all]);
}

const tidyWind = (w) => ({
  direction: w.direction,
  speed: Math.max(1, Math.round(w.speed)),
  gust: w.gust ? Math.round(w.gust) : 0,
});

export const windNow = () => {
  const here = windHere();
  if (here) return tidyWind(here);
  return following() ? tidyWind((left()[0] ?? app.plan.steps.at(-1))?.wind ?? app.run.wind) : app.run.wind;
};

/** The live forecast for a whole race area, kept for half an hour. */
export async function loadGrid(area) {
  if (!(fast.grid[area]?.opened > Date.now() - 30 * 60000))
    fast.grid[area] = { ...(await ask(`/api/grid?area=${area}`)), opened: Date.now() };
  return fast.grid[area];
}

/** Searches from the boat through each stop in turn, without freezing the screen. Null if there is no way; stops early if `gone`. */
export async function plot(stops, f, gone, onRing) {
  const steps = [],
    clear = water(),
    t0 = app.run.clock,
    current = app.run.current;
  let t = t0,
    p = { ...app.run.boat };
  for (const to of stops) {
    const g = search(boat, p, to, t, f, current, clear, steps.at(-1));
    let v,
      since = performance.now();
    for (;;) {
      v = g.next();
      if (v.done) break;
      if (v.value.length) onRing?.({ to, from: p, pts: v.value });
      if (performance.now() - since > 14) {
        if (onRing && fast.rings) draw();
        await new Promise((ok) => setTimeout(ok));
        if (gone()) return null;
        since = performance.now();
      }
    }
    if (!v.value) return null;
    steps.push(
      ...v.value.steps.map((x) => ({
        ...x,
        stop: to,
        kind: x.twa < 62 ? 'beat' : x.twa > 145 ? 'run' : 'direct',
      })),
    );
    t += v.value.minutes;
    p = to;
  }
  return { steps, minutes: t - t0 };
}

export async function findFast() {
  const job = ++fast.job;
  fast.plan = null;
  fast.show = [];
  fast.note = '';
  fast.busy = 0;
  if (!choice() || choice() === 'study') return;
  fast.busy = 1;
  render();
  if (!sea.real && fast.kind === 'live') {
    try {
      await loadGrid(V().area);
    } catch (e) {
      if (job === fast.job) {
        fast.busy = 0;
        fast.note = `${e.message} Pick another wind, or try again later.`;
        render();
      }
      return;
    }
    if (job !== fast.job) return;
  }
  const f = field(),
    from0 = {
      ...app.run.boat,
    },
    t0 = app.run.clock,
    stops = [
      ...(app.run.detour ? [app.simplePlan.legs[0].to] : []),
      ...app.simplePlan.all.slice(app.run.passed).filter((x) => !x.soft),
    ];
  const found =
      app.simplePlan.legs.length &&
      (await plot(
        stops,
        f,
        () => job !== fast.job,
        (ring) => fast.show.push(ring),
      )),
    steps = found?.steps ?? [];
  if (job !== fast.job) return;
  fast.busy = 0;
  if (!found) {
    fast.note = app.simplePlan.legs.length
      ? "I couldn't find a clear fastest route in this wind, so this is the simple one."
      : '';
    render();
    return;
  }
  let c = t0,
    a = from0;
  for (const l of app.simplePlan.legs) {
    c += timeThrough(boat, [a, ...l.steps.map((x) => x.to)], c, f, app.run.current);
    a = l.to;
  }
  fast.simpleMin = app.simplePlan.bad ? Infinity : c - t0 + turnTime(boat, app.simplePlan.steps);
  const legs = stops.map((to) => ({
    to,
    kind: 'fast',
    clear: true,
    steps: steps.filter((x) => x.stop === to),
    minutes: 0,
  }));
  fast.plan = {
    fast: true,
    all: app.simplePlan.all,
    target: app.simplePlan.target,
    legs,
    steps,
    minutes: found.minutes,
    bad: undefined,
    reef: app.simplePlan.reef,
  };
  if (choice() === 'fast' && !app.playing && app.mode !== 'wind') {
    app.plan = fast.plan;
    app.run.done = 0;
  }
  render();
}

export function showFast() {
  const on = choice() === 'study' ? undefined : choice(),
    f = fast.plan;
  $('fsw').setAttribute('aria-checked', !!on);
  $('fsw').textContent = on ? 'On' : 'Off';
  $('fbody').hidden = !on;
  $('fstate').textContent = !on
    ? 'Searches for a quicker way. Optional.'
    : fast.busy
      ? 'Searching…'
      : f
        ? `On for ${V().name}`
        : '';
  if (!on) return;
  const B = $('fpick').children,
    t = (m) => (m === Infinity ? 'no clear route' : time(m));
  for (const b of B) b.setAttribute('aria-pressed', (b.dataset.f === 'fast') === (on === 'fast'));
  const fresh0 = f && !app.run.done;
  B[0].lastChild.textContent = fresh0 ? t(fast.simpleMin) : '';
  B[1].lastChild.textContent = fast.busy ? 'searching…' : fresh0 ? t(f.minutes) : '';
  B[1].disabled = !fast.busy && !f;
  const gain = f ? fast.simpleMin - f.minutes : 0,
    small = gain < Math.max(1, f ? f.minutes * 0.01 : 0);
  $('fsay').textContent =
    fast.note ||
    (fast.busy
      ? 'Trying every heading and keeping the furthest points.'
      : !f
        ? ''
        : app.run.done
          ? 'Press Restart to compare the two times again.'
          : gain === Infinity
            ? 'The simple route has no clear way in this wind, but the search found one.'
            : small
              ? 'No real gain here. The simple route is already about as fast.'
              : `Fastest saves about ${time(gain)}. ${sea.real ? 'Both times allow for wind shadows, but not puffs, which nobody can predict.' : 'Both times use the same changing wind.'}`) +
      (f && !fast.note && !app.run.done && app.simplePlan.legs.some((l) => l.practice)
        ? ' Your Simple route has extra practice turns, so choose Few turns for a fair comparison.'
        : '') +
      (f && !fast.note && !app.run.done && on === 'simple' && !sea.real && fast.kind !== 'same'
        ? ' The steps below show the simple route as before, in steady wind, so their time differs a little.'
        : '');
  const opts = [
      ['example', 'Example: changes as you sail'],
      ['same', 'Same wind everywhere'],
      ...(served ? [['live', 'Live forecast']] : []),
    ],
    h = opts.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
  if ($('fwind').innerHTML !== h) $('fwind').innerHTML = h;
  $('fwind').value = fast.kind;
  $('fwind').parentElement.hidden = sea.real; // the real sea sets the wind
  $('frings').checked = fast.rings;
}

$('fsw').onclick = () => {
  halt(true);
  if (choice() && choice() !== 'study') {
    if (holeOn())
      fast.on[app.run.venue] = 'study'; // back to a way past the hole, not through it
    else delete fast.on[app.run.venue];
  } else fast.on[app.run.venue] = 'fast';
  replan();
  render();
};

$('fpick').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled || b.dataset.f === choice()) return;
  halt(true);
  fast.on[app.run.venue] = b.dataset.f;
  if (app.run.done || !fast.plan) replan();
  else app.plan = b.dataset.f === 'fast' ? fast.plan : app.simplePlan;
  store.set();
  render();
};

$('fwind').onchange = (e) => {
  halt(true);
  fast.kind = e.target.value;
  replan();
  render();
};

$('frings').onchange = (e) => {
  fast.rings = e.target.checked;
  store.set();
  draw();
};
