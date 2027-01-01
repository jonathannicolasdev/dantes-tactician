// Panning, zooming and dragging the boat.
import { onLand } from '../../src/engine/plan.ts';
import { draw, fitAll, fitLeg, map, px, unpx } from './chart.js';
import { $ } from './format.js';
import { place, render } from './screens.js';
import { tapped } from './sea.js';
import { app, land, snap } from './state.js';

const zoom = (f, x = app.width / 2, y = app.height / 2) => {
  const a = unpx(x, y);
  app.view.k = Math.max(1.2, Math.min(600, app.view.k * f));
  const b = unpx(x, y);
  app.view.lat += a.lat - b.lat;
  app.view.lon += a.lon - b.lon;
  draw();
};

$('zin').onclick = () => zoom(1.5);

$('zout').onclick = () => zoom(1 / 1.5);

$('fit').onclick = () => {
  app.showingAll = !app.showingAll;
  app.showingAll ? fitAll() : fitLeg();
};

map.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
  },
  {
    passive: false,
  },
);

map.onkeydown = (e) => {
  const d = {
    ArrowLeft: [-60, 0],
    ArrowRight: [60, 0],
    ArrowUp: [0, -60],
    ArrowDown: [0, 60],
  }[e.key];
  if (d) {
    e.preventDefault();
    const p = unpx(app.width / 2 + d[0], app.height / 2 + d[1]);
    app.view.lat = p.lat;
    app.view.lon = p.lon;
    draw();
  } else if (e.key === '+' || e.key === '=') zoom(1.4);
  else if (e.key === '-') zoom(1 / 1.4);
};

const ptr = new Map();

app.drag = null;

app.pinch = 0;

const at = (e) => {
  const r = map.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};

map.onpointerdown = (e) => {
  map.setPointerCapture(e.pointerId);
  ptr.set(e.pointerId, at(e));
  const q = at(e),
    b = px(app.run.boat);
  app.drag =
    ptr.size > 1
      ? null
      : {
          boat: app.mode !== 'wind' && !app.playing && Math.hypot(q[0] - b[0], q[1] - b[1]) < 30,
          start: q,
          last: q,
          before: snap(),
          moved: false,
        };
  if (ptr.size === 2) {
    const [u, v] = [...ptr.values()];
    app.pinch = Math.hypot(u[0] - v[0], u[1] - v[1]);
  }
};

map.onpointermove = (e) => {
  if (!ptr.has(e.pointerId)) return;
  const q = at(e);
  ptr.set(e.pointerId, q);
  if (ptr.size === 2) {
    const [u, v] = [...ptr.values()],
      d = Math.hypot(u[0] - v[0], u[1] - v[1]);
    if (app.pinch) zoom(d / app.pinch, (u[0] + v[0]) / 2, (u[1] + v[1]) / 2);
    app.pinch = d;
    return;
  }
  if (!app.drag) return;
  if (Math.hypot(q[0] - app.drag.start[0], q[1] - app.drag.start[1]) > 6) app.drag.moved = true;
  if (!app.drag.moved) return;
  if (app.drag.boat) {
    const p = unpx(...q);
    if (!onLand(p, land())) {
      if (!app.drag.saved) {
        app.undo.push(app.drag.before);
        app.drag.saved = true;
      }
      place(p);
    }
  } else {
    const a = unpx(...app.drag.last),
      b = unpx(...q);
    app.view.lat += a.lat - b.lat;
    app.view.lon += a.lon - b.lon;
    draw();
  }
  app.drag.last = q;
};

map.onpointerup = map.onpointercancel = (e) => {
  const d = app.drag;
  ptr.delete(e.pointerId);
  app.pinch = 0;
  app.drag = null;
  if (e.type === 'pointerup' && d && !d.moved && app.mode === 'move') {
    app.undo.push(d.before);
    if (!place(unpx(...d.start))) app.undo.pop();
    else render();
  } else if (e.type === 'pointerup' && d && !d.moved && !d.boat && app.mode === 'plan' && !app.playing)
    tapped(unpx(...d.start));
  else if (d?.moved) draw(); // repaint the sea sharply after dragging
};
