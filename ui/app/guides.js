// Step-by-step tack, gybe and reef guides.
import { GUIDES, WORDS } from '../../src/howto.ts';
import { picture } from '../howto-pictures.js';
import { $, calm, esc } from './format.js';
import { turnWord } from './panel.js';
import { open, render } from './screens.js';
import { app, left, mag } from './state.js';

export function step(i) {
  const g = GUIDES[app.lesson.m],
    q = g.stages[i],
    ahead = i === app.lesson.i + 1;
  app.lesson.i = i;
  cancelAnimationFrame(app.lesson.raf);
  $('pic').setAttribute('aria-label', `${g.name}, step ${i + 1}: ${q.title}`);
  $('stage').innerHTML =
    `<h2>${i + 1} of ${g.stages.length}. ${esc(q.title)}</h2>${q.say ? `<p class="say">Say: “${esc(q.say)}”</p>` : ''}<dl><dt>Steering</dt><dd>${esc(q.helm)}${app.lesson.turn && i === g.stages.length - 1 ? ` <b>Yours is ${app.lesson.turn.to}.</b>` : ''}</dd><dt>Crew</dt><dd>${esc(q.crew)}</dd></dl>`;
  $('stage')[i ? 'after' : 'before']($('care')); // the warning comes first, before anyone starts
  const t0 = performance.now(),
    tick = (t) => {
      const k = calm || !ahead ? 1 : Math.min(1, Math.max(0, (t - t0) / 1100)),
        e = k * k * (3 - 2 * k);
      $('pic').innerHTML = picture(app.lesson.m, i, e, app.lesson.flip);
      if (k < 1) app.lesson.raf = requestAnimationFrame(tick);
    };
  $('panel').scrollTop = 0;
  tick(t0);
  render();
}

function teach(m, turn) {
  const g = GUIDES[m];
  app.lesson = {
    m,
    i: 0,
    raf: 0,
    turn,
    flip: turn ? turn.flip : left()[0]?.tack === 'port',
  };
  open('learn');
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.m === m);
  const strong = m === 'gybe' && Math.max(app.run.wind.speed, app.run.wind.gust) >= 25,
    behind = m === 'reef' && left()[0]?.twa > 90;
  $('what').textContent =
    `${g.what} ${turn ? `In your plan, go from ${turn.from} to ${turn.to}, turning ${turn.way}.` : g.when}`;
  $('care').textContent =
    `${strong ? `Your wind is up to ${Math.max(app.run.wind.speed, app.run.wind.gust)} knots, so think about tacking round instead. ` : ''}${behind ? 'Your plan has the wind behind you. You need to turn up toward it to reef. ' : ''}${g.danger}`;
  $('wrong').textContent = g.wrong;
  $('words').innerHTML = WORDS.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('');
  step(0);
}

$('learnbar').onclick = $('tabs').onclick = (e) => {
  const m = e.target.dataset?.m;
  if (m) teach(m);
};

$('reefhow').onclick = () => teach('reef');

$('steps').onclick = (e) => {
  const i = +(e.target.dataset?.i ?? NaN),
    l = left(),
    a = l[i - 1],
    b = l[i];
  if (!a || !b) return;
  const w = turnWord(a, b).toLowerCase();
  teach(w, {
    from: mag(a.heading),
    to: mag(b.heading),
    flip: a.tack === 'port',
    way: (w === 'tack') === (a.tack === 'starboard') ? 'right' : 'left',
  });
};

// ── Fastest-route switch
