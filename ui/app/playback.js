// Sailing a step, watching the race, restarting and going back.
import { diff, norm } from '../../src/engine/geo.ts';
import { startOf } from '../course.ts';
import { alongPath, draw, fitAll, fitLeg, pathOf, px } from './chart.js';
import { choice, fast, following } from './fastest.js';
import { $, calm, esc, time } from './format.js';
import { gpsOff, pullWind } from './live.js';
import { net } from './network.js';
import { roundMark, turnWord } from './panel.js';
import { back, change, hint, render } from './screens.js';
import { V, app, compute, left, mag, pushUndo, replan, sides, store } from './state.js';

export function halt(quiet) {
  // stop where we are; the plan restarts from the boat
  if (!app.playing) return;
  cancelAnimationFrame(app.player.raf);
  const mid = app.player.t > 0,
    was = left()[0];
  if (mid && was) app.run.clock += was.minutes * (app.player.k ?? 0);
  app.playing = false;
  Object.assign(app.player, {
    paused: false,
    all: false,
    hd: null,
    t: 0,
    rest: null,
    k: 0,
  });
  $('turnflag').textContent = '';
  if (!quiet) {
    if (mid) replan();
    render();
  }
}

export function restart(watch) {
  halt(true);
  hint('');
  if (net.gps) gpsOff();
  pushUndo();
  app.run.boat = startOf(V());
  app.run.passed = 0;
  app.run.clock = 0;
  app.run.trail = [];
  app.run.posAt = Date.now();
  replan();
  render();
  fitAll();
  app.showingAll = true;
  if (net.wind) pullWind();
  if (watch) sail(true);
}

export function sail(all) {
  if (!left().length || app.plan.bad || (fast.busy && choice() === 'fast')) return;
  app.player.all = all;
  app.playing = true;
  app.player.paused = false;
  stepOnce();
}

function stepOnce() {
  const q = left()[0],
    prev = app.plan.steps[app.run.done - 1],
    a = {
      ...app.run.boat,
    };
  pushUndo();
  app.run.trail.push(a);
  app.player.t = 0;
  const w = prev && turnWord(prev, q),
    swing = prev
      ? w === 'Gybe' || w === 'Tack'
        ? (w === 'Tack') === (prev.tack === 'starboard')
          ? norm(q.heading - prev.heading)
          : -norm(prev.heading - q.heading)
        : diff(q.heading, prev.heading)
      : 0;
  const share = q.minutes / Math.max(...app.plan.steps.map((x) => x.minutes)),
    T1 = calm || !prev ? 0 : w === 'Turn' && !roundMark(prev, q) ? 500 : 1700,
    T2 = calm ? 1 : 900 + 2300 * share;
  if (T1) {
    const low = px(a)[1] < app.height / 2;
    $('turnflag').style.top = low ? 'auto' : '72px';
    $('turnflag').style.bottom = low ? '112px' : 'auto';
  } // keep the callout off the boat
  if (T1)
    $('turnflag').innerHTML =
      w === 'Turn'
        ? `<b>Turn</b>${roundMark(prev, q) ? `at ${esc(prev.stop.name)} to` : 'to'} ${mag(q.heading)}`
        : `<b>${w}!</b>${roundMark(prev, q) ? `At ${esc(prev.stop.name)}. ` : ''}${w === 'Tack' ? 'Front' : 'Back'} of the boat through the wind, to ${mag(q.heading)}`;
  render();
  let last = performance.now();
  const tick = (t) => {
    const dt = Math.max(0, Math.min(100, t - last));
    last = t;
    if (!app.player.paused) app.player.t += dt * app.player.speed;
    if (app.player.t < T1) {
      const k = Math.min(1, app.player.t / (T1 * 0.75)),
        e = k * k * (3 - 2 * k);
      app.player.hd = prev.heading + swing * e;
    } else {
      app.player.hd =
        q.heading + (q.endHeading === undefined ? 0 : diff(q.endHeading, q.heading) * (app.player.k ?? 0));
      if ($('turnflag').textContent) $('turnflag').textContent = '';
      const k = calm ? 1 : Math.min(1, (app.player.t - T1) / T2);
      const on = alongPath([a, ...pathOf(q).slice(1)], k);
      app.run.boat = on.p;
      app.player.rest = on.rest;
      app.player.k = k;
      if (k >= 1) return arrive(q);
    }
    draw();
    app.player.raf = requestAnimationFrame(tick);
  };
  app.player.raf = requestAnimationFrame(tick);
}

function arrive(q) {
  app.run.boat = {
    lat: q.to.lat,
    lon: q.to.lon,
  };
  for (const p of pathOf(q).slice(1, -1)) app.run.trail.push(p);
  app.run.done++;
  app.run.clock += q.minutes;
  Object.assign(app.player, {
    t: 0,
    hd: null,
    rest: null,
    k: 0,
  });
  const n = left()[0];
  if (!n || n.stop !== q.stop) app.run.passed = app.plan.all.indexOf(q.stop) + 1;
  store.set();
  if (n && n.stop !== q.stop && V().south) fitLeg();
  if (app.player.all && n) return stepOnce();
  app.playing = false;
  app.player.all = false;
  render();
  const w = n && turnWord(q, n);
  hint(n ? `Next: ${w === 'Turn' ? 'turn' : w.toLowerCase()} to ${mag(n.heading)}` : 'You made it!', 5000);
}

$('again').onclick = () => restart();

$('stepback').onclick = back;

$('watch').onclick = () => {
  if (app.playing) {
    app.player.paused = !app.player.paused;
    if (!app.player.paused) app.player.all = true;
    render();
  } else if (left().length) sail(true);
  else restart(true);
};

$('speed').onclick = () => {
  app.player.speed = {
    1: 2,
    2: 4,
    4: 1,
  }[app.player.speed];
  $('speed').textContent = `${app.player.speed}×`;
};
// What each choice really does here, from where the boat is now.

// What each choice really does here, from where the boat is now.
export function showTurns() {
  const at = (z) => {
      const p = compute({
        ...app.run,
        done: 0,
        zig: z,
      });
      return {
        n: sides(p.steps),
        m: p.minutes,
        bad: p.bad,
      };
    },
    [few, mid, lots] = [1, 2, 4].map(at),
    mine = {
      1: few,
      2: mid,
      4: lots,
    }[app.run.zig],
    same = few.n === lots.n;
  for (const b of $('turns').children) {
    const z = +b.dataset.z;
    b.setAttribute('aria-pressed', !following() && z === app.run.zig);
    b.disabled = same && z !== 1 && !following();
  }
  const turnsOf = (x) => `${x.n} turn${x.n === 1 ? '' : 's'}`,
    more = Math.round(mine.m - few.m);
  $('turnsay').textContent = same
    ? 'These make no difference here: the wind is across the boat, so the only sensible way is straight.'
    : following()
      ? `You're on the Fastest route. Tap one of these to go back to Simple: ${turnsOf(few)}, ${turnsOf(mid)} or ${turnsOf(lots)}.`
      : `Few has ${turnsOf(few)}, Normal ${mid.n}, Lots ${lots.n}.${app.run.zig === 1 ? '' : more < 1 ? ' About the same time as Few.' : ` This choice takes about ${time(more)} longer than Few.`}`;
}

$('turns').onclick = (e) => {
  const z = +(e.target.dataset?.z ?? 0);
  if (!z || (z === app.run.zig && !following())) return;
  halt();
  if (choice()) fast.on[app.run.venue] = 'simple';
  change(() => {
    app.run.zig = z;
  });
  render();
  if (app.run.trail.length) fitLeg();
  else fitAll();
};
