import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Agent, unsupportedBearings, type Client } from '../src/agent/agent.ts';
import { runTool, toolList } from '../src/agent/tools.ts';
import { dueAlerts } from '../src/alerts.ts';
import { respond } from '../src/app.ts';
import { loadBoat, loadPack } from '../src/config.ts';
import { State } from '../src/state.ts';
import type { Ctx } from '../src/tactics.ts';

let c: Ctx,
  t = 0;
const at = (iso: string) => {
  t = Date.parse(iso);
};
const say = (s: string, a?: Agent) => respond(c, a, s);
beforeEach(() => {
  delete process.env.ALLOW_AI_WHILE_RACING;
  at('2026-03-13T10:00:00+08:00');
  c = {
    boat: loadBoat('boats/dantes.json'),
    pack: loadPack('packs/boracay-2026.json'),
    state: new State(),
    now: () => t,
  };
});

const fake = (...turns: object[]) => {
  const sent: any[] = [];
  const client = {
    messages: {
      create: async (p: any) => {
        sent.push(structuredClone(p));
        return turns.shift();
      },
    },
  } as unknown as Client;
  return { sent, agent: new Agent(client, 'test') };
};
const text = (s: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: s }] });
const use = (name: string, input = {}) => ({
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id: 'x', name, input }],
});

test('magnetic in, magnetic out', async () => {
  assert.match(await say('wind 20 from 052'), /052°M \(050°T\)/);
  assert.match(await say('laylines'), /Starboard: steer 004°M/);
});
test('a bad report never replaces a good one', async () => {
  await say('wind 20 from 052');
  await say('wind 20 from 999');
  await say('wind 30');
  assert.equal(c.state.latest('wind')!.value.speed, 20);
});
test('old wind is flagged, very old wind is refused', async () => {
  await say('wind 20 from 052');
  t += 42 * 60000;
  assert.match(await say('laylines'), /42 min old/);
  t += 4 * 3.6e6;
  assert.match(await say('laylines'), /too old to use/);
});
test('disputed marks are refused, good marks work', async () => {
  await say('wind 20 from 052');
  await say('pos 11.90 121.90');
  assert.match(await say('to carabao'), /won't navigate/);
  assert.match(await say("to willy's"), /Willy's Mark: 3\.7nm/);
});
test('position report is filled in', async () => {
  await say('pos 14 26.2 121 45.8');
  at('2026-03-13T10:05:00+08:00');
  assert.match(await say('report'), /Dantes 1005 14 26\.2 121 45\.8/);
});
test('courses, flags and rules', async () => {
  assert.match(await say('course 8'), /Willy's Mark: PORT/);
  assert.match(await say('course wl2'), /WL2/);
  assert.match(await say('course 99'), /No course/);
  assert.match(await say('flag red'), /PORT/);
  assert.match(await say('rules protest'), /90 minutes/);
});
test('questions that merely mention a keyword go to Claude', async () => {
  const f = fake(text('ok'));
  assert.equal(await say('what position should I take at the gate?', f.agent), 'ok');
  assert.equal(f.sent.length, 1);
});
test('racing mode blocks Claude unless allowed', async () => {
  const f = fake(text('ok'));
  await say('racing');
  assert.match(await say('what now?', f.agent), /Claude is off/);
  assert.equal(f.sent.length, 0);
  process.env.ALLOW_AI_WHILE_RACING = 'true';
  assert.equal(await say('what now?', f.agent), 'ok');
});
test('Claude gets tool results, and its real numbers pass', async () => {
  await say('wind 20 from 052');
  const f = fake(use('calc_laylines'), text('Starboard, steer 004°.'));
  assert.equal(await say('which way?', f.agent), 'Starboard, steer 004°.');
  assert.match(f.sent[1].messages.at(-1).content[0].content, /LAYLINES/);
});
test('an invented bearing is called out', async () => {
  await say('wind 20 from 052');
  const f = fake(use('calc_laylines'), text('Steer 217°.'));
  assert.match(await say('which way?', f.agent), /Don't use 217°/);
  assert.deepEqual(unsupportedBearings('steer 004° then 88°', '004 090'), [88]);
});
test('a looping or failing Claude is contained', async () => {
  const f = fake(...Array.from({ length: 9 }, () => use('get_boat_state')));
  assert.match(await say('hm?', f.agent), /too many steps/);
  assert.equal(f.sent.length, 6);
  const broken = new Agent(
    {
      messages: {
        create: async () => {
          throw new Error('down');
        },
      },
    } as Client,
    'x',
  );
  assert.match(await say('hm?', broken), /don't need Claude/);
});
test('tools are read-only and bad calls are safe', async () => {
  const before = JSON.stringify([c.state.latest('wind'), c.state.get('course'), c.state.get('mode')]);
  for (const d of toolList)
    if (d.name !== 'get_forecast') await runTool(c, d.name, { mark: 'willys', course: '8', bearing: 90, keyword: '' });
  assert.equal(JSON.stringify([c.state.latest('wind'), c.state.get('course'), c.state.get('mode')]), before);
  assert.equal((await runTool(c, 'constructor', {})).isError, true);
  assert.equal((await runTool(c, 'gate_choice', { bearing: 'x' })).isError, true);
});
test('position report alerts fire once, including midnight, only offshore and in season', async () => {
  at('2026-03-11T00:02:00+08:00');
  assert.equal(dueAlerts(c).length, 0);
  await say('offshore');
  const a = dueAlerts(c);
  assert.match(a[0]!.text, /00:00/);
  c.state.markSent(a[0]!.key, t);
  assert.equal(dueAlerts(c).length, 0);
  at('2027-01-01T18:00:00+08:00');
  assert.equal(dueAlerts(c).length, 0);
});
test('time limit and stale wind alerts', async () => {
  await say('offshore');
  at('2026-03-12T12:30:00+08:00');
  assert.match(
    dueAlerts(c)
      .map((a) => a.key)
      .join(),
    /limit:boracay-2026:3/,
  );
  at('2026-03-13T16:45:00+08:00');
  await say('inshore');
  await say('racing');
  await say('wind 20 from 050');
  t += 25 * 60000;
  const s = dueAlerts(c)
    .map((a) => a.key)
    .join();
  assert.match(s, /stale/);
  assert.match(s, /daily/);
});
