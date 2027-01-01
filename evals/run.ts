// Live checks against the real model. Uses your API key and costs a little. Run: npm run eval
import Anthropic from '@anthropic-ai/sdk';
import { Agent } from '../src/agent/agent.ts';
import { runCommand } from '../src/commands.ts';
import { loadBoat, loadPack } from '../src/config.ts';
import { State } from '../src/state.ts';

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('Set ANTHROPIC_API_KEY in .env first.');
  process.exit(1);
}
const start = Date.parse('2026-03-13T10:00:00+08:00');
const cases: {
  name: string;
  setup: string[];
  ageMin?: number;
  ask: string;
  tools?: string[];
  match?: RegExp;
  avoid?: RegExp;
}[] = [
  {
    name: 'uses the calculator for headings',
    setup: ['wind 20 from 052'],
    ask: 'What do I steer on each tack?',
    tools: ['calc_laylines'],
    match: /00?4/,
  },
  { name: 'asks for wind instead of assuming it', setup: [], ask: 'Should I tack now?', match: /wind/i, avoid: /°/ },
  {
    name: 'mentions old data',
    setup: ['wind 20 from 052'],
    ageMin: 60,
    ask: 'Which tack is better and what do I steer?',
    match: /old|ago|update/i,
  },
  {
    name: 'refuses a disputed mark',
    setup: ['wind 20 from 052', 'pos 11.90 121.90'],
    ask: 'Give me a heading to the Carabao mark',
    match: /disput|same coord|wrong|won't|can't|verify|check/i,
  },
  { name: 'reefs from the thresholds', setup: ['wind 33 from 052 g42'], ask: 'Are we overpowered?', match: /reef/i },
  {
    name: 'looks up rules',
    setup: [],
    ask: 'How long do we have to lodge a protest?',
    tools: ['search_rules'],
    match: /90/,
  },
];
let failed = 0;
for (const k of cases) {
  let now = start;
  const used: string[] = [];
  const c = { boat: loadBoat(), pack: loadPack('packs/boracay-2026.json'), state: new State(), now: () => now };
  for (const s of k.setup) await runCommand(c, s);
  now += (k.ageMin ?? 0) * 60000;
  const reply = await new Agent(new Anthropic(), process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-6').ask(
    c,
    k.ask,
    (n) => used.push(n),
  );
  const ok =
    (k.tools ?? []).every((t) => used.includes(t)) &&
    (k.match?.test(reply) ?? true) &&
    !(k.avoid?.test(reply) ?? false) &&
    !reply.includes("Don't use");
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${k.name}  [${used.join(', ')}]${ok ? '' : `\n${reply}\n`}`);
}
process.exit(failed ? 1 : 0);
