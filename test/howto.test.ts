import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runTool } from '../src/agent/tools.ts';
import { respond } from '../src/app.ts';
import { loadBoat, loadPack } from '../src/config.ts';
import { GUIDES, howToText } from '../src/howto.ts';
import { State } from '../src/state.ts';
const c = {
  boat: loadBoat('boats/dantes.json'),
  pack: loadPack('packs/boracay-2026.json'),
  state: new State(),
  now: Date.now,
};
const order = (t: string, ...w: RegExp[]) =>
  w.reduce((from, r) => {
    const i = t.slice(from).search(r);
    assert.ok(i >= 0, `${r} missing or out of order`);
    return from + i;
  }, 0);

test('guides open from plain commands, with jibe spelled either way', async () => {
  for (const q of ['how to tack', 'how do i gybe?', 'How to jibe', 'how to reef'])
    assert.match(await respond(c, undefined, q), /Helm:/);
  assert.equal(await respond(c, undefined, 'how to jibe'), howToText('gybe'));
  assert.match((await runTool(c, 'how_to', { move: 'reef' })).text, /REEF/);
  assert.equal((await runTool(c, 'how_to', { move: 'fly' })).isError, true);
});
test('safety-critical order is right', () => {
  order(
    howToText('reef'),
    /Clip on/,
    /Let off the vang/,
    /topping lift so the boom cannot drop/,
    /Lower the halyard/,
    /front reef ring/,
    /tighten the halyard/,
    /back reef ring/,
    /Ease the topping lift/,
    /tighten the vang/,
  );
  order(
    howToText('gybe'),
    /Clear the boom path/,
    /Release the preventer/,
    /boom is in the middle/,
    /Gybing!/,
    /let the mainsheet out/,
  );
  order(howToText('tack'), /Ready to tack/, /Tacking!/, /Let the old jib sheet go/, /new jib sheet in/);
  for (const g of Object.values(GUIDES)) assert.match(g.danger, /boom/i);
});
