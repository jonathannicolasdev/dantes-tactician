// The "Choose a race" screen.
import { cosd } from '../../src/engine/geo.ts';
import coast from '../coast.json';
import { startOf } from '../course.ts';
import data from '../races.json';
import { draw, fitAll } from './chart.js';
import { fast } from './fastest.js';
import { $, esc, time } from './format.js';
import { holeOn } from './hole.js';
import { gpsOff, pullWind } from './live.js';
import { net } from './network.js';
import { turnWord } from './panel.js';
import { halt, restart } from './playback.js';
import { hint, open, render } from './screens.js';
import { V, allStops, app, compute, left, open0, pushUndo, races, replan } from './state.js';

function thumb(R, st) {
  const pts = [startOf(R), ...allStops(st)],
    k = cosd(pts[0].lat),
    la = pts.map((p) => p.lat),
    lo = pts.map((p) => p.lon * k),
    cy = (Math.min(...la) + Math.max(...la)) / 2,
    cx = (Math.min(...lo) + Math.max(...lo)) / 2;
  const z = 46 / Math.max(Math.max(...la) - Math.min(...la), (Math.max(...lo) - Math.min(...lo)) * 1.2, 0.012),
    at = (lat, lon) => `${((lon * k - cx) * z).toFixed(1)} ${((cy - lat) * z).toFixed(1)}`,
    near = ([lon, lat]) => Math.abs((lon * k - cx) * z) < 90 && Math.abs((cy - lat) * z) < 110;
  const landPath = coast[R.pack]
    .filter(
      (r) =>
        r.some(near) || (r.length > 60 && Math.min(...r.map((q) => q[1])) < cy && Math.max(...r.map((q) => q[1])) > cy),
    )
    .map((r) => `M${r.map(([lon, lat]) => at(lat, lon)).join('L')}Z`)
    .join('');
  const steps = compute(st).steps;
  return `<svg viewBox="-40 -52 80 104" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path d="${landPath}" fill="var(--land)" stroke="var(--coast)" stroke-width=".8"/><path d="M${at(pts[0].lat, pts[0].lon)}${steps.map((q) => `L${at(q.to.lat, q.to.lon)}`).join('')}" fill="none" stroke="var(--hot)" stroke-width="2" stroke-linejoin="round"/>${pts
    .map((p, i) => {
      const [x, y] = at(p.lat, p.lon).split(' ');
      return `<circle cx="${x}" cy="${y}" r="${i ? 3 : 4}" fill="${i ? 'var(--bg)' : 'var(--ink)'}" stroke="var(--ink)" stroke-width="1.5"/>`;
    })
    .join('')}</svg>`;
}

function facts(st) {
  const p = compute(st),
    n = {
      Tack: 0,
      Gybe: 0,
      Turn: 0,
    };
  p.steps.slice(1).forEach((q, i) => n[turnWord(p.steps[i], q)]++);
  const t =
    [n.Tack && `${n.Tack} tack${n.Tack > 1 ? 's' : ''}`, n.Gybe && `${n.Gybe} gybe${n.Gybe > 1 ? 's' : ''}`]
      .filter(Boolean)
      .join(', ') || 'no turns';
  return `${Math.round(p.legs.reduce((a, l) => a + l.distanceNm, 0))} miles, about ${time(p.minutes)}, ${t}`;
}

app.cardsDrawn = '';

export function pick(first) {
  halt();
  const key = app.light;
  $('pick').hidden = false;
  $('app').inert = true;
  $('pick').scrollTop = 0;
  const l = left(),
    moved = app.run.trail.length || app.run.passed || app.run.windAt;
  $('resume').hidden = !!first;
  $('resume').innerHTML =
    `<p><b>${esc(V().name)}</b>${l.length ? (moved ? `In progress. Next: ${esc(l[0].stop.name)}.` : 'Ready at the start.') : 'Finished.'}</p><button class="go" data-r="resume">${l.length ? 'Back to this race' : 'Back to the map'}</button>`;
  if (!app.cardsDrawn) {
    const groups = {};
    for (const R of Object.values(races)) (groups[R.group] ??= []).push(R);
    $('cards').innerHTML = Object.entries(groups)
      .map(
        ([g, list]) =>
          `<h2>${esc(g)}</h2><div class="grid">${list
            .map((R) => {
              const st = open0(R.id);
              return `<button class="card" data-r="${R.id}">${thumb(R, st)}<div><b>${esc(R.name)}</b><span>${esc(R.about)}</span><small>${facts(st)}</small><i hidden>Fastest route on</i></div></button>`;
            })
            .join('')}${data.locked
            .filter((x) => x.group === g)
            .map((x) => `<div class="shut"><b>${esc(x.name)}: locked</b>${esc(x.why)}</div>`)
            .join('')}</div>`,
      )
      .join('');
    app.cardsDrawn = key;
  }
  for (const c of document.querySelectorAll('.card'))
    c.querySelector('i').hidden = !['simple', 'fast'].includes(fast.on[c.dataset.r]);
  for (const c of document.querySelectorAll('.card'))
    c.setAttribute('aria-current', !first && c.dataset.r === app.run.venue);
}

const unpick = () => {
  $('pick').hidden = true;
  $('app').inert = false;
};

function choose(id) {
  unpick();
  halt(true);
  if (net.gps) gpsOff();
  app.run = open0(id);
  if (holeOn()) fast.on[id] = 'study';
  app.undo = [];
  replan();
  open('plan');
  fitAll();
  app.showingAll = true;
  if (net.wind) pullWind();
  hint('Ready at the start. Press Watch race.', 5000);
}

$('pick').onclick = (e) => {
  const b = e.target.closest('[data-r]');
  if (!b) return;
  if (b.dataset.r === 'resume') {
    unpick();
    draw();
  } else choose(b.dataset.r);
};

$('pickgo').onclick = () => pick();

$('after').onclick = (e) => {
  const g = e.target.dataset?.go;
  if (g === 'again') restart();
  else if (g === 'pick') pick();
  else if (g) choose(g);
};

$('wipe').onclick = () => {
  halt(true);
  net.wind = false;
  net.note = '';
  if (net.gps) gpsOff();
  pushUndo();
  app.run = {
    ...open0(app.run.venue),
    posAt: Date.now(),
  };
  replan();
  render();
  fitAll();
  app.showingAll = true;
  $('panel').scrollTop = 0;
  hint('Everything is back to the start. Press Back to undo.', 4000);
};
