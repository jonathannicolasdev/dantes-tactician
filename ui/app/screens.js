// Switching between plan, wind and move screens, and their buttons.
import { toTrue } from '../../src/engine/geo.ts';
import { parsePosition } from '../../src/engine/parse.ts';
import { onLand } from '../../src/engine/plan.ts';
import { GUIDES } from '../../src/howto.ts';
import { startOf } from '../course.ts';
import { draw, fitAll, fitLeg } from './chart.js';
import { fast } from './fastest.js';
import { study, waiting } from './hole.js';
import { $, esc } from './format.js';
import { step } from './guides.js';
import { net } from './network.js';
import { badge, readouts, showDiff, showPlan, sliders } from './panel.js';
import { halt, restart, sail } from './playback.js';
import { clearSpot } from './sea.js';
import { P, V, ageMin, app, compute, land, left, pushUndo, replan, store } from './state.js';

app.hintTimer = 0;

export const hint = (t, ms) => {
  clearTimeout(app.hintTimer);
  $('hint').textContent = t;
  if (ms)
    app.hintTimer = setTimeout(() => {
      $('hint').textContent = '';
    }, ms);
};

export function render() {
  for (const m of ['plan', 'wind', 'move', 'learn']) $(m).hidden = m !== app.mode;
  $('pic').toggleAttribute('hidden', app.mode !== 'learn');
  document.documentElement.dataset.light = app.light;
  $('light').value = app.light;
  badge();
  const b = (id, t, off) => {
    $(id).textContent = t;
    $(id).disabled = !!off;
  };
  if (app.mode === 'plan') {
    showPlan();
    const can = left().length && !app.plan.bad && ageMin() <= 180 && !waiting();
    b('b1', 'Move boat');
    b('b2', 'Set wind');
    b('b3', left().length ? 'Sail this step' : 'Restart', (left().length && !can) || app.playing);
    b(
      'watch',
      !app.playing ? (left().length ? 'Watch race' : 'Watch again') : app.player.paused ? 'Carry on' : 'Pause',
      left().length && !can,
    );
    b('stepback', 'Back', !app.undo.length);
    b('speed', `${app.player.speed}×`);
  }
  $('play').hidden = app.mode !== 'plan';
  if (app.mode === 'wind') {
    showDiff();
    b('b1', 'Cancel');
    b('b2', 'Reset');
    b('b3', 'Use this');
  }
  if (app.mode === 'learn') {
    b('b1', 'Close');
    b('b2', 'Back', !app.lesson.i);
    b('b3', app.lesson.i < GUIDES[app.lesson.m].stages.length - 1 ? 'Next step' : 'Start again');
  }
  if (app.mode === 'move') {
    b('b1', 'Undo', !app.undo.length);
    b('b2', 'Fit map');
    b('b3', 'Done');
  }
  draw();
}

export function open(m) {
  if (app.playing) halt();
  app.mode = m;
  clearSpot();
  hint(m === 'move' ? 'Tap where the boat is' : '');
  $('panel').scrollTop = 0;
  if (m === 'wind') {
    app.touched = {};
    app.draft = structuredClone({
      ...app.run,
      done: 0,
    });
    app.ghost = left();
    app.plan = compute(app.draft);
    sliders(app.draft);
  } else {
    app.draft = null;
    app.ghost = null;
  }
  if (m === 'move')
    $('spots').innerHTML = spots()
      .map(([n], i) => `<button data-i="${i}">${esc(n)}</button>`)
      .join('');
  render();
}

export function place(p, refit) {
  const B = V().bounds;
  p = {
    lat: +p.lat.toFixed(5),
    lon: +p.lon.toFixed(5),
  };
  if (p.lat < B.s || p.lat > B.n || p.lon < B.w || p.lon > B.e)
    return (hint("That's outside this practice area", 2500), false);
  if (onLand(p, land())) return (hint("That's on land. Pick a spot in the water.", 2500), false);
  app.run.boat = p;
  app.run.trail = [];
  delete app.run.detour;
  app.run.posAt = Date.now();
  hint('');
  replan();
  render();
  if (refit) fitLeg();
  return true;
}

export function change(f) {
  pushUndo();
  f();
  return replan();
}

const spots = () => [
  ['Start', startOf(V()).lat, startOf(V()).lon],
  ...[...new Map(app.plan.all.slice(0, -1).map((m) => [m.name, [m.name, m.lat, m.lon]])).values()],
];

export function back() {
  if (!app.undo.length) return;
  halt(true);
  const u = app.undo.pop();
  app.run = JSON.parse(u.s);
  fast.job++;
  fast.busy = 0;
  app.plan = u.plan;
  app.simplePlan = u.base;
  fast.plan = u.fastPlan;
  fast.simpleMin = u.simpleMin;
  study.job++;
  study.busy = false;
  study.routes = u.routes ?? [];
  store.set();
  render();
  fitLeg();
}

$('b1').onclick = () => {
  if (app.mode === 'learn') {
    cancelAnimationFrame(app.lesson.raf);
    return open('plan');
  }
  if (app.mode === 'plan') return open('move');
  if (app.mode === 'move') return back();
  replan();
  open('plan');
};

$('b2').onclick = () => {
  if (app.mode === 'learn') return step(app.lesson.i - 1);
  if (app.mode === 'plan') return open('wind');
  if (app.mode === 'wind') {
    app.touched = {};
    app.draft = structuredClone({
      ...app.run,
      done: 0,
    });
    app.plan = compute(app.draft);
    sliders(app.draft);
    return render();
  }
  fitAll();
};

$('b3').onclick = () => {
  if (app.mode === 'learn') return step((app.lesson.i + 1) % GUIDES[app.lesson.m].stages.length);
  if (app.mode === 'plan') return left().length ? sail(false) : restart();
  if (app.mode === 'wind') {
    const d = app.draft;
    change(() => {
      if (app.touched.wind || !app.focusCurrent) {
        app.run.wind = d.wind;
        app.run.windAt = Date.now();
        app.run.windSrc = 'you';
        net.wind = false;
        net.note = '';
      }
      if (app.touched.current || app.focusCurrent) {
        app.run.current = d.current;
        app.run.currentAt = Date.now();
        app.run.currentSrc = 'you';
      }
    });
  }
  app.focusCurrent = false;
  open('plan');
  fitLeg();
};

app.focusCurrent = false;

app.touched = {};

$('fixgo').onclick = () => {
  app.focusCurrent = $('fixgo').textContent === 'Set current';
  open('wind');
  if (app.focusCurrent)
    $('cs').scrollIntoView({
      block: 'center',
    });
};

$('badge').onclick = () => {
  app.focusCurrent = false;
  open('wind');
};

for (const id of ['wd', 'ws', 'wg', 'cs', 'cd'])
  $(id).oninput = () => {
    const v = P().magneticVariation;
    readouts();
    app.touched[id[0] === 'w' ? 'wind' : 'current'] = true;
    if (app.touched.wind)
      app.draft.wind = {
        direction: toTrue(+$('wd').value, v),
        speed: +$('ws').value,
        gust: +$('wg').value > +$('ws').value ? +$('wg').value : 0,
      };
    if (app.touched.current)
      app.draft.current = {
        set: toTrue(+$('cd').value, v),
        speed: +$('cs').value,
      };
    app.plan = compute(app.draft);
    badge();
    showDiff();
    draw();
  };

$('spots').onclick = (e) => {
  const i = e.target.dataset?.i;
  if (i === undefined) return;
  const [, lat, lon] = spots()[i];
  pushUndo();
  place(
    {
      lat,
      lon,
    },
    true,
  );
};

$('posgo').onclick = () => {
  const p = parsePosition($('pos').value);
  if (!p.ok) return hint(p.reason.replace('pos ', '').replace(', or share your location in Telegram', ''), 3500);
  pushUndo();
  if (!place(p.value, true)) app.undo.pop();
};

$('light').onchange = (e) => {
  app.light = e.target.value;
  store.set();
  render();
};
