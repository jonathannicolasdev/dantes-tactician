// Live wind, GPS, and reports shared from the bot.
import { rangeBearing } from '../../src/engine/geo.ts';
import { onLand } from '../../src/engine/plan.ts';
import { fitLeg } from './chart.js';
import { $ } from './format.js';
import { ask, isModel, net, served } from './network.js';
import { render } from './screens.js';
import { V, app, land, replan, store } from './state.js';

const idle = () => app.mode === 'plan' && !app.playing && !app.drag;

const inArea = (p) => {
  const B = V().bounds;
  return p.lat >= B.s && p.lat <= B.n && p.lon >= B.w && p.lon <= B.e && !onLand(p, land());
};

const okWind = (w) => w && Number.isFinite(w.direction) && Number.isFinite(w.speed),
  okCur = (c) => c && Number.isFinite(c.set) && Number.isFinite(c.speed);

function setWind(w, at, src) {
  const n = {
      direction: w.direction,
      speed: w.speed,
      gust: w.gust > w.speed ? w.gust : 0,
    },
    same = JSON.stringify(n) === JSON.stringify(app.run.wind);
  app.run.wind = n;
  app.run.windAt = at;
  app.run.windSrc = src;
  return !same;
}

function setCurrent(c, at, src) {
  const same = c.set === app.run.current.set && c.speed === app.run.current.speed;
  app.run.current = {
    set: c.set,
    speed: c.speed,
  };
  app.run.currentAt = at;
  app.run.currentSrc = src;
  return !same;
}

const settle = (changed) => {
  if (changed) replan();
  else store.set();
  render();
};

export async function pullWind() {
  const area = app.run.venue;
  try {
    const d = await ask(`/api/live?lat=${app.run.boat.lat}&lon=${app.run.boat.lon}`);
    if (!net.wind || app.run.venue !== area || !idle() || !okWind(d.wind)) return;
    net.note = '';
    let ch = setWind(d.wind, d.at, d.source);
    if (okCur(d.current) && app.run.currentSrc !== 'you') ch = setCurrent(d.current, d.at, 'ocean model') || ch;
    settle(ch);
  } catch (e) {
    if (net.wind) {
      net.note = `${e.message === 'Failed to fetch' ? 'The map server has stopped.' : e.message} Still using the ${app.run.windAt ? 'last' : 'example'} wind.`;
      if (idle()) render();
    }
  }
}
// Whatever you last told the bot shows up here too. The newest report wins.

// Whatever you last told the bot shows up here too. The newest report wins.
async function pullBot() {
  try {
    const d = await ask('/api/state');
    if (!idle()) return;
    let ch = false;
    const young = (r, h) => r && Date.now() - r.at < h * 3.6e6;
    if (!net.wind && young(d.wind, 3) && d.wind.at > app.run.windAt && okWind(d.wind.value))
      ch = setWind(d.wind.value, d.wind.at, isModel(d.wind.source) ? d.wind.source : 'bot');
    if (
      young(d.current, 12) &&
      d.current.at > app.run.currentAt &&
      okCur(d.current.value) &&
      !isModel(d.current.source)
    )
      ch = setCurrent(d.current.value, d.current.at, 'bot') || ch;
    if (!net.gps && !V().calm && young(d.position, 2) && d.position.at > app.run.posAt && inArea(d.position.value)) {
      app.run.boat = {
        lat: d.position.value.lat,
        lon: d.position.value.lon,
      };
      app.run.trail = [];
      app.run.posAt = d.position.at;
      ch = true;
    }
    if (ch) settle(true);
  } catch {}
}

app.gpsWatch = null;

export const gpsOff = (note) => {
  if (app.gpsWatch !== null) navigator.geolocation.clearWatch(app.gpsWatch);
  app.gpsWatch = null;
  net.gps = false;
  net.note = note ?? '';
  if (app.mode === 'plan') render();
};

$('lw').onclick = () => {
  net.wind = !net.wind;
  net.note = net.wind ? 'Getting live wind…' : '';
  render();
  if (net.wind) pullWind();
};

$('lg').onclick = () => {
  if (net.gps) return gpsOff();
  if (!navigator.geolocation) return gpsOff('This browser has no location service.');
  net.gps = true;
  net.note = 'Finding you…';
  render();
  let firstFix = true;
  app.gpsWatch = navigator.geolocation.watchPosition(
    (g) => {
      if (!idle()) return;
      const p = {
        lat: +g.coords.latitude.toFixed(5),
        lon: +g.coords.longitude.toFixed(5),
      };
      if (!inArea(p)) return gpsOff(`You're outside this map, so the boat stays where it is.`);
      net.note = '';
      const far = rangeBearing(app.run.boat, p).distanceNm > 0.02;
      if (far) app.run.trail = [];
      app.run.boat = p;
      app.run.posAt = Date.now();
      settle(far);
      if (firstFix) {
        firstFix = false;
        fitLeg();
        if (net.wind) pullWind();
      }
    },
    (e) =>
      gpsOff(
        e.code === 1 ? 'Location is blocked. Allow it for this page in your browser.' : "Couldn't find your location.",
      ),
    {
      enableHighAccuracy: true,
      maximumAge: 10000,
      timeout: 20000,
    },
  );
};

if (served) {
  pullBot();
  setInterval(pullBot, 30000);
  setInterval(() => {
    if (net.wind) pullWind();
  }, 10 * 60000);
}

// ── Start
