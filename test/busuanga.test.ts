import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Agent, type Client } from '../src/agent/agent.ts';
import { dueAlerts } from '../src/alerts.ts';
import { respond } from '../src/app.ts';
import { loadBoat, loadPack } from '../src/config.ts';
import { State } from '../src/state.ts';
import type { Ctx } from '../src/tactics.ts';

let c: Ctx,
  t = 0;
const say = (s: string, a?: Agent) => respond(c, a, s);
beforeEach(() => {
  t = Date.parse('2025-01-09T12:00:00+08:00');
  c = {
    boat: loadBoat('boats/dantes.json'),
    pack: loadPack('packs/busuanga-practice.json'),
    state: new State(),
    now: () => t,
  };
});

test('racing mode is blocked and status says practice', async () => {
  assert.match(await say('racing'), /blocked/);
  assert.equal(c.state.get('mode'), undefined);
  assert.match(await say('status'), /PRACTICE ONLY/);
});
test('never routes across Lubang and Golo', async () => {
  await say('wind 20 from 045');
  await say('pos 14 7 120 34');
  assert.match(await say('to finish'), /Golo Pass first/);
  assert.match(await say('pace 6'), /crosses land/);
  await say('pos 13 30 120 15');
  assert.match(await say('to finish'), /Black Island Finish .*: 8\d\.\dnm/);
});
test('Golo Pass needs a position from the skipper', async () => {
  await say('wind 20 from 045');
  await say('pos 14 7 120 34');
  assert.match(await say('to golo'), /only a latitude/);
  assert.match(await say('mark golo 13 95 120 10'), /❓/);
  assert.match(await say('mark finish 13 41 120 10'), /already/);
  assert.match(await say('mark golo 13 41 120 10'), /Saved/);
  assert.match(await say('to golo'), /your waypoint/);
  assert.match(await say('marks'), /golo/);
});
test('the finish boat leaving is a target, not a time limit', async () => {
  await say('pos 13 30 120 15');
  assert.match(await say('pace 6'), /28\.0h to the finish boat leaving .*not a time limit/);
  await say('offshore');
  t = Date.parse('2025-01-10T13:30:00+08:00');
  assert.match(dueAlerts(c)[0]!.text, /not a time limit/);
  delete c.pack.offshore.target;
  assert.match(await say('pace'), /no offshore time limit/);
  assert.deepEqual(dueAlerts(c), []);
});
test('phone rule is findable, unknown current and courses are admitted', async () => {
  assert.match(await say('rules phone'), /not available to all boats/);
  assert.match(await say('course 8'), /no courses yet/);
  await say('wind 20 from 045');
  assert.match(await say('laylines'), /Current unknown/);
});
test('Claude is told it is practice data', async () => {
  let sys = '';
  const a = new Agent(
    {
      messages: {
        create: async (p: any) => {
          sys = p.system[0].text;
          return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] };
        },
      },
    } as unknown as Client,
    'x',
  );
  await say('how should I approach it?', a);
  assert.match(sys, /PRACTICE ONLY/);
});
test('Dantes is not listed as its own rival', () => {
  for (const p of ['packs/busuanga-practice.json', 'packs/boracay-2026.json'])
    assert.ok(!loadPack(p).competitors.some((x) => /^dantes/i.test(x.name)));
});
