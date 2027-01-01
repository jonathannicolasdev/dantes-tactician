import { offshoreLimit } from './config.ts';
import { localClock, mins, type Ctx } from './tactics.ts';
import { LIMITS } from './state.ts';

/** Reminders that must never depend on an AI model. Returns whatever is due and not yet sent. */
export function dueAlerts(c: Ctx): { key: string; text: string }[] {
  const now = c.now(),
    { pack, state } = c,
    out: { key: string; text: string }[] = [],
    leg = state.get('leg'),
    clock = localClock(pack.timezone, now);
  const since = (hhmm: string) => clock.minutes - (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));
  const limit = offshoreLimit(pack),
    offshoreEnd = limit?.at ?? Date.parse(pack.window.end);
  if (leg === 'offshore' && now >= Date.parse(pack.offshore.start) && now <= offshoreEnd) {
    for (const t of pack.offshore.positionReportTimes)
      if (since(t) >= 0 && since(t) < 10)
        out.push({
          key: `report:${pack.id}:${clock.date}:${t}`,
          text: `📍 ${t} position report is due. Send "report" for the text to SMS.`,
        });
    const left = (offshoreEnd - now) / 3.6e6,
      step = [1, 3, 6, 12].find((h) => left <= h);
    if (limit && step)
      out.push({
        key: `limit:${pack.id}:${step}`,
        text: `⏱ ${mins(left * 60)} to the ${limit.label}. Send "pace" to check.`,
      });
  }
  if (leg === 'inshore' && pack.inshore.days.includes(clock.date)) {
    const left = -since(pack.inshore.dailyFinish),
      step = [15, 60].find((m) => left <= m);
    if (left > 0 && step)
      out.push({
        key: `daily:${pack.id}:${clock.date}:${step}`,
        text: `⏱ ${left} min to today's ${pack.inshore.dailyFinish} finish limit.`,
      });
  }
  const w = state.latest('wind');
  if (state.get('mode') === 'racing' && w) {
    const age = (now - w.at) / 60000;
    if (age > LIMITS.wind.warn && age < LIMITS.wind.reject)
      out.push({ key: `stale:${w.at}`, text: `🌬 Your wind report is ${mins(age)} old. Send an update.` });
  }
  return out.filter((a) => !state.wasSent(a.key));
}
