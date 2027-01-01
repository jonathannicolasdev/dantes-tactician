import { readFileSync } from 'node:fs';
import { z } from 'zod';

const angle = z.number().min(0).max(360);
const target = z.object({ twa: z.number().min(20).max(180), speed: z.number().positive() });
const boatSchema = z.object({
  name: z.string(),
  type: z.string(),
  calibrated: z.boolean(),
  windInput: z.enum(['true', 'magnetic']),
  leewayDeg: z.number().min(0).max(20),
  hasSpinnaker: z.boolean(),
  tackSeconds: z.number(),
  gybeSeconds: z.number(),
  reef: z.object({ first: z.number(), deep: z.number(), retire: z.number(), minutes: z.number() }),
  polar: z
    .array(z.object({ tws: z.number().positive(), beat: target, reach: z.number().positive(), run: target }))
    .min(2)
    .refine((p) => p.every((r, i) => i === 0 || r.tws > p[i - 1]!.tws), 'Polar rows must be in rising wind order'),
});
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const iso = z
  .string()
  .refine((s) => /(Z|[+-]\d\d:\d\d)$/.test(s) && !Number.isNaN(Date.parse(s)), 'Needs a date with a timezone offset');
const packSchema = z.object({
  id: z.string(),
  name: z.string(),
  practiceOnly: z.string().optional(),
  source: z.string(),
  timezone: z.string(),
  window: z.object({ start: iso, end: iso }),
  magneticVariation: z.number().min(-40).max(40),
  offshore: z.object({
    start: iso,
    deadline: iso.optional(),
    target: z.object({ at: iso, label: z.string() }).optional(),
    finishMark: z.string(),
    positionReportTimes: z.array(hhmm),
  }),
  inshore: z.object({ days: z.array(z.string().regex(/^\d{4}-\d\d-\d\d$/)), dailyFinish: hhmm }),
  comms: z.object({ vhf: z.number(), raceOffice: z.string(), contact: z.string() }),
  typicalCurrent: z.object({ set: angle, speed: z.number().min(0) }),
  forecastPoint: z.object({ lat: z.number(), lon: z.number() }),
  marks: z.record(
    z.string(),
    z.object({
      name: z.string(),
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
      note: z.string().optional(),
      disputed: z.string().optional(),
      blockedFromNorth: z.object({ lat: z.number(), reason: z.string() }).optional(),
    }),
  ),
  nonPointMarks: z.record(z.string(), z.string()),
  courses: z.record(
    z.string(),
    z.object({
      distanceNm: z.number(),
      note: z.string().optional(),
      legs: z.array(z.object({ mark: z.string(), rounding: z.string() })),
    }),
  ),
  rules: z.array(z.object({ ref: z.string(), text: z.string() })),
  localNotes: z.array(z.string()),
  competitors: z.array(z.object({ name: z.string(), type: z.string(), notes: z.string() })),
});
export type Boat = z.infer<typeof boatSchema>;
export type Pack = z.infer<typeof packSchema>;
/** The time to sail against: a hard limit if the race has one, otherwise a softer target, otherwise nothing. */
export const offshoreLimit = (p: Pack) =>
  p.offshore.deadline
    ? { at: Date.parse(p.offshore.deadline), label: 'offshore time limit', hard: true }
    : p.offshore.target
      ? { at: Date.parse(p.offshore.target.at), label: p.offshore.target.label, hard: false }
      : undefined;

const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
export const loadBoat = (f = process.env.BOAT_FILE || 'boats/dantes.json'): Boat => boatSchema.parse(read(f));

/** Problems a schema can't see. Errors stop the bot; undisputed duplicates are errors on purpose. */
export function packProblems(p: Pack): string[] {
  const out: string[] = [],
    marks = Object.entries(p.marks);
  if (!p.marks[p.offshore.finishMark]) out.push(`Finish mark "${p.offshore.finishMark}" doesn't exist.`);
  for (const [n, c] of Object.entries(p.courses))
    for (const l of c.legs)
      if (!p.marks[l.mark] && !p.nonPointMarks[l.mark]) out.push(`Course ${n} uses unknown mark "${l.mark}".`);
  marks.forEach(([a, m], i) =>
    marks.slice(i + 1).forEach(([b, o]) => {
      if (m.lat === o.lat && m.lon === o.lon && !(m.disputed && o.disputed))
        out.push(`Marks "${a}" and "${b}" have identical coordinates.`);
    }),
  );
  if (Date.parse(p.window.start) >= Date.parse(p.window.end)) out.push('The race window ends before it starts.');
  return out;
}
export function loadPack(f = process.env.RACE_PACK || 'packs/boracay-2026.json'): Pack {
  const p = packSchema.parse(read(f)),
    bad = packProblems(p);
  if (bad.length) throw new Error(`Race pack ${f} has problems:\n- ${bad.join('\n- ')}`);
  return p;
}
