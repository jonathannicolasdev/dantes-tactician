import { createInterface } from 'node:readline';
import { dueAlerts } from './alerts.ts';
import { createApp } from './app.ts';
const { ctx, handle } = createApp({ simulate: true });
if (ctx.pack.practiceOnly) console.log(`🧪 PRACTICE ONLY. ${ctx.pack.practiceOnly}`);
console.log(`${ctx.boat.name} tactician. Type "help", or "quit" to leave.`);
const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
const check = () => {
  for (const a of dueAlerts(ctx)) {
    console.log(a.text);
    ctx.state.markSent(a.key, Date.now());
  }
};
const timer = setInterval(check, 30_000);
check();
rl.prompt();
for await (const line of rl) {
  if (line.trim() === 'quit') break;
  if (line.trim()) console.log((await handle(line)) + '\n');
  rl.prompt();
}
clearInterval(timer);
rl.close();
