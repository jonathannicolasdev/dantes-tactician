// Draws the map.
import boat from '../../boats/dantes.json';
import { cosd, norm, rangeBearing, sind } from '../../src/engine/geo.ts';
import { targets } from '../../src/engine/sailing.ts';
import { choice, fast, field, following, windNow } from './fastest.js';
import { $ } from './format.js';
import { drawHole, routeLetters } from './hole.js';
import { clockNow, drawSpots, paintSea, seaNow } from './sea.js';
import { V, app, land, left } from './state.js';

export const map = $('map'),
  ctx = map.getContext('2d');

app.width = 1;

app.height = 1;

app.view = {
  lat: 13,
  lon: 120,
  k: 4,
};

// k = pixels per nautical mile
export const px = (p) => [
  app.width / 2 + (p.lon - app.view.lon) * 60 * cosd(app.view.lat) * app.view.k,
  app.height / 2 - (p.lat - app.view.lat) * 60 * app.view.k,
];

export const unpx = (x, y) => ({
  lon: app.view.lon + (x - app.width / 2) / (60 * cosd(app.view.lat) * app.view.k),
  lat: app.view.lat - (y - app.height / 2) / (60 * app.view.k),
});

function fit(pts) {
  const la = pts.map((p) => p.lat),
    lo = pts.map((p) => p.lon),
    lat = (Math.min(...la) + Math.max(...la)) / 2,
    lon = (Math.min(...lo) + Math.max(...lo)) / 2;
  const top = 70,
    low = 110,
    h = (Math.max(...la) - Math.min(...la)) * 60,
    w = (Math.max(...lo) - Math.min(...lo)) * 60 * cosd(lat);
  app.view = {
    lat,
    lon,
    k: Math.min((app.width - 130) / Math.max(w, 0.8), (app.height - top - low) / Math.max(h, 0.8), 260),
  };
  app.view.lat -= (low - top) / 2 / (60 * app.view.k);
  draw();
}

export const fitLeg = () => {
  const l = left(),
    stop = l[0]?.stop;
  fit([app.run.boat, ...l.filter((x) => x.stop === stop).map((x) => x.to)]);
};

export const fitAll = () => fit([app.run.boat, ...left().map((x) => x.to)]);

app.showingAll = false;

export const pathOf = (q) => q.path ?? [q.from, q.to];

export function alongPath(path, k) {
  // k = 0 to 1 by distance
  const d = path.slice(1).map((p, i) => rangeBearing(path[i], p).distanceNm),
    all = d.reduce((a, b) => a + b, 0);
  let want = all * k;
  for (let i = 0; i < d.length; i++) {
    if (want <= d[i] || i === d.length - 1) {
      const q = d[i] ? Math.min(1, want / d[i]) : 1,
        a = path[i],
        b = path[i + 1],
        p = {
          lat: a.lat + (b.lat - a.lat) * q,
          lon: a.lon + (b.lon - a.lon) * q,
        };
      return {
        p,
        rest: [p, ...path.slice(i + 1)],
      };
    }
    want -= d[i];
  }
}

export function draw() {
  const dpr = Math.min(devicePixelRatio || 1, 2),
    css = getComputedStyle(document.documentElement),
    c = (n) => css.getPropertyValue('--' + n).trim();
  if (map.width !== Math.round(app.width * dpr) || map.height !== Math.round(app.height * dpr)) {
    map.width = Math.round(app.width * dpr);
    map.height = Math.round(app.height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = c('sea');
  ctx.fillRect(0, 0, app.width, app.height);
  const real = seaNow();
  paintSea(ctx);
  const W0 = app.draft ? app.draft.wind : windNow(),
    F = real ? real.actual : following() && !app.draft ? field() : null,
    line = (a, b) => {
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.stroke();
    };
  // Wind streaks: which way the air moves
  let a = norm(W0.direction + 180),
    vx = sind(a),
    vy = -cosd(a);
  ctx.strokeStyle = c('soft');
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1.5;
  for (let y = 40, r = 0; y < app.height + 40; y += 74, r++)
    for (let x = 30 + (r % 2) * 50; x < app.width + 40; x += 100) {
      if (F) {
        const w = F(unpx(x, y), clockNow());
        a = norm(w.direction + 180);
        const z = Math.min(1.5, 0.45 + w.speed / 30);
        vx = sind(a) * z;
        vy = -cosd(a) * z;
      }
      const e = [x + vx * 26, y + vy * 26];
      line([x, y], e);
      for (const t of [150, 210]) line(e, [e[0] + sind(a + t) * 8, e[1] - cosd(a + t) * 8]);
    }
  ctx.globalAlpha = 1;
  ctx.fillStyle = c('land');
  ctx.strokeStyle = c('coast');
  ctx.lineWidth = 1.2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const r of land()) {
    r.forEach(([lon, lat], i) =>
      ctx[i ? 'lineTo' : 'moveTo'](
        ...px({
          lat,
          lon,
        }),
      ),
    );
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  // Outside the coastline data: say so, rather than drawing false open water
  const Q = V().chart,
    [x0, y0] = px({
      lat: Q.n,
      lon: Q.w,
    }),
    [x1, y1] = px({
      lat: Q.s,
      lon: Q.e,
    });
  ctx.fillStyle = c('line');
  ctx.beginPath();
  ctx.rect(0, 0, app.width, app.height);
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.fill('evenodd');
  const font = (n, w = 400) => {
    ctx.font = `${w} ${n}px B612, Verdana, sans-serif`;
  };
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  font(13);
  ctx.fillStyle = c('soft');
  if (x0 > 130) ctx.fillText('No map data here', x0 / 2, app.height / 2);
  else if (app.height - y1 > 70) ctx.fillText('No map data here', app.width / 2, (y1 + app.height) / 2);
  else if (app.width - x1 > 130) ctx.fillText('No map data here', (x1 + app.width) / 2, app.height / 2);
  const text = (t, x, y, col, halo = c('sea')) => {
    ctx.lineWidth = 4;
    ctx.strokeStyle = halo;
    ctx.strokeText(t, x, y);
    ctx.fillStyle = col;
    ctx.fillText(t, x, y);
  };
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  font(13);
  // Labels give way to more important ones: stops, then hazards, then places
  const used = [
    [0, 0, 220, 62],
    [app.width - 68, 0, app.width, 180],
    [0, app.height - 108, 220, app.height],
  ];
  const label = (t, x, y, weight, halo, spots) => {
    font(13, weight);
    const w = ctx.measureText(t).width;
    for (const [dx, dy] of spots) {
      const cx = x + dx * (w / 2 + 13),
        cy = y + dy,
        b = [cx - w / 2 - 3, cy - 10, cx + w / 2 + 3, cy + 10];
      if (
        b[0] < 2 ||
        b[2] > app.width - 2 ||
        b[1] < 2 ||
        b[3] > app.height - 2 ||
        used.some((u) => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1])
      )
        continue;
      used.push(b);
      text(t, cx, cy, c('ink'), halo);
      return;
    }
  };
  for (const h of V().hazards) {
    const [x, y] = px(h);
    if (x < 0 || x > app.width || y < 0 || y > app.height) continue;
    ctx.fillStyle = c('warn');
    ctx.strokeStyle = c('warnink');
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 11);
    ctx.lineTo(x + 11, y + 8);
    ctx.lineTo(x - 11, y + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = c('warnink');
    font(12, 700);
    ctx.fillText('!', x, y + 2);
    used.push([x - 11, y - 11, x + 11, y + 9]);
  }
  const route = (steps, col, w, dash) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.setLineDash(dash);
    ctx.lineCap = 'round';
    for (const q of steps) {
      ctx.beginPath();
      pathOf(q).forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...px(p)));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  };
  if (choice() && fast.rings && fast.show.length && app.mode === 'plan') {
    // only the leg being sailed (or searched), a handful of rings
    const leg = fast.busy ? fast.show.at(-1).to : left()[0]?.stop,
      mine = fast.show.filter((x) => x.to === leg),
      each = Math.max(1, Math.round(mine.length / 9));
    ctx.strokeStyle = c('ink');
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.3;
    mine.forEach((ring, i) => {
      if (i % each) return;
      const o = px(ring.from);
      ctx.beginPath();
      let last;
      for (const p of ring.pts) {
        const q = px(p);
        ctx[
          last && Math.hypot(q[0] - last[0], q[1] - last[1]) < Math.max(10, Math.hypot(q[0] - o[0], q[1] - o[1]) * 0.25)
            ? 'lineTo'
            : 'moveTo'
        ](...q);
        last = q;
      }
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  if (!app.draft && fast.plan && choice())
    route((following() ? app.simplePlan : fast.plan).steps, c('soft'), 2.5, [2, 7]); // the other route, for comparison
  drawHole(ctx, route, c('soft'));
  if (app.ghost) route(app.ghost, c('soft'), 2, [3, 7]);
  const shown = app.draft ? app.plan.steps : left(),
    first = shown[0],
    safe = !app.plan.bad;
  // Where you have been, then the later legs faintly, then this leg
  if (app.run.trail.length) {
    ctx.strokeStyle = c('ink');
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    [...app.run.trail, app.run.boat].forEach((q, i) => ctx[i ? 'lineTo' : 'moveTo'](...px(q)));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const thisLeg = shown.filter((q) => q.stop === first?.stop);
  ctx.globalAlpha = choice() === 'study' && following() ? 0.75 : 0.3; // comparing ways past the hole needs the whole line
  route(
    shown.filter((q) => q.stop !== first?.stop),
    c('hot'),
    2,
    [4, 8],
  );
  ctx.globalAlpha = 1;
  route(thisLeg.slice(1), safe ? c('hot') : c('stop'), 3, [9, 8]);
  if (first) {
    const f = {
      ...first,
      path: app.playing && app.player.rest ? app.player.rest : [app.run.boat, ...pathOf(first).slice(1)],
    };
    ctx.globalAlpha = 1;
    ctx.strokeStyle = c('bg');
    route([f], c('bg'), 9, []);
    route([f], safe ? c('hot') : c('stop'), 5, safe ? [] : [4, 9]);
  }
  // Stops
  const marks = [...new Map(app.plan.all.map((m) => [m.name, m])).values()];
  for (const l of marks) {
    const [x, y] = px(l);
    ctx.fillStyle = c('bg');
    ctx.strokeStyle = c('ink');
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, 7);
    ctx.fill();
    ctx.stroke();
    used.push([x - 8, y - 8, x + 8, y + 8]);
  }
  drawSpots(ctx, c('hot'), c('bg'));
  const spots = [];
  for (const { letter, p, mine } of routeLetters()) {
    let [x, y] = px(p);
    while (spots.some((q) => Math.abs(q[0] - x) < 25 && Math.abs(q[1] - y) < 25)) x -= 26; // side by side, never on top
    spots.push([x, y]);
    ctx.fillStyle = mine ? c('hot') : c('bg');
    ctx.strokeStyle = c('ink');
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.rect(x - 11, y - 11, 22, 22);
    ctx.fill();
    ctx.stroke();
    font(13, 700);
    ctx.fillStyle = mine ? c('onhot') : c('ink');
    ctx.fillText(letter, x, y + 1);
    used.push([x - 12, y - 12, x + 12, y + 12]);
  }
  // Step numbers, matching the list
  thisLeg.slice(0, 9).forEach((q, i) => {
    const mid = alongPath(i ? pathOf(q) : [app.run.boat, ...pathOf(q).slice(1)], 0.5).p,
      A = px(i ? q.from : app.run.boat),
      B = px(q.to);
    if (Math.hypot(B[0] - A[0], B[1] - A[1]) < 34) return;
    const [x, y] = px(mid);
    ctx.fillStyle = i ? c('bg') : c('hot');
    ctx.strokeStyle = i ? c('hot') : c('bg');
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, 7);
    ctx.fill();
    ctx.stroke();
    font(13, 700);
    ctx.fillStyle = i ? c('ink') : c('onhot');
    ctx.fillText(i + 1, x, y + 1);
  });
  {
    const [x, y] = px(app.run.boat);
    used.push([x - 16, y - 18, x + 16, y + 18]);
  }
  label('You', ...px(app.run.boat), 700, c('sea'), [
    [-1.15, 0],
    [1.15, 0],
    [0, 28],
  ]);
  for (const l of [...marks].reverse())
    label(l.name, ...px(l), 700, c('sea'), [
      [1, 0],
      [-1, 0],
      [0, 20],
      [0, -20],
    ]);
  for (const h of V().hazards)
    label(h.name, ...px(h), 400, c('sea'), [
      [1, 0],
      [0, 20],
      [-1, 0],
    ]);
  for (const [n, lat, lon] of V().labels)
    label(
      n,
      ...px({
        lat,
        lon,
      }),
      400,
      c('land'),
      [
        [0, 0],
        [0, 18],
        [0, -18],
      ],
    );
  ctx.textAlign = 'center';
  // Boat, and the sector it cannot sail into
  const [bx, by] = px(app.run.boat),
    hd = app.player.hd ?? first?.heading ?? app.plan.steps.at(-1)?.heading ?? W0.direction + 90;
  if (first?.kind === 'beat') {
    const t = targets(boat, W0.speed).beat.twa,
      a0 = ((W0.direction - t - 90) * Math.PI) / 180,
      a1 = ((W0.direction + t - 90) * Math.PI) / 180,
      R = Math.min(app.width, app.height) * 0.24;
    ctx.fillStyle = c('ink');
    ctx.globalAlpha = 0.13;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.arc(bx, by, R, a0, a1);
    ctx.fill();
    ctx.globalAlpha = 1;
    font(13);
    text("Can't sail here", bx + sind(W0.direction) * R * 0.78, by - cosd(W0.direction) * R * 0.78, c('ink'));
  }
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate((hd * Math.PI) / 180);
  ctx.fillStyle = c('ink');
  ctx.strokeStyle = c('bg');
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -19);
  ctx.quadraticCurveTo(12, -2, 7, 14);
  ctx.lineTo(-7, 14);
  ctx.quadraticCurveTo(-12, -2, 0, -19);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
  // Scale, in round miles
  const mi = [0.25, 0.5, 1, 2, 5, 10, 20, 50].find((m) => m * app.view.k > 46) ?? 50,
    sx = 14,
    sy = app.height - 74;
  ctx.strokeStyle = c('ink');
  ctx.lineWidth = 2;
  line([sx, sy], [sx + mi * app.view.k, sy]);
  line([sx, sy - 5], [sx, sy + 5]);
  line([sx + mi * app.view.k, sy - 5], [sx + mi * app.view.k, sy + 5]);
  ctx.textAlign = 'left';
  font(13);
  text(`${mi} nautical mile${mi > 1 ? 's' : ''}, north is up`, sx, sy - 15, c('ink'));
}
