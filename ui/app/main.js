// Starts the app.
import { draw, fitAll } from './chart.js';
import { fast, findFast } from './fastest.js';
import { $ } from './format.js';
import './gestures.js';
import './guides.js';
import { findRoutes, study } from './hole.js';
import './live.js';
import { served } from './network.js';
import './panel.js';
import { pick } from './picker.js';
import './playback.js';
import { render } from './screens.js';
import { retime, sea, useLive } from './sea.js';
import { app, compute, fresh, races, store } from './state.js';

const saved = store.get();

if (saved?.s && races[saved.s.venue] && Number.isFinite(saved.s.boat?.lat)) {
  app.run = {
    ...fresh(saved.s.venue),
    ...saved.s,
    done: 0,
    trail: saved.s.trail ?? [],
  };
  app.light = saved.light ?? 'bright';
  Object.assign(fast, {
    on: saved.fast?.on ?? {},
    kind: saved.fast?.kind ?? 'example',
    rings: saved.fast?.rings ?? true,
  });
  if (fast.kind === 'live' && !served) fast.kind = 'example';
  Object.assign(sea, { real: saved.sea?.real ?? true, seed: saved.sea?.seed ?? 1 });
  Object.assign(sea.hole, saved.sea?.hole);
  study.pick = saved.way ?? 'far';
  if (sea.hole.on && !saved.way && races[saved.s.venue].hole) fast.on[saved.s.venue] = 'study';
  app.plan = app.simplePlan = retime(compute(app.run));
}

const restored = !!(saved?.s && races[saved.s.venue]);

app.sized = false;

const ro = new ResizeObserver(() => {
  const r = $('chart').getBoundingClientRect();
  if (!r.width || !r.height) return;
  app.width = r.width;
  app.height = r.height;
  if (!app.sized) {
    app.sized = true;
    fitAll();
    app.showingAll = true;
  } else draw();
});

ro.observe($('chart'));

render();

if (!restored) pick(true);
else if (saved.sea?.live && served) useLive();
else {
  findFast();
  findRoutes();
}

document.fonts?.ready.then(draw);

setInterval(() => {
  if (app.mode === 'plan' && !app.playing) render();
}, 60000);
