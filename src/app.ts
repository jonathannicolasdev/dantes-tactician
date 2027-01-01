import Anthropic from '@anthropic-ai/sdk';
import { Agent } from './agent/agent.ts';
import { runCommand } from './commands.ts';
import { loadBoat, loadPack } from './config.ts';
import { State } from './state.ts';
import { NeedInfo, type Ctx } from './tactics.ts';

export function createApp({ simulate = false } = {}) {
  const pack = loadPack(),
    startAt = simulate && process.env.PRACTICE_NOW ? Date.parse(process.env.PRACTICE_NOW) : undefined;
  if (startAt !== undefined && Number.isNaN(startAt))
    throw new Error('PRACTICE_NOW needs a full time, for example 2025-01-09T12:00:00+08:00');
  const began = Date.now();
  // A simulated session keeps nothing, so practice data can't mix with real data.
  const ctx: Ctx = {
    boat: loadBoat(),
    pack,
    state: new State(startAt !== undefined ? ':memory:' : process.env.DB_FILE || 'tactician.db'),
    now: startAt !== undefined ? () => startAt + Date.now() - began : Date.now,
  };
  const agent = process.env.ANTHROPIC_API_KEY
    ? new Agent(new Anthropic({ timeout: 45_000, maxRetries: 1 }), process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-6')
    : undefined;
  return { ctx, handle: (text: string) => respond(ctx, agent, text) };
}

export async function respond(ctx: Ctx, agent: Agent | undefined, text: string): Promise<string> {
  try {
    const direct = await runCommand(ctx, text);
    if (direct !== undefined) return direct;
    if (ctx.state.get('mode') === 'racing' && process.env.ALLOW_AI_WHILE_RACING !== 'true')
      return '🏁 Claude is off in racing mode. Commands still work (send: help).';
    if (!agent) return "I don't know that command, and Claude isn't set up (ANTHROPIC_API_KEY). Send: help";
    return await agent.ask(ctx, text);
  } catch (e) {
    if (e instanceof NeedInfo) return e.message;
    console.error('[error]', e instanceof Error ? e.message : 'unknown');
    return "⚠️ Something failed. Commands like laylines and reef don't need Claude, so try those.";
  }
}
