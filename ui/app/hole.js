// The Mindoro wind hole: a switch that takes the wind away behind the island, and compares the ways past it.
import boat from '../../boats/dantes.json';
import { sailPath, turnTime } from '../../src/engine/isochrone.ts';
import data from '../races.json';
import { draw, fitAll, px } from './chart.js';
import { choice, fast, plot } from './fastest.js';
import { $, esc, time } from './format.js';
import { halt } from './playback.js';
import { hint, render } from './screens.js';
import { clearSpot, holeNow, sea, seaNow } from './sea.js';
import { V, app, replan, store } from './state.js';

/** The ways past the hole, each planned and then timed through it. */
export const study = { routes: [], busy: false, job: 0 };

export const holeOn = () => !!V().hole && sea.real && sea.hole.on;
/** True while the route you chose is still being worked out. */
export const waiting = () =>
  (!!fast.busy && choice() === 'fast') || (study.busy && choice() === 'study' && !app.plan.fast);

/** Name, what it is, and the name as the start of a sentence. */
const WAYS = {
  trust: ['Trust the forecast', 'Planned as if there were no hole.', 'Trusting the forecast'],
  avoid: ['Stay out of the hole', 'Same start, but it keeps to the wind.', 'Staying out of the hole'],
  cabra: ['Go round Cabra', 'Skips Golo Pass and stays west of Lubang.', 'Going round Cabra'],
};

/** What a planned route really takes once the hole is there. */
function throughHole(steps) {
  const f = seaNow().expected;
  let t = app.run.clock;
  const out = steps.map((q) => {
    const way = sailPath(boat, q.path, t, f, app.run.current),
      mid = q.path[Math.floor(q.path.length / 2)];
    const s = { ...q, minutes: way.minutes, sog: q.distanceNm / (way.minutes / 60), wind: f(mid, t) };
    t += way.minutes;
    return s;
  });
  return { steps: out, minutes: t - app.run.clock + turnTime(boat, out) };
}

export async function findRoutes() {
  const job = ++study.job;
  study.routes = [];
  study.busy = false;
  const base = app.simplePlan;
  if (!holeOn() || !base.legs.length) return;
  study.busy = true;
  render();
  const gone = () => job !== study.job,
    ahead = base.all.slice(app.run.passed),
    detour = app.run.detour ? [base.legs[0].to] : [],
    free = ahead.filter((x) => !x.soft),
    golo = free.find((x) => x.name === data.points.golo[0]),
    ways = [
      ['trust', free, seaNow(true).expected, base.all],
      ['avoid', free, seaNow().expected, base.all],
    ];
  // Golo Pass is only a guide point, so on the whole race you could go outside Lubang instead
  if (golo && free.length > 1 && app.run.boat.lat > golo.lat + 0.05) {
    const [name, lat, lon] = data.points.cabra,
      cabra = { name, lat, lon, guide: true },
      swap = (l) => l.map((x) => (x === golo ? cabra : x));
    ways.push(['cabra', swap(free), seaNow().expected, swap(base.all)]);
  }
  for (const [id, stops, f, all] of ways) {
    const r = await plot([...detour, ...stops], f, gone);
    if (gone()) return;
    if (!r) continue;
    const real = throughHole(r.steps);
    study.routes.push({
      id,
      promised: r.minutes,
      minutes: real.minutes,
      plan: {
        fast: true,
        all,
        target: all.at(-1),
        legs: [...detour, ...stops].map((to) => ({
          to,
          kind: 'fast',
          clear: true,
          steps: real.steps.filter((x) => x.stop === to),
          minutes: 0,
        })),
        steps: real.steps,
        minutes: real.minutes,
        bad: undefined,
        reef: base.reef,
      },
    });
    if (fast.on[V().id] === 'study' && study.pick === id) follow();
    render();
  }
  study.busy = false;
  render();
}

/** Puts the chosen way on the map. */
function follow() {
  const r = study.routes.find((x) => x.id === study.pick);
  if (!r || app.playing || app.mode === 'wind') return;
  app.plan = r.plan;
  app.run.done = 0;
}

export function showHole() {
  const has = !!V().hole,
    on = holeOn();
  $('hole').hidden = !has;
  if (!has) return;
  $('hsw').setAttribute('aria-checked', on);
  $('hsw').textContent = on ? 'On' : 'Off';
  $('hbody').hidden = !on;
  if (!on) return;
  for (const b of $('hreach').children) b.setAttribute('aria-pressed', +b.dataset.n === sea.hole.reach);
  for (const b of $('hleft').children) b.setAttribute('aria-pressed', +b.dataset.n === sea.hole.left);
  const R = study.routes,
    best = R.length && R.reduce((a, b) => (b.minutes < a.minutes ? b : a)),
    trust = R.find((r) => r.id === 'trust'),
    mine = choice() === 'study' && app.plan.fast ? study.pick : '';
  const late = trust ? trust.minutes - trust.promised : 0,
    gain = trust ? trust.minutes - best.minutes : 0,
    matters = trust && late > Math.max(3, trust.promised * 0.01);
  $('hroutes').innerHTML = R.map(
    (r, i) =>
      `<button data-id="${r.id}" aria-pressed="${r.id === mine}"><i>${'ABC'[i]}</i><span><b>${WAYS[r.id][0]}</b>${esc(WAYS[r.id][1])}</span><em>${time(r.minutes)}${!study.busy && matters && r === best ? '<small>fastest</small>' : ''}</em></button>`,
  ).join('');
  $('hsay').textContent = study.busy
    ? 'Working out the ways past it…'
    : !trust
      ? app.plan.steps.length
        ? "I couldn't find a clear way in this wind."
        : ''
      : app.run.done
        ? 'These times are from where the plan began. Press Restart to compare again.'
        : !matters
          ? 'In this wind the hole hardly touches this route. Try the whole race or Stage 3, a longer hole, or a northeast wind.'
          : `The forecast promised ${time(trust.promised)}, but the hole makes it ${time(trust.minutes)}. ${
              gain > Math.max(3, trust.minutes * 0.01)
                ? `${WAYS[best.id][2]} saves about ${time(gain)}.`
                : 'Going round it is no quicker here.'
            } Tap a route to see it, then press Watch race.`;
}

/** On the map: the two sides of the hole, and the ways you didn't choose. */
export function drawHole(ctx, route, soft) {
  const h = holeOn() && !app.draft && holeNow();
  if (!h) return;
  ctx.strokeStyle = soft;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.75;
  ctx.setLineDash([3, 6]);
  for (const [a, b] of h.sides()) {
    ctx.beginPath();
    ctx.moveTo(...px(a));
    ctx.lineTo(...px(b));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  if (app.playing || app.run.done) return;
  for (const r of study.routes) if (r.plan !== app.plan) route(r.plan.steps, soft, 2.5, [2, 7]);
}
/** Letters that match the list, placed where the routes are furthest apart. */
export function routeLetters() {
  if (!holeOn() || app.draft || app.playing || app.run.done) return [];
  const path = (r) => r.plan.steps.flatMap((s, i) => (i ? s.path.slice(1) : s.path)),
    at = (r, lat) => {
      const p = path(r);
      for (let i = 1; i < p.length; i++) {
        const [a, b] = [p[i - 1], p[i]];
        if ((a.lat - lat) * (b.lat - lat) <= 0 && a.lat !== b.lat)
          return { lat, lon: a.lon + ((b.lon - a.lon) * (lat - a.lat)) / (b.lat - a.lat) };
      }
    };
  return study.routes.flatMap((r, i) => {
    const others = study.routes.filter((x) => x !== r),
      ends = path(r);
    let best = null;
    for (let k = 0.15; k < 0.9; k += 0.05) {
      const lat = ends[0].lat + (ends.at(-1).lat - ends[0].lat) * k,
        p = at(r, lat);
      if (!p) continue;
      const gap = Math.min(
        ...others.map((o) => {
          const q = at(o, lat);
          return q ? Math.abs(q.lon - p.lon) : 9;
        }),
      );
      if (!best || gap > best.gap) best = { p, gap };
    }
    return best ? [{ letter: 'ABC'[i], p: best.p, mine: r.plan === app.plan }] : [];
  });
}

$('hsw').onclick = () => {
  halt(true);
  clearSpot();
  const on = !holeOn();
  sea.hole.on = on;
  if (on && !sea.real) {
    sea.real = true;
    hint('Switched to Real sea, so you can see the hole.', 4000);
  }
  if (!on && choice() === 'study') delete fast.on[V().id];
  replan();
  render();
  if (on) fitAll();
};
const set = (key) => (e) => {
  const n = +(e.target.closest('button')?.dataset.n ?? 0);
  if (!n || n === sea.hole[key]) return;
  halt(true);
  clearSpot();
  sea.hole[key] = n;
  replan();
  render();
};
$('hreach').onclick = set('reach');
$('hleft').onclick = set('left');
$('hroutes').onclick = (e) => {
  const id = e.target.closest('button')?.dataset.id;
  if (!id) return;
  halt(true);
  clearSpot();
  study.pick = id;
  fast.on[V().id] = 'study';
  if (app.run.done) replan();
  else follow();
  store.set();
  render();
  fitAll();
  draw();
};
