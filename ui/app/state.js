// Everything the app knows right now, and how a plan is worked out from it.
import boat from '../../boats/dantes.json';
import { rangeBearing, toMagnetic, toTrue } from '../../src/engine/geo.ts';
import { planRoute } from '../../src/engine/plan.ts';
import { reefAdvice } from '../../src/engine/sailing.ts';
import coast from '../coast.json';
import { passedSouth, startOf, stopsFor } from '../course.ts';
import data from '../races.json';
import { fast, findFast } from './fastest.js';
import { packs, three } from './format.js';
import { findRoutes, study } from './hole.js';
import { retime, sea } from './sea.js';

/** Shared, changing state. `run` is the current race: boat, wind, current and progress. */
export const app = {};

export const races = Object.fromEntries(
  data.races.map((x) => [
    x.id,
    {
      ...data.areas[x.area],
      ...x,
    },
  ]),
);

const example = (R) => {
  const P = packs[R.pack];
  return {
    wind: {
      direction: toTrue(R.wind[0], P.magneticVariation),
      speed: R.wind[1],
      gust: R.wind[2],
    },
    windAt: 0,
    windSrc: '',
    current: R.calm
      ? {
          set: 0,
          speed: 0,
        }
      : {
          ...P.typicalCurrent,
        },
    currentAt: 0,
    currentSrc: '',
  };
};

export const fresh = (id) => {
  const R = races[id],
    e = example(R);
  return {
    venue: id,
    boat: startOf(R),
    done: 0,
    ...e,
    posAt: 0,
    passed: 0,
    clock: 0,
    trail: [],
    axis: e.wind.direction,
    zig: 2,
  };
};
// A race you can sail straight opens on Few, so its time is the real one.
export const open0 = (id) => {
  const st = fresh(id),
    few = compute({
      ...st,
      zig: 1,
    });
  return sides(few.steps)
    ? st
    : {
        ...st,
        zig: 1,
      };
};

app.run = fresh('training');

app.light = 'bright';

app.mode = 'plan';

app.draft = null;

app.undo = [];

app.playing = false;

export const store = {
  get() {
    try {
      return JSON.parse(localStorage.getItem('dantes-v3'));
    } catch {
      return null;
    }
  },
  set() {
    try {
      localStorage.setItem(
        'dantes-v3',
        JSON.stringify({
          s: app.run,
          sea: { real: sea.real, live: sea.live, seed: sea.seed, hole: sea.hole },
          way: study.pick,
          light: app.light,
          fast: {
            on: fast.on,
            kind: fast.kind,
            rings: fast.rings,
          },
        }),
      );
    } catch {}
  },
};

export const V = () => races[app.run.venue],
  P = () => packs[V().pack],
  land = () => coast[V().pack];

export const mag = (t) => three(toMagnetic(t, P().magneticVariation)) + '°';

export const wind = (w) => ({
  direction: w.direction,
  speed: w.speed,
  ...(w.gust > w.speed
    ? {
        gust: w.gust,
      }
    : {}),
});

export const ageMin = () => (app.run.windAt ? (Date.now() - app.run.windAt) / 60000 : 0);

export const allStops = (st) => {
  const R = races[st.venue];
  return stopsFor(R, st.axis, packs[R.pack].marks, data.points, coast[R.pack]);
};

export const sides = (steps) => steps.slice(1).filter((q, i) => q.tack !== steps[i].tack).length;

export function compute(st) {
  const Ve = races[st.venue],
    all = allStops(st),
    target = all.at(-1);
  const stops =
    st.passed >= all.length - 1 && rangeBearing(st.boat, target).distanceNm < 0.05 ? [] : all.slice(st.passed); // already there: nothing to plan
  if (st.detour) stops.unshift({ ...st.detour, detour: true }); // a place you chose to sail to first
  const build = (practice) => {
    let from = st.boat;
    return stops.map((to) => {
      const l = {
        to,
        ...planRoute(
          boat,
          from,
          to,
          wind(st.wind),
          st.current,
          coast[Ve.pack],
          to.detour ? 1 : st.zig,
          practice && !to.detour,
        ),
      };
      from = to;
      return l;
    });
  };
  // Extra practice turns on legs you could sail straight: always for Lots, and for Normal when the race would otherwise have no turns at all.
  let legs = build(st.zig >= 4);
  if (st.zig === 2 && sides(legs.flatMap((l) => l.steps)) === 0) legs = build(true);
  const steps = legs.flatMap((l) =>
    l.steps.map((x) => ({
      ...x,
      stop: l.to,
      kind: l.kind,
    })),
  );
  const bad = legs.find((l) => l.kind === 'unreachable' || !l.clear);
  return {
    all,
    target,
    legs,
    steps,
    minutes: legs.reduce((a, l) => a + l.minutes, 0),
    bad,
    reef: reefAdvice(boat, wind(st.wind)),
  };
}

app.plan = compute(app.run);

app.ghost = null;

app.lesson = {
  m: 'tack',
  i: 0,
  raf: 0,
};

app.player = {
  raf: 0,
  speed: 1,
  paused: false,
  all: false,
  hd: null,
  t: 0,
};

export const left = () => app.plan.steps.slice(app.run.done);

export const snap = () => ({
  s: JSON.stringify(app.run),
  plan: app.plan,
  base: app.simplePlan,
  fastPlan: fast.plan,
  simpleMin: fast.simpleMin,
  routes: study.routes,
});

export const pushUndo = () => {
  app.undo.push(snap());
  app.undo = app.undo.slice(-60);
};

const atStart = () => rangeBearing(app.run.boat, startOf(V())).distanceNm < 0.03 && !app.run.passed;

export const replan = () => {
  app.run.done = 0;
  app.better = null;
  if (atStart()) app.run.axis = app.run.wind.direction;
  if (V().south) app.run.passed = passedSouth(allStops(app.run), app.run.boat);
  app.plan = app.simplePlan = retime(compute(app.run));
  store.set();
  const fastest = findFast(),
    ways = findRoutes();
  return fast.on[app.run.venue] === 'study' ? ways : fastest;
};
