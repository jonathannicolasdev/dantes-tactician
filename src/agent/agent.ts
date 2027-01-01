import type Anthropic from '@anthropic-ai/sdk';
import { diff } from '../engine/geo.ts';
import type { Ctx } from '../tactics.ts';
import { runTool, toolList } from './tools.ts';

export type Client = { messages: { create(p: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> } };
const MAX_STEPS = 6;

const system = (
  c: Ctx,
) => `You are the tactician for ${c.boat.name}, a ${c.boat.type} yacht, for ${c.pack.name}. Your skipper reads you on a phone, often on a moving boat.${c.pack.practiceOnly ? `\nPRACTICE ONLY: ${c.pack.practiceOnly} Say this in every brief, and never present its dates or rules as current.` : ''}

Rules you never break:
- Every bearing, distance, time and speed you state comes from a tool result or from the skipper. Never work one out yourself. If no tool gives it, say so.
- Check get_boat_state before tactical advice. Pass on any warning about old, typical or disputed data.
- If information is missing, say exactly what the skipper should send. Do not assume it.
- Local notes are general patterns. Never present them as current conditions.
- You cannot change saved data. If the skipper tells you new wind in a sentence, ask them to send it as: wind 33 from 052 g42
- Safety outranks race position. In danger, tell them to follow their own judgement and emergency procedures, VHF 16.

Style: start with the call, then one or two sentences of reason. At most 6 short lines, or 12 for a brief. Plain text, no markdown. Say how sure you are when it matters.
A "brief" covers conditions, course, start, first beat, reefing, time limits and the one thing to get right.
The boat ${c.boat.hasSpinnaker ? 'carries' : 'has no'} spinnaker.`;

/** Degree figures in the reply that appear in neither the tool results nor the conversation. */
export function unsupportedBearings(reply: string, evidence: string) {
  const known = (evidence.match(/\d{1,3}(?:\.\d+)?/g) ?? []).map(Number);
  const said = [...reply.matchAll(/(?<![\d.])(\d{1,3})\s*(?:°|degrees\b)/g)].map((m) => Number(m[1]));
  return [...new Set(said)].filter((n) => !known.some((k) => Math.abs(diff(k, n)) < 1));
}

export class Agent {
  private history: { q: string; a: string }[] = [];
  private client: Client;
  private model: string;
  constructor(client: Client, model: string) {
    this.client = client;
    this.model = model;
  }

  async ask(c: Ctx, question: string, onTool?: (name: string) => void): Promise<string> {
    const messages: Anthropic.MessageParam[] = this.history.flatMap(({ q, a }) => [
      { role: 'user' as const, content: q },
      { role: 'assistant' as const, content: a },
    ]);
    messages.push({ role: 'user', content: question });
    let evidence = question + ' ' + this.history.map((h) => h.q).join(' ');
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await this.client.messages.create({
        model: this.model,
        max_tokens: 2000,
        tools: toolList,
        messages,
        system: [{ type: 'text', text: system(c), cache_control: { type: 'ephemeral' } }],
      });
      const calls = res.content.filter((b) => b.type === 'tool_use');
      if (res.stop_reason === 'tool_use' && calls.length) {
        messages.push({ role: 'assistant', content: res.content });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const t of calls) {
          onTool?.(t.name);
          const r = await runTool(c, t.name, t.input);
          evidence += ' ' + r.text;
          results.push({ type: 'tool_result', tool_use_id: t.id, content: r.text, is_error: r.isError });
        }
        messages.push({ role: 'user', content: results });
        continue;
      }
      let reply = res.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      if (!reply) return "I couldn't answer that. Try a direct command (send: help).";
      if (res.stop_reason === 'max_tokens') reply += '\n⚠️ This answer was cut short.';
      const bad = unsupportedBearings(reply, evidence);
      if (bad.length)
        reply += `\n⚠️ Don't use ${bad.map((b) => `${b}°`).join(', ')}: it didn't come from the calculator.`;
      this.history = [...this.history, { q: question, a: reply }].slice(-4);
      return reply;
    }
    return 'That took too many steps. Try a direct command (send: help).';
  }
}
