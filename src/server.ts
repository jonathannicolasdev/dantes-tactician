// Map server for THIS computer only. Shares the bot's saved wind, current and position with the map, read-only.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { liveConditions, windGrid, type Live } from './forecast.ts';
import { liveBlocked, NeedInfo, type Ctx } from './tactics.ts';

const AREAS: Record<string, { chart: { w: number; e: number; s: number; n: number } }> = JSON.parse(
  readFileSync(new URL('../ui/races.json', import.meta.url), 'utf8'),
).areas;

export function mapServer(
  ctx: Ctx,
  fetchLive: typeof liveConditions = liveConditions,
  fetchGrid: typeof windGrid = windGrid,
) {
  const grids = new Map<string, { until: number; value: ReturnType<typeof windGrid> }>();
  const grid = (area: string) => {
    // only the built-in race areas, refreshed every half hour
    const hit = grids.get(area);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = area === 'busuanga' ? fetchGrid(AREAS[area]!.chart, 7, 5) : fetchGrid(AREAS[area]!.chart, 3, 3);
    grids.set(area, { until: Date.now() + 30 * 60000, value });
    value.catch(() => grids.delete(area));
    return value;
  };
  const cache = new Map<string, { until: number; value: Promise<Live> }>();
  const live = (lat: number, lon: number) => {
    const key = `${lat.toFixed(1)},${lon.toFixed(1)}`,
      hit = cache.get(key); // about 6 miles, finer than the models
    if (hit && hit.until > Date.now()) return hit.value;
    if (cache.size > 200) cache.clear();
    const value = fetchLive({ lat, lon });
    cache.set(key, { until: Date.now() + 5 * 60000, value });
    value.catch(() => cache.delete(key));
    return value;
  };
  const server = createServer(async (req, res) => {
    const send = (code: number, type: string, body: string) => {
      res.writeHead(code, {
        'content-type': type,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
        'cross-origin-resource-policy': 'same-origin',
      });
      res.end(body);
    };
    const json = (code: number, data: unknown) => send(code, 'application/json', JSON.stringify(data));
    // Only these names are accepted, so a web page elsewhere can't point its own domain at this server.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? ''))
      return json(403, { error: 'Local use only' });
    if (req.method !== 'GET') return json(405, { error: 'Read only' });
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/')
        return send(
          200,
          'text/html; charset=utf-8',
          readFileSync(new URL('../ui/tactician.html', import.meta.url), 'utf8'),
        );
      if (url.pathname === '/api/state')
        return json(200, {
          wind: ctx.state.latest('wind'),
          current: ctx.state.latest('current'),
          position: ctx.state.latest('position'),
        });
      if (url.pathname === '/api/grid') {
        const blocked = liveBlocked(ctx);
        if (blocked) return json(403, { error: blocked });
        const area = url.searchParams.get('area') ?? '';
        if (!Object.hasOwn(AREAS, area)) return json(400, { error: 'Unknown area' });
        return json(200, await grid(area));
      }
      if (url.pathname === '/api/live') {
        const blocked = liveBlocked(ctx);
        if (blocked) return json(403, { error: blocked });
        const lat = Number(url.searchParams.get('lat') || NaN),
          lon = Number(url.searchParams.get('lon') || NaN);
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return json(400, { error: 'Bad position' });
        return json(200, await live(lat, lon));
      }
      return json(404, { error: 'Not found' });
    } catch (e) {
      return json(e instanceof NeedInfo ? 502 : 500, { error: e instanceof NeedInfo ? e.message : 'Something failed' });
    }
  });
  return server;
}

if (import.meta.main ?? process.argv[1]?.endsWith('server.ts')) {
  const port = Number(process.env.MAP_PORT) || 3001,
    server = mapServer(createApp().ctx),
    address = `http://localhost:${port}`;
  server.on('error', (e: NodeJS.ErrnoException) => {
    console.error(
      e.code === 'EADDRINUSE'
        ? `Port ${port} is busy. The map may already be open at ${address}, or set MAP_PORT in .env.`
        : e.message,
    );
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`🗺  Map: ${address}\nOnly this computer can open it. Press Ctrl+C to stop.`);
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
    if (process.env.NO_OPEN !== '1')
      spawn(cmd, [address], { stdio: 'ignore', detached: true })
        .on('error', () => {})
        .unref();
  });
}
