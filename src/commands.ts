import { parsePosition, parseWind } from './engine/parse.ts';
import { toTrue } from './engine/geo.ts';
import { reefAdvice, shift } from './engine/sailing.ts';
import { forecast, liveConditions } from './forecast.ts';
import { howToText, type Move } from './howto.ts';
import * as T from './tactics.ts';

export const HELP = `⛵ COMMANDS
wind 33 from 052 g42   save wind
current 225 1.6        flows toward, knots
pos 14 26.2 121 45.8   or share your location
live                   wind and current from the internet
laylines · reef · status · forecast
how to tack · how to gybe · how to reef
to finish              route to a mark
mark buoy 14 10 120 30  save a waypoint from your chart
line 142 / gate 142    bearing left end to right end, looking upwind
course 8 · marks · rules protest
flag red / flag green  windward mark rounding
pace 6.2 · report      offshore limit, position SMS
offshore / inshore     set the leg
racing / planning      racing turns Claude off
brief, or any question goes to Claude`;

/** Handles typed commands with no AI. Returns undefined when the message is a question for Claude. */
export async function runCommand(c: T.Ctx, input: string): Promise<string | undefined> {
  const text = input.trim(),
    s = text
      .toLowerCase()
      .replace(/^\//, '')
      .replace(/[?!.]+$/, '');
  const arg = (re: RegExp) => s.match(re)?.[1];
  const fromInput = (d: number, ref?: string) =>
    (ref ?? c.boat.windInput) === 'true' ? d : toTrue(d, c.pack.magneticVariation);

  if (/^wind\b.*\d/.test(s) || /^wind(\s+[nsew]{1,3})?$/.test(s) || /^\d+\s*(kts?|knots?)?\s+(from|at)\s+\d/.test(s)) {
    const p = parseWind(s);
    if (!p.ok) return `❓ ${p.reason}`;
    const before = c.state.latest('wind'),
      v = p.value;
    const wind = {
      direction: fromInput(v.direction, v.reference),
      speed: v.speed,
      ...(v.gust !== undefined ? { gust: v.gust } : {}),
    };
    c.state.record('wind', wind, 'skipper', c.now());
    const sh = before && c.now() - before.at < 90 * 60000 ? shift(before.value.direction, wind.direction) : undefined,
      r = reefAdvice(c.boat, wind);
    return [
      `✅ Wind ${wind.speed}kt from ${T.deg(c, wind.direction)}${wind.gust ? ` g${wind.gust}` : ''}`,
      sh &&
        sh.degrees >= 5 &&
        `↪️ Shifted ${Math.round(sh.degrees)}° ${sh.direction}: header on ${sh.headed}, lift on ${sh.headed === 'port' ? 'starboard' : 'port'}.`,
      r.level !== 'FULL SAIL' && T.reefText(c),
    ]
      .filter(Boolean)
      .join('\n');
  }
  let m = s.match(/^current\s+(\d{1,3})\s+(\d+(?:\.\d+)?)$/);
  if (m) {
    if (+m[1]! > 360 || +m[2]! > 10) return '❓ Check those numbers. Example: current 225 1.6';
    c.state.record('current', { set: fromInput(+m[1]!), speed: +m[2]! }, 'skipper', c.now());
    return `✅ Current ${m[2]}kt toward ${T.deg(c, fromInput(+m[1]!))}`;
  }
  if (/^pos(ition)?\s+-?\d/.test(s)) {
    const p = parsePosition(text);
    if (!p.ok) return `❓ ${p.reason}`;
    c.state.record('position', p.value, 'skipper', c.now());
    return `✅ Position ${p.value.lat.toFixed(4)}, ${p.value.lon.toFixed(4)}`;
  }
  if ((m = s.match(/^mark\s+([a-z][a-z0-9]{1,15})\s+(-?\d.*)$/))) {
    if (c.pack.marks[m[1]!]) return `❓ ${m[1]} is already in the race pack. Pick another name.`;
    const p = parsePosition(m[2]!);
    if (!p.ok)
      return `❓ ${p.reason.replace('pos 14', 'mark name 14').replace(', or share your location in Telegram', '')}`;
    c.state.saveMark(c.pack.id, m[1]!, p.value);
    return `✅ Saved ${m[1]} at ${p.value.lat.toFixed(4)}, ${p.value.lon.toFixed(4)}. Check it against your chart.`;
  }
  if ((m = s.match(/^how (?:do (?:i|you|we) |to )?(tack|gybe|jibe|reef)$/)))
    return howToText((m[1] === 'jibe' ? 'gybe' : m[1]) as Move);
  if (/^laylines?$/.test(s)) return T.laylineText(c);
  if (/^(should i )?reef( now)?$/.test(s)) return T.reefText(c);
  if ((m = s.match(/^to (\S+(?: \S+)?)$/))) return T.routeText(c, m[1]!);
  if ((m = s.match(/^(line|gate)\s+(\d{1,3})$/)))
    return +m[2]! > 360 ? '❓ Bearings run 000-360.' : T.lineText(c, m[1] as 'line' | 'gate', fromInput(+m[2]!));
  if (/^(line|gate)$/.test(s))
    return `❓ Add the bearing from the left end to the right end, looking upwind. Example: ${s} 142`;
  const course = arg(/^course\s+(\w+)$/);
  if (course) {
    const t = T.courseText(c, course);
    c.state.set('course', course.toUpperCase());
    return t;
  }
  const flag = arg(/^(?:w |ww |windward )?flag (?:is )?(red|green)$/);
  if (flag) {
    const r = flag === 'red' ? 'PORT' : 'STARBOARD';
    c.state.set('windwardRounding', r);
    return `🚩 ${flag.toUpperCase()} flag: round the windward mark to ${r}.`;
  }
  if (s === 'marks')
    return [
      ...Object.entries(c.pack.marks).map(
        ([id, k]) => `${k.disputed ? '⛔' : '•'} ${id}: ${k.name}${k.disputed ? ' (position disputed)' : ''}`,
      ),
      ...Object.entries(c.state.savedMarks(c.pack.id)).map(
        ([id, p]) => `• ${id}: your waypoint ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`,
      ),
    ].join('\n');
  if ((m = s.match(/^rules?(?: (.+))?$/))) return T.rulesText(c, m[1]);
  if ((m = s.match(/^pace(?: check)?(?:\s+(\d+(?:\.\d+)?))?$/))) return T.paceText(c, m[1] ? +m[1] : undefined);
  if (s === 'report') return T.reportText(c);
  if (s === 'live' || s === 'forecast') {
    const b = T.liveBlocked(c);
    if (b) return `🏁 ${b}`;
  }
  if (s === 'live') {
    const at = c.state.latest('position'),
      p = at?.value ?? c.pack.forecastPoint,
      l = await liveConditions(p);
    const t = c.now() - (Date.now() - l.at);
    c.state.record('wind', l.wind, l.source, t);
    if (l.current) c.state.record('current', l.current, 'ocean model', t);
    const r = reefAdvice(c.boat, l.wind);
    return [
      `📡 Wind ${l.wind.speed}kt from ${T.deg(c, l.wind.direction)}${l.wind.gust ? ` g${l.wind.gust}` : ''}, ${l.source}`,
      l.current
        ? `Current ${l.current.speed}kt toward ${T.deg(c, l.current.set)}, ocean model`
        : 'No current data here.',
      at ? 'For your last position.' : 'You have no position saved, so this is for the race area.',
      'Not measured on your boat. Send your own wind report to replace it.',
      r.level !== 'FULL SAIL' && T.reefText(c),
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (s === 'forecast') return forecast(c.state.latest('position')?.value ?? c.pack.forecastPoint, c.pack.timezone);
  if (s === 'offshore' || s === 'inshore') {
    c.state.set('leg', s);
    return `✅ Leg set to ${s}. Reminders are on for the race dates.`;
  }
  if (s === 'racing' && c.pack.practiceOnly) return `⛔ Racing mode is blocked. ${c.pack.practiceOnly}`;
  if (s === 'racing' || s === 'planning') {
    c.state.set('mode', s);
    return s === 'racing' && process.env.ALLOW_AI_WHILE_RACING !== 'true'
      ? '🏁 Racing mode. Claude is off. Check that the remaining tools are allowed under your race rules.'
      : `✅ ${s} mode.`;
  }
  if (s === 'status') return T.statusText(c);
  if (s === 'help' || s === 'start') return HELP;
  return undefined;
}
