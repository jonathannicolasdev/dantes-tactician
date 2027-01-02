// The Mindoro wind hole: a switch that takes the wind away behind the island, and compares the ways past it.
import boat from '../../boats/dantes.json';
import { sailPath, turnTime } from '../../src/engine/isochrone.ts';
import { cosd } from '../../src/engine/geo.ts';
import data from '../races.json';
import { draw, fitAll, px } from './chart.js';
import { choice, fast, plot } from './fastest.js';
import { $, esc, packs, time } from './format.js';
import { halt } from './playback.js';
import { hint, render } from './screens.js';
import { clearSpot, holeNow, sea, seaNow } from './sea.js';
import { V, app, replan, store } from './state.js';

/** The ways past the hole, each planned and then timed through it. */
export const study = { routes: [], busy: false, job: 0, pick: 'far', toFinish: false };

export const holeOn = () => !!V().hole && sea.real && sea.hole.on;
/** True while the route you chose is still being worked out. */
export const waiting = () =>
  (!!fast.busy && choice() === 'fast') || (study.busy && choice() === 'study' && !app.plan.fast);

/** Name, what it is, and the name as the start of a sentence. */
const WAYS = {
  trust: ['Trust the forecast', 'Planned as if there were no hole.', 'Trusting the forecast'],
  avoid: ['Skirt the edge', 'Keeps just outside the hole.', 'Skirting the edge'],
  far: ['Go far out', 'Well away from Mindoro.', 'Going far out'],
  cabra: ['Go round Cabra', 'Skips Golo Pass and stays west of Lubang.', 'Going round Cabra'],
};
const LETTERS = 'ABCD';

/** What a planned route really takes once the hole is there, as expected or wider. */
function throughHole(steps, which) {
  const f = seaNow(which).expected;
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
    H = V().hole,
    me = app.run.boat,
    { golo, apo, cabra } = data.points,
    detour = app.run.detour ? [base.legs[0].to] : [],
    // The Apo Reef gate is only a guide point, and it lies inside the hole. So the ways run on to the finish.
    end = packs[V().pack].marks.finish,
    last = { name: 'Black Island Finish', lat: end.lat, lon: end.lon },
    whole = base.all.map((x) => (x.name === apo[0] ? last : x)),
    ahead = whole.slice(app.run.passed),
    expected = seaNow('expected').expected,
    ways = [
      ['trust', ahead, seaNow('plain').expected, whole],
      ['avoid', ahead, expected, whole],
    ];
  const swap = (x, by) => (l) => l.flatMap((q) => (q === x ? by : [q]));
  // Far out: a turning point west of the direct line, about level with the middle of Mindoro
  const [lat, line] = H.line,
    after = ahead.find((x) => x.lat < lat);
  if (after && me.lat > lat + 0.2) {
    const out = {
        name: `${sea.hole.out} miles out`,
        lat,
        lon: line - sea.hole.out / 60 / cosd(lat),
        guide: true,
      },
      add = swap(after, [out, after]);
    ways.push(['far', add(ahead), expected, add(whole)]);
  }
  // Golo Pass is a guide point too, so on the whole race you could go outside Lubang instead
  const pass = ahead.find((x) => x.name === golo[0]);
  if (pass && ahead.length > 1 && me.lat > pass.lat + 0.05) {
    const west = swap(pass, [{ name: cabra[0], lat: cabra[1], lon: cabra[2], guide: true }]);
    ways.push(['cabra', west(ahead), expected, west(whole)]);
  }
  study.toFinish = ahead.at(-1) === last;
  for (const [id, all0, f, all] of ways) {
    const stops = [...detour, ...all0.filter((x) => !x.soft)],
      r = await plot(stops, f, gone);
    if (gone()) return;
    if (!r) continue;
    const asPlanned = throughHole(r.steps, 'expected'),
      wide = throughHole(r.steps, 'wide'),
      real = sea.hole.wide ? wide : asPlanned;
    study.routes.push({
      id,
      promised: r.minutes,
      minutes: asPlanned.minutes,
      wide: wide.minutes,
      plan: {
        fast: true,
        all,
        target: all.at(-1),
        legs: stops.map((to) => ({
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
    if (choice() === 'study' && study.pick === id) follow();
    render();
  }
  study.busy = false;
  if (choice() === 'study' && !app.plan.fast) follow(); // the way you picked doesn't exist on this stage
  render();
}

/** Puts the chosen way on the map. */
function follow() {
  const r = study.routes.find((x) => x.id === study.pick) ?? study.routes.find((x) => x.id === 'avoid');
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
  for (const [id, key] of [
    ['hreach', 'reach'],
    ['hleft', 'left'],
    ['hout', 'out'],
  ])
    for (const b of $(id).children) b.setAttribute('aria-pressed', +b.dataset.n === sea.hole[key]);
  for (const b of $('hwide').children) b.setAttribute('aria-pressed', (b.dataset.w === 'wide') === sea.hole.wide);
  const R = study.routes,
    get = (id) => R.find((r) => r.id === id),
    least = (k) => R.reduce((a, b) => (b[k] < a[k] ? b : a)),
    [trust, avoid] = [get('trust'), get('avoid')],
    done = !study.busy && !!trust && !!avoid,
    best = done && least('minutes'),
    worst = done && least('wide'),
    mine = choice() === 'study' && R.find((r) => r.plan === app.plan)?.id,
    matters = done && Math.max(trust.minutes - trust.promised, trust.wide - trust.promised) > trust.promised * 0.02;
  $('outpick').hidden = !get('far') && !study.busy;
  const cell = (r, k, top, on) =>
    `<em class="${on ? 'on' : ''}">${k === 'wide' ? 'If wider' : 'As expected'}<b>${time(r[k])}</b>${matters && r === top ? '<small>quickest</small>' : ''}</em>`;
  $('hroutes').innerHTML = R.map(
    (r, i) =>
      `<button data-id="${r.id}" aria-pressed="${r.id === mine}"><i>${LETTERS[i]}</i><span><b>${WAYS[r.id][0]}</b>${esc(WAYS[r.id][1])}</span>${cell(r, 'minutes', best, !sea.hole.wide)}${cell(r, 'wide', worst, sea.hole.wide)}</button>`,
  ).join('');
  const far = get('far'),
    cost = far && avoid ? far.minutes - avoid.minutes : 0,
    wins = far && avoid ? avoid.wide - far.wide : 0;
  $('hsay').textContent = study.busy
    ? 'Working out the ways past it…'
    : !done
      ? app.plan.steps.length
        ? "I couldn't find a clear way in this wind."
        : ''
      : app.run.done
        ? 'These times are from where the plan began. Press Restart to compare again.'
        : !matters
          ? 'In this wind the hole hardly touches this route. Try the whole race or Stage 3, a longer hole, or a northeast wind.'
          : far && cost > 3 && wins > 3
            ? `Going far out costs about ${time(cost)} if the hole is where you expect. If it's wider, it saves about ${time(wins)}. That is why some boats go out there.`
            : far && cost > 3
              ? `Going this far out costs about ${time(cost)}, and doesn't pay back even if the hole is wider.`
              : far && wins > 3
                ? `Going far out costs almost nothing here, and saves about ${time(wins)} if the hole is wider.`
                : `The forecast promised ${time(trust.promised)}. ${WAYS[best.id][2]} takes ${time(best.minutes)}, and trusting the forecast takes ${time(trust.minutes)}.`;
  $('hend').hidden = !study.toFinish;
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
    return best ? [{ letter: LETTERS[i], p: best.p, mine: r.plan === app.plan }] : [];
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
  // Show a way past the hole at once, not the simple route, which would sail straight into it
  if (on) fast.on[V().id] = 'study';
  else if (choice() === 'study') delete fast.on[V().id];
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
$('hout').onclick = set('out');
$('hwide').onclick = (e) => {
  const w = e.target.closest('button')?.dataset.w;
  if (!w || (w === 'wide') === sea.hole.wide) return;
  halt(true);
  clearSpot();
  sea.hole.wide = w === 'wide';
  replan();
  render();
};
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
