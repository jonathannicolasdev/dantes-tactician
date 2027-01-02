// Turns a plan into plain words in the side panel.
import boat from '../../boats/dantes.json';
import { cosd, diff, rangeBearing, sind, toMagnetic } from '../../src/engine/geo.ts';
import { reefAdvice, targets } from '../../src/engine/sailing.ts';
import { fast, following, showFast, windNow } from './fastest.js';
import { $, esc, nm, side, three, time, word } from './format.js';
import { showHole } from './hole.js';
import { isModel, net, served } from './network.js';
import { showTurns } from './playback.js';
import { seaNow, showSea } from './sea.js';
import { P, V, ageMin, app, compute, left, mag, races, wind } from './state.js';

const arrow = (dir) =>
  `<svg viewBox="-20 -20 40 40" aria-hidden="true"><g transform="rotate(${dir + 180})"><path d="M0-17 11 4 0-1-11 4Z" fill="var(--hot)"/><path d="M0 0V16" stroke="var(--hot)" stroke-width="4"/></g></svg>`;

export function badge() {
  const w = app.draft ? app.draft.wind : windNow();
  $('badge').innerHTML =
    `${arrow(w.direction)}<span><b>${w.speed} knots</b><small>from ${word(toMagnetic(w.direction, P().magneticVariation))}, ${mag(w.direction)}</small>${app.playing && app.player.sog ? `<small>boat speed ${app.player.sog.toFixed(1)}</small>` : ''}</span>`;
}
// Boat seen from above with the wind on it
function rose(step) {
  const el = $('rose');
  if (!step) {
    el.innerHTML = '';
    return;
  }
  const rel = diff(windNow().direction, step.heading),
    x = sind(rel),
    y = -cosd(rel);
  el.setAttribute(
    'aria-label',
    `Boat seen from above: wind arrives from the ${side(step.tack)}, ${Math.round(Math.abs(rel))} degrees from the bow`,
  );
  el.innerHTML = `<circle r="57" fill="var(--sea)"/><path d="M0-30Q17-4 10 26H-10Q-17-4 0-30Z" fill="var(--ink)"/><path d="M0-14L${step.tack === 'starboard' ? -9 : 9} 20" stroke="var(--bg)" stroke-width="3"/>
  <g transform="translate(${x * 42} ${y * 42}) rotate(${rel + 180})"><path d="M0 12 9-6H3V-16H-3V-6H-9Z" transform="rotate(180)" fill="var(--hot)" stroke="var(--bg)" stroke-width="1.5"/></g>`;
}
// The shorter way round decides it: past the bow is a tack, past the stern is a gybe.
export const roundMark = (a, b) => a && a.stop !== b.stop;

export const turnWord = (a, b) => (a.tack === b.tack ? 'Turn' : a.twa + b.twa < 180 ? 'Tack' : 'Gybe');

const explain = {
  Tack: 'turn the bow through the wind',
  Gybe: 'turn the stern through the wind, boom under control',
  Turn: 'wind stays on the same side',
};

const bends = (q) => q.endHeading !== undefined && Math.abs(diff(q.endHeading, q.heading)) > 6;

export function showPlan() {
  showFast();
  showSea();
  showHole();
  const l = left(),
    now = l[0],
    w = windNow(),
    r = following() || seaNow() ? reefAdvice(boat, wind(w)) : app.plan.reef,
    stale = ageMin(),
    bad = app.plan.bad,
    al = $('alert');
  const reefing = r.level === 'REEF' || r.level === 'DEEP REEF',
    quit = r.level === 'CONSIDER RETIRING',
    old = stale > 180;
  al.hidden = !(reefing || quit);
  al.firstElementChild.textContent = quit
    ? `${r.basis} knots is past your ${boat.reef.retire} knot limit. Think about shelter before the route.`
    : `${r.level === 'REEF' ? 'Put in the first reef' : 'Put in the deep reef'} now. ${r.basis} knots is over your ${r.level === 'REEF' ? boat.reef.first : boat.reef.deep} knot limit. Allow ${boat.reef.minutes} min.`;
  if (old) {
    $('head').textContent = 'Update the wind';
    $('sub').textContent = `Your wind report is ${time(stale)} old. That's too old to plan with.`;
  } else if (!now) {
    $('head').textContent = "You're there";
    $('sub').textContent =
      `You finished ${V().name}${seaNow() && app.run.clock ? ` in ${time(app.run.clock)}` : ''}. What next?`;
  } else if (bad) {
    $('head').textContent = 'No clear route';
    $('sub').textContent =
      bad.kind === 'unreachable'
        ? `The boat can't make progress to ${bad.to.name} against this wind and current.`
        : `Every simple route to ${bad.to.name} crosses land in this wind. Don't follow the red line. Move the boat to clear water, or plan it on a chart.`;
  } else {
    $('head').textContent = `Steer ${mag(now.heading)}`;
    $('sub').textContent =
      `Compass ${word(toMagnetic(now.heading, P().magneticVariation))}. Keep the wind on your ${side(now.tack)}${now.twa > 140 ? ', from behind' : now.twa < 60 ? ', near the front' : ', across the boat'}.${bends(now) ? ` The wind shifts on the way, so follow it round to about ${mag(now.endHeading)}.` : ''} Hold for ${time(now.minutes)}.`;
  }
  const doneStops = app.run.passed,
    nStops = app.plan.all.length;
  $('rname').textContent = V().name;
  $('rprog').textContent = now
    ? `Next: ${now.stop.name}${nStops > 1 ? ` (${Math.min(doneStops + 1, nStops)} of ${nStops})` : ''}`
    : 'Finished';
  $('track').firstElementChild.style.width =
    `${now ? Math.round((100 * (doneStops + (l.filter((q) => q.stop === now.stop).length ? 1 - l.filter((q) => q.stop === now.stop).length / Math.max(1, app.plan.steps.filter((q) => q.stop === now.stop).length) : 0))) / nStops) : 100}%`;
  const nx = races[V().next];
  $('after').hidden = !!now || old;
  if (!now)
    $('after').innerHTML =
      `${nx ? `<button class="go" data-go="${nx.id}">Next: ${esc(nx.name)}</button>` : ''}<button data-go="again">Sail this one again</button><button data-go="pick">Choose another race</button>`;
  const go = now && !bad && !old;
  rose(go ? now : null);
  $('live').hidden = !served;
  $('offline').hidden = served;
  $('lw').textContent = net.wind ? 'Live wind: on' : 'Live wind: off';
  $('lg').textContent = net.gps ? 'My GPS: on' : 'My GPS: off';
  $('lw').setAttribute('aria-pressed', net.wind);
  $('lg').setAttribute('aria-pressed', net.gps);
  $('lnote').textContent =
    net.note ||
    (isModel(app.run.windSrc)
      ? `Wind from ${app.run.windSrc}, ${stale < 1 ? 'just now' : `${time(stale)} old`}. Not measured on your boat.`
      : '');
  // One weakest input, with one way to fix it
  const fix = $('fix'),
    f =
      (!now && !old) || (following() && fast.kind === 'live')
        ? null
        : app.simplePlan.stuck
          ? [
              "There isn't enough wind to beat the current here, so parts of this take hours. A real crew would anchor and wait, or the race would be shortened.",
              'Try more wind',
            ]
          : app.run.windAt && app.run.wind.speed < 5 && stale <= 20
            ? [
                `Only ${app.run.wind.speed} knots of wind. The boat will barely move, so the times are very rough.`,
                'Try more wind',
              ]
            : !app.run.windAt
              ? ['This is example wind, not live.', 'Set wind']
              : stale > 20
                ? [`Your wind is ${time(stale)} old.`, 'Update']
                : !app.run.currentAt && !V().calm
                  ? [
                      app.run.current.speed
                        ? 'The current is a typical value, not observed.'
                        : "Current isn't set, so it's left out.",
                      'Set current',
                    ]
                  : null;
  fix.hidden = !f;
  if (f) {
    fix.firstElementChild.textContent = f[0];
    $('fixgo').textContent = f[1];
  }
  $('steph').hidden = $('steps').hidden = $('count').hidden = !go;
  $('turns').hidden = $('turnsay').hidden = !go;
  if (go) showTurns();
  if (go) {
    const rows = l.slice(0, 4).map((q, i) => {
      const p = l[i - 1],
        t = p && turnWord(p, q),
        arrive = !l[i + 1] || l[i + 1].stop !== q.stop;
      return `<li class="${i ? '' : 'now'}"><i>${i + 1}</i><div><b>${roundMark(p, q) ? `${p.stop.guide || p.stop.detour ? 'At' : 'Round'} ${esc(p.stop.name)}${p.stop.side ? ` (keep it on your ${p.stop.side === 'port' ? 'left' : 'right'})` : ''}, then ${t === 'Turn' ? 'steer' : `${t.toLowerCase()} to`}` : i ? `${t} to` : 'Steer'} ${mag(q.heading)}</b><span>${i ? `${explain[t][0].toUpperCase() + explain[t].slice(1)}. ` : ''}Wind on your ${side(q.tack)}${q.wind ? `, ${Math.round(q.wind.speed)} knots` : ''}, ${nm(q.distanceNm)}${bends(q) ? `, following the wind to ${mag(q.endHeading)}` : ''}${arrive ? `, to ${esc(q.stop.name)}` : ''}</span></div><em>${time(q.minutes)}</em>${t === 'Tack' || t === 'Gybe' ? `<button class="how" data-i="${i}">Show me how to ${t.toLowerCase()}</button>` : ''}</li>`;
    });
    const rest = l.slice(4);
    if (rest.length)
      rows.push(
        `<li class="rest">Then ${rest.length} more step${rest.length > 1 ? 's' : ''} to ${esc(rest.at(-1).stop.name)}.</li>`,
      );
    const all = app.run.done ? [app.plan.steps[app.run.done - 1], ...l] : l,
      n = {
        Tack: 0,
        Gybe: 0,
        Turn: 0,
      };
    all.slice(1).forEach((q, i) => n[turnWord(all[i], q)]++);
    const many = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
    $('count').textContent =
      n.Tack + n.Gybe
        ? `${many(n.Tack, 'tack')} and ${many(n.Gybe, 'gybe')} to go.`
        : 'No tacks or gybes needed: the wind lets you sail straight there.';
    const total = l.reduce((a, q) => a + q.minutes, 0) + (n.Tack * boat.tackSeconds + n.Gybe * boat.gybeSeconds) / 60;
    $('steph').textContent = l.length > 1 ? `What to do: about ${time(total)} in all` : 'What to do';
    $('steps').innerHTML = rows.join('');
  }
  const near = V()
    .hazards.map((h) => ({
      ...h,
      d: rangeBearing(app.run.boat, h).distanceNm,
    }))
    .filter((h) => h.d < h.near)
    .sort((a, b) => a.d - b.d)[0];
  $('ahead').innerHTML = near
    ? `<div class="fix"><span><b>${esc(near.name)}, ${nm(near.d)} away.</b> ${esc(near.tip)}</span></div>`
    : '';
  const leg = app.plan.legs.find((x) => x.to === now?.stop),
    why = [];
  if (go && leg && following()) {
    why.push(
      `This came from a search that spread out from the boat in small time steps, on every heading, and kept the furthest points. Then it traced back from ${now.stop.name}.`,
    );
    why.push(
      now.kind === 'beat'
        ? `${now.stop.name} is upwind, so it still has to zigzag. The search picks when to turn.`
        : 'It can bend away from the straight line when better wind or a better angle pays for the extra distance.',
    );
    why.push(
      `It stays at least ${V().margin} miles off the coast, except close to a start, mark or guide point${V().hazards.some((h) => h.keep) ? ', and 8 miles from the middle of Apo Reef' : ''}. It still knows nothing about depths.`,
    );
    if (!V().south && !seaNow() && fast.kind === 'example')
      why.push(
        'It knows every wind shift in advance. You will not, so treat the time saved as the most you could hope for.',
      );
  } else if (go && leg) {
    if (now.kind === 'beat')
      why.push(
        `${now.stop.name} is almost where the wind comes from. The boat can't sail closer than ${Math.round(targets(boat, app.run.wind.speed).beat.twa)}° to the wind, so you zigzag.`,
      );
    else if (now.kind === 'run')
      why.push(
        `${now.stop.name} is nearly straight downwind. Without a spinnaker the boat sails better at an angle, so you zigzag gently.`,
      );
    else why.push(`You can sail straight to ${now.stop.name}. The wind is ${Math.round(now.twa)}° off the bow.`);
    if (leg.steps.length > 1)
      why.push(
        leg.landChangedPlan
          ? 'The simplest two-step route would cross land, so this one uses a different order or more turns.'
          : leg.practice
            ? 'You could sail this leg straight. The extra turns are for practice, and they cost time.'
            : app.run.zig > 1
              ? `More turns keep you near the middle, so a wind shift hurts you less. Each ${now.kind === 'run' ? `gybe costs about ${boat.gybeSeconds}` : `tack costs about ${boat.tackSeconds}`} seconds.`
              : 'This uses the fewest turns, with the longer side first. Choose Normal or Lots to zigzag nearer the middle.',
      );
    if (leg.nearestLandNm !== undefined)
      why.push(
        `The closest this leg passes to land is about ${leg.nearestLandNm.toFixed(1)} miles.${leg.nearestLandNm < 0.5 ? ' That is tight. Check your chart.' : ''}`,
      );
    if (now.stop.guide) why.push(`${now.stop.name} is a guide point placed from coastline data, not an official mark.`);
  } else why.push('There is no safe step to explain yet.');
  $('whylist').innerHTML = why.map((x) => `<li>${esc(x)}</li>`).join('');
  $('basis').innerHTML = [
    ...(following()
      ? [
          [
            'This route',
            `${
              seaNow()
                ? 'Found in the wind you could expect here, shadows included.'
                : {
                    live: 'Live forecast across the whole area, hour by hour. As if you started now.',
                    same: 'The same wind everywhere, all the time.',
                    example: 'A made-up changing wind, for practice.',
                  }[fast.kind]
            } ${Math.round(w.speed)} knots from ${mag(w.direction)} on this step.`,
          ],
        ]
      : []),
    [
      'Wind',
      `${app.run.wind.speed} knots from ${mag(app.run.wind.direction)}${app.run.wind.gust > app.run.wind.speed ? `, gusts ${app.run.wind.gust}` : ', no gust given'}. ${app.run.windAt ? `${isModel(app.run.windSrc) ? `From ${app.run.windSrc}` : app.run.windSrc === 'bot' ? 'From the bot' : 'You set it'}, ${stale < 1 ? 'just now' : time(stale) + ' ago'}.` : 'Example.'}`,
    ],
    ...(seaNow()
      ? [
          [
            'Waves',
            `About ${seaNow().waves(app.run.boat, w).toFixed(1)} m here. Estimated from the wind and the open water it has crossed.`,
          ],
        ]
      : []),
    [
      'Current',
      app.run.current.speed
        ? `${app.run.current.speed} knots toward ${mag(app.run.current.set)}. ${isModel(app.run.currentSrc) ? 'Ocean-model estimate. Weak near coasts and in narrow passes.' : app.run.currentSrc === 'bot' ? 'From the bot.' : app.run.currentAt ? 'You set it.' : 'Typical value.'}`
        : 'None included.',
    ],
    [
      'Boat speed',
      now && !bad ? `${now.sog.toFixed(1)} knots over the ground. Estimated, not measured on your boat.` : 'Estimated.',
    ],
    ['Land', 'Real coastline, simplified. No depths or reefs.'],
    ['Bearings', `Magnetic, using ${Math.abs(P().magneticVariation)}° west variation.`],
  ]
    .map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`)
    .join('');
}

export function showDiff() {
  const a = compute({
      ...app.run,
      done: 0,
    }),
    b = app.plan,
    el = $('diff');
  if (b.bad) {
    el.innerHTML = `<b>No clear route in this wind.</b> I can't find a simple way to ${esc(b.bad.to.name)} that stays off the land.`;
    return;
  }
  const same = JSON.stringify([app.draft.wind, app.draft.current]) === JSON.stringify([app.run.wind, app.run.current]),
    q = b.steps[0],
    p = a.steps[0],
    d = b.minutes - a.minutes;
  if (same) {
    el.textContent = 'Move a slider to see how the plan would change. Nothing is saved until you use it.';
    return;
  }
  const bits = [
    `<b>You would steer ${q ? mag(q.heading) : 'nothing'}</b>${p && !a.bad ? `, instead of ${mag(p.heading)}` : ''}.`,
  ];
  if (!a.bad)
    bits.push(Math.abs(d) < 1 ? 'Same time overall.' : `${time(Math.abs(d))} ${d > 0 ? 'slower' : 'faster'} overall.`);
  if (p && q && p.tack !== q.tack) bits.push(`Start with the wind on your ${side(q.tack)}.`);
  if (b.reef.level !== a.reef.level)
    bits.push(
      {
        'FULL SAIL': 'Full sail is fine.',
        'REEF WATCH': 'Be ready to reef.',
        REEF: 'Put in the first reef.',
        'DEEP REEF': 'Put in the deep reef.',
        'CONSIDER RETIRING': 'Past your wind limit.',
      }[b.reef.level],
    );
  el.innerHTML = bits.join(' ');
}

export function sliders(d) {
  const M = (t) => (Math.round(toMagnetic(t, P().magneticVariation) / 5) * 5) % 360;
  $('wd').value = M(d.wind.direction);
  $('ws').value = d.wind.speed;
  $('wg').value = d.wind.gust;
  $('cs').value = d.current.speed;
  $('cd').value = M(d.current.set);
  readouts();
}

export function readouts() {
  const g = +$('wg').value,
    w = +$('ws').value;
  $('wdv').textContent = `${three(+$('wd').value)}° ${word(+$('wd').value)}`;
  $('wsv').textContent = `${w} knots`;
  $('wgv').textContent = g > w ? `${g} knots` : 'not given';
  $('csv').textContent = +$('cs').value ? `${$('cs').value} knots` : 'none';
  $('cdv').textContent = `${three(+$('cd').value)}° ${word(+$('cd').value)}`;
}
