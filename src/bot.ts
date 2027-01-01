import { Bot } from 'grammy';
import { dueAlerts } from './alerts.ts';
import { createApp } from './app.ts';

const token = process.env.TELEGRAM_BOT_TOKEN,
  owner = Number(process.env.OWNER_ID);
if (!token) {
  console.error('Set TELEGRAM_BOT_TOKEN in .env');
  process.exit(1);
}
const { ctx, handle } = createApp();
const bot = new Bot(token);

// Only the owner, only in a private chat. Groups are refused, so nobody else can read or send.
bot.use(async (c, next) => {
  if (owner && c.from?.id === owner && c.chat?.type === 'private') return next();
  console.log(
    `Ignored user id ${c.from?.id}${owner ? '' : ' (if this is you, put it in .env as OWNER_ID and restart)'}`,
  );
});
bot.on('message:location', async (c) => {
  const { latitude: lat, longitude: lon } = c.message.location;
  ctx.state.record('position', { lat, lon }, 'phone GPS', c.message.date * 1000);
  await c.reply(`✅ Position ${lat.toFixed(4)}, ${lon.toFixed(4)}`);
});
// Live location sharing arrives as edits. Save quietly.
bot.on('edited_message:location', (c) => {
  const { latitude: lat, longitude: lon } = c.editedMessage.location;
  ctx.state.record('position', { lat, lon }, 'phone GPS', (c.editedMessage.edit_date ?? c.editedMessage.date) * 1000);
});
// Not awaited by the update loop: a slow Claude answer must not hold up a quick "reef" or "wind" message.
bot.on('message:text', (c) => {
  const pending = handle(c.message.text);
  void (async () => {
    await c.replyWithChatAction('typing').catch(() => {});
    const reply = await pending;
    for (let i = 0; i < reply.length; i += 4000) await c.reply(reply.slice(i, i + 4000));
  })().catch((e) => console.error('[telegram]', e instanceof Error ? e.message : 'send failed'));
});
bot.catch((e) => console.error('[telegram]', e.error instanceof Error ? e.error.message : 'error'));

let busy = false;
setInterval(async () => {
  if (!owner || busy) return;
  busy = true;
  try {
    for (const a of dueAlerts(ctx)) {
      await bot.api.sendMessage(owner, a.text);
      ctx.state.markSent(a.key, Date.now());
    }
  } catch {
    console.error('[alerts] send failed, will retry');
  } finally {
    busy = false;
  }
}, 30_000);

await bot.start({
  allowed_updates: ['message', 'edited_message'],
  onStart: () => console.log(`${ctx.boat.name} tactician is running.`),
});
