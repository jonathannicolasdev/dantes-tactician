import type Anthropic from '@anthropic-ai/sdk';
import { toTrue } from '../engine/geo.ts';
import { forecast } from '../forecast.ts';
import { howToText, type Move } from '../howto.ts';
import * as T from '../tactics.ts';

type Def = {
  description: string;
  props?: Record<string, object>;
  run: (c: T.Ctx, a: Record<string, unknown>) => string | Promise<string>;
};
const str = (description: string) => ({ type: 'string', description });
const bearing = {
  type: 'number',
  minimum: 0,
  maximum: 360,
  description: 'Magnetic bearing from the LEFT end to the RIGHT end, looking upwind',
};
const line =
  (kind: 'line' | 'gate'): Def['run'] =>
  (c, a) => {
    const b = Number(a.bearing);
    if (!(b >= 0 && b <= 360)) throw new T.NeedInfo('bearing must be 0-360');
    return T.lineText(c, kind, toTrue(b, c.pack.magneticVariation));
  };

// Every tool is read-only. Only the skipper's own typed commands change saved state.
const defs: Record<string, Def> = {
  get_boat_state: {
    description:
      'Latest wind, position, current, mode, leg and course, with the age of each reading. Call this first for any tactical question.',
    run: T.statusText,
  },
  calc_laylines: {
    description: 'Headings and ground tracks for both tacks upwind, using the saved wind and current.',
    run: T.laylineText,
  },
  calc_reef: { description: "Reefing advice from the saved wind and this boat's thresholds.", run: T.reefText },
  route_to_mark: {
    description: 'Distance, bearing, time on each tack and the long tack from the current position to a mark.',
    props: { mark: str('Mark id or name') },
    run: (c, a) => T.routeText(c, String(a.mark)),
  },
  start_line_bias: { description: 'Which end of the start line is favoured.', props: { bearing }, run: line('line') },
  gate_choice: { description: 'Which leeward gate mark is favoured.', props: { bearing }, run: line('gate') },
  check_time_limit: {
    description: 'Average speed needed to make the offshore time limit or target time.',
    run: (c) => T.paceText(c),
  },
  get_course: {
    description: 'Marks and roundings for a course number.',
    props: { course: str('For example 8 or WL1') },
    run: (c, a) => T.courseText(c, String(a.course)),
  },
  search_rules: {
    description: 'Search the sailing instructions summary with ONE keyword. An empty string lists everything.',
    props: { keyword: str('One word, for example protest') },
    run: (c, a) => T.rulesText(c, String(a.keyword ?? '')),
  },
  how_to: {
    description:
      'Checked step-by-step instructions for tacking, gybing or reefing. Use this instead of your own memory.',
    props: { move: { type: 'string', enum: ['tack', 'gybe', 'reef'] } },
    run: (_c, a) => {
      if (!['tack', 'gybe', 'reef'].includes(String(a.move))) throw new T.NeedInfo('move must be tack, gybe or reef');
      return howToText(a.move as Move);
    },
  },
  get_local_notes: {
    description:
      'Local knowledge for this venue: typical wind, shadows, current. General patterns, not live conditions.',
    run: (c) => c.pack.localNotes.join('\n'),
  },
  get_competitors: {
    description: 'Notes on rival boats from past races.',
    run: (c) => c.pack.competitors.map((x) => `${x.name} (${x.type}): ${x.notes}`).join('\n'),
  },
  get_forecast: {
    description: 'Wind forecast for the next 24 hours at the boat, or at the venue if there is no position.',
    run: (c) => {
      const b = T.liveBlocked(c);
      if (b) throw new T.NeedInfo(b);
      return forecast(c.state.latest('position')?.value ?? c.pack.forecastPoint, c.pack.timezone);
    },
  },
};

export const toolList: Anthropic.Tool[] = Object.entries(defs).map(([name, d]) => ({
  name,
  description: d.description,
  input_schema: {
    type: 'object',
    properties: d.props ?? {},
    required: Object.keys(d.props ?? {}),
    additionalProperties: false,
  },
}));

export async function runTool(c: T.Ctx, name: string, input: unknown): Promise<{ text: string; isError: boolean }> {
  const d = Object.hasOwn(defs, name) ? defs[name] : undefined;
  if (!d) return { text: `Unknown tool ${name}`, isError: true };
  try {
    return { text: await d.run(c, (input ?? {}) as Record<string, unknown>), isError: false };
  } catch (e) {
    return { text: e instanceof T.NeedInfo ? e.message : 'Tool failed', isError: true };
  }
}
