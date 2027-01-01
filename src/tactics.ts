// Joins saved state to the engine. Both the typed commands and Claude's tools use this, so they can't disagree.
import { offshoreLimit, type Boat, type Pack } from './config.ts';
import { rangeBearing, toMagnetic } from './engine/geo.ts';
import { laylines, lineBias, pace, reefAdvice, routeToMark, type Current } from './engine/sailing.ts';
import { LIMITS, type Reading, type State } from './state.ts';

export class NeedInfo extends Error {}
export type Ctx = { boat: Boat; pack: Pack; state: State; now: () => number };

const three = (d: number) => String(Math.round(d) % 360).padStart(3, '0');
export const deg = (c: Ctx, t: number) => `${three(toMagnetic(t, c.pack.magneticVariation))}°M (${three(t)}°T)`;
export const mins = (m: number) => (m < 90 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`);
const HOWTO = {
  wind: 'Send: wind 33 from 052 g42',
  position: 'Share your location, or send: pos 14 26.2 121 45.8',
  current: 'Send: current 225 1.6',
};

/** Live data is off while racing unless you say the rules allow it. */
export const liveBlocked = (c: Ctx) =>
  c.state.get('mode') === 'racing' && process.env.ALLOW_LIVE_DATA_WHILE_RACING !== 'true'
    ? 'Live data is off in racing mode, because race rules may not allow it.'
    : undefined;
const isModel = (source: string) => source.endsWith('model');
export function need<K extends 'wind' | 'position' | 'current'>(c: Ctx, kind: K) {
  const r = c.state.latest(kind);
  if (!r) throw new NeedInfo(`I don't have your ${kind} yet. ${HOWTO[kind]}`);
  const age = (c.now() - r.at) / 60000;
  if (age > LIMITS[kind].reject)
    throw new NeedInfo(`Your last ${kind} report is ${mins(age)} old, which is too old to use. ${HOWTO[kind]}`);
  return {
    ...r,
    warning:
      age > LIMITS[kind].warn
        ? `⚠️ ${kind} report is ${mins(age)} old. Update it if it has changed.`
        : isModel(r.source)
          ? kind === 'current'
            ? '⚠️ Current is an ocean-model estimate. It is weak near coasts and in narrow passes.'
            : `⚠️ Wind is from a weather model (${r.source}), not measured on your boat.`
          : undefined,
  };
}
export function currentOrTypical(c: Ctx): Reading<Current> & { warning?: string } {
  const r = c.state.latest('current');
  if (r && (c.now() - r.at) / 60000 <= LIMITS.current.reject) return need(c, 'current');
  return {
    value: c.pack.typicalCurrent,
    source: 'typical',
    at: c.now(),
    warning:
      c.pack.typicalCurrent.speed > 0
        ? `⚠️ Current is the typical value, not observed. ${HOWTO.current}`
        : `⚠️ Current unknown, so none is included. ${HOWTO.current}`,
  };
}
const lines = (...l: (string | undefined | false)[]) => l.filter(Boolean).join('\n');
const uncal = (c: Ctx) => !c.boat.calibrated && '⚠️ Boat speeds are estimates until you calibrate the profile.';

export function laylineText(c: Ctx) {
  const w = need(c, 'wind'),
    cur = currentOrTypical(c),
    l = laylines(c.boat, w.value, cur.value);
  return lines(
    `📐 LAYLINES (wind ${deg(c, w.value.direction)})`,
    `Starboard: steer ${deg(c, l.starboard.heading)}, track ${deg(c, l.starboard.track)}`,
    `Port: steer ${deg(c, l.port.heading)}, track ${deg(c, l.port.track)}`,
    w.warning,
    cur.warning,
    uncal(c),
  );
}
export function reefText(c: Ctx) {
  const w = need(c, 'wind'),
    r = reefAdvice(c.boat, w.value);
  return lines(
    `⚓ ${r.level}: ${r.basis}kt ${r.gustReported ? 'including gusts' : 'steady, no gust reported'}. First reef ${c.boat.reef.first}kt, deep reef ${c.boat.reef.deep}kt.`,
    (r.level === 'REEF' || r.level === 'DEEP REEF') && `Allow about ${c.boat.reef.minutes} min. Send: how to reef`,
    w.warning,
  );
}
export function findMark(c: Ctx, name: string) {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const saved = c.state.savedMarks(c.pack.id)[key];
  if (saved) return { name: `${key} (your waypoint)`, ...saved, blockedFromNorth: undefined };
  const hit =
    Object.entries(c.pack.marks).find(
      ([id, m]) => id.toLowerCase() === key || m.name.toLowerCase().replace(/[^a-z0-9]/g, '') === key,
    ) ?? Object.entries(c.pack.marks).find(([id]) => key.length > 3 && key.startsWith(id.toLowerCase()));
  const known = c.pack.nonPointMarks[key];
  if (!hit && known) throw new NeedInfo(`⛔ ${known}\nThen save it: mark ${key} [lat deg min] [lon deg min]`);
  if (!hit) throw new NeedInfo(`I don't have a position for "${name}". Marks: ${Object.keys(c.pack.marks).join(', ')}`);
  if (hit[1].disputed)
    throw new NeedInfo(
      `⛔ I won't navigate to ${hit[1].name}: ${hit[1].disputed} Check the official Sailing Instructions and fix the race pack.`,
    );
  return hit[1];
}
export function routeText(c: Ctx, name: string) {
  const mark = findMark(c, name),
    pos = need(c, 'position'),
    w = need(c, 'wind'),
    cur = currentOrTypical(c);
  if (mark.blockedFromNorth && pos.value.lat > mark.blockedFromNorth.lat)
    throw new NeedInfo(`⛔ Not in a straight line from here. ${mark.blockedFromNorth.reason}`);
  const r = routeToMark(c.boat, pos.value, mark, w.value, cur.value);
  const head = `🎯 ${mark.name}: ${r.distanceNm.toFixed(1)}nm at ${deg(c, r.bearing)}`;
  const body =
    r.kind === 'unreachable'
      ? r.reason
      : r.kind === 'direct'
        ? `You can lay it on ${r.tack}. Steer ${deg(c, r.heading)}, about ${r.sog.toFixed(1)}kt over ground, ${mins(r.minutes)}.`
        : lines(
            `${r.kind === 'beat' ? 'Beat' : 'Run'}: about ${mins(r.minutes)} total.`,
            `Starboard ${mins(r.starboardMinutes)} at ${deg(c, r.starboardHeading)}`,
            `Port ${mins(r.portMinutes)} at ${deg(c, r.portHeading)}`,
            `Long tack is ${r.longTack}. Sailing it first usually keeps your options open.`,
          );
  return lines(
    head,
    body,
    pos.warning,
    w.warning,
    cur.warning,
    '⚠️ Ignores land, shallows and traffic. Check the chart.',
    uncal(c),
  );
}
export function lineText(c: Ctx, kind: 'line' | 'gate', bearing: number) {
  const w = need(c, 'wind'),
    b = lineBias(bearing, w.value.direction);
  const end =
    kind === 'line'
      ? { left: 'PIN (left) end', right: 'BOAT (right) end' }
      : { left: 'LEFT gate mark', right: 'RIGHT gate mark' };
  return lines(
    b.looksReversed && '❓ That bearing looks reversed. Measure from the left end to the right end, looking upwind.',
    !b.looksReversed &&
      (b.favoured === 'even'
        ? '⚖️ Close to even.'
        : `✅ ${end[b.favoured]} is favoured by ${Math.round(b.biasDeg)}° (sides as seen looking upwind).`),
    w.warning,
  );
}
export function paceText(c: Ctx, speed?: number) {
  const o = c.pack.offshore,
    limit = offshoreLimit(c.pack);
  if (!limit) return 'This race pack has no offshore time limit.';
  const left = (limit.at - c.now()) / 3.6e6;
  if (left <= 0) return `⏱ ${c.pack.name}: the ${limit.label} has passed.`;
  const pos = need(c, 'position'),
    finish = c.pack.marks[o.finishMark]!,
    d = rangeBearing(pos.value, finish).distanceNm,
    p = pace(d, left, speed);
  return lines(
    `⏱ ${d.toFixed(0)}nm to the finish in a straight line, ${left.toFixed(1)}h to the ${limit.label}.`,
    `You need to average ${p.requiredKts.toFixed(1)}kt.`,
    p.bufferHours === undefined
      ? 'Add your average speed for a margin, for example: pace 6.2'
      : p.bufferHours >= 0
        ? `✅ At ${speed}kt you finish with ${p.bufferHours.toFixed(1)}h to spare.`
        : `🚨 At ${speed}kt you miss it by ${(-p.bufferHours).toFixed(1)}h.`,
    finish.blockedFromNorth && pos.value.lat > finish.blockedFromNorth.lat
      ? `⚠️ That line crosses land. ${finish.blockedFromNorth.reason} The real distance is longer.`
      : '⚠️ The real distance is longer because of land and tacking.',
    pos.warning,
  );
}
export function courseText(c: Ctx, id: string) {
  const k = Object.keys(c.pack.courses).find((x) => x.toLowerCase() === id.toLowerCase()),
    course = k && c.pack.courses[k];
  if (!Object.keys(c.pack.courses).length)
    throw new NeedInfo('This race pack has no courses yet. They come from the official Sailing Instructions.');
  if (!course) throw new NeedInfo(`No course "${id}". Available: ${Object.keys(c.pack.courses).join(', ')}`);
  const list = course.legs.map((l, i) => {
    const m = c.pack.marks[l.mark];
    return `${i + 1}. ${m?.name ?? l.mark}: ${l.rounding}${m?.disputed ? ' ⛔ position disputed' : ''}`;
  });
  return lines(
    `📋 Course ${k}, about ${course.distanceNm}nm`,
    ...list,
    course.note,
    'Check against the official Sailing Instructions.',
  );
}
export function rulesText(c: Ctx, topic = '') {
  const q = topic.toLowerCase().trim(),
    hits = c.pack.rules.filter((r) => !q || `${r.ref} ${r.text}`.toLowerCase().includes(q));
  return hits.length
    ? hits.map((r) => `${r.ref}: ${r.text}`).join('\n')
    : `Nothing in the race pack mentions "${topic}". Check the official Sailing Instructions.`;
}
export function localClock(tz: string, t: number) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(t)
      .map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hhmm: `${p.hour}:${p.minute}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
  };
}
export function reportText(c: Ctx) {
  const dm = (x: number) => {
    const a = Math.round(Math.abs(x) * 600) / 600;
    const d = Math.floor(a + 1e-9);
    return `${d} ${Math.abs((a - d) * 60).toFixed(1)}`;
  };
  const pos = need(c, 'position'),
    t = localClock(c.pack.timezone, c.now()).hhmm.replace(':', '');
  return lines(
    '📍 Text this to the race office:',
    `${c.boat.name} ${t} ${dm(pos.value.lat)} ${dm(pos.value.lon)}`,
    `To: ${c.pack.comms.raceOffice} (${c.pack.comms.contact}). Resend until you get COPY.`,
    pos.warning,
  );
}
export function statusText(c: Ctx) {
  const show = (k: 'wind' | 'position' | 'current', f: (v: any) => string) => {
    const r = c.state.latest(k);
    return `${k}: ${r ? `${f(r.value)}, ${mins((c.now() - r.at) / 60000)} ago${isModel(r.source) ? `, ${r.source}` : ''}` : 'not set'}`;
  };
  return lines(
    `⛵ ${c.boat.name} / ${c.pack.name}`,
    c.pack.practiceOnly && `🧪 PRACTICE ONLY. ${c.pack.practiceOnly}`,
    `mode: ${c.state.get('mode') ?? 'planning'}, leg: ${c.state.get('leg') ?? 'not set'}, course: ${c.state.get('course') ?? 'not set'}`,
    `windward mark: ${c.state.get('windwardRounding') ?? 'rounding not confirmed'}`,
    show('wind', (v) => `${v.speed}kt from ${deg(c, v.direction)}${v.gust ? ` g${v.gust}` : ''}`),
    show('position', (v) => `${v.lat.toFixed(4)}, ${v.lon.toFixed(4)}`),
    show('current', (v) => `${v.speed}kt toward ${deg(c, v.set)}`),
    !c.pack.practiceOnly && c.now() > Date.parse(c.pack.window.end) && '⚠️ This race is over. Load a new race pack.',
  );
}
