# Dantes Tactician

A sailing tactics trainer and race planner for the Busuanga Cup and the Boracay races. It tells you what to steer, for how long and what comes next, in plain words, on a real coastline.

It runs as a map in your browser, in the terminal, or as a Telegram bot. The sailing maths is ordinary tested code. Claude is optional, and only explains and answers questions.

![Watching a race, with a callout at every turn](docs/screenshots/watch-race.png)

> **For planning and practice only.** It knows the coastline but not depth, reefs, buoys or traffic. Never steer by it alone.

## Try it

**No install:** download [`ui/tactician.html`](ui/tactician.html) and open it in a browser. It is one file and works offline.

**With live wind and GPS** (needs [Node.js](https://nodejs.org) 22.18 or newer):

```bash
npm install
npm run map
```

The map opens at `http://localhost:3001`. Only your own computer can reach it.

## What it does

### Pick a race or a stage

A short training race, the Busuanga Cup in four stages or as a whole, and the Boracay courses that can be planned safely. Six Boracay courses are locked, and the screen says why.

![Choosing a race](docs/screenshots/choose-race.png)

### Read the water

In **Real sea**, the colour of the water shows the wind, as it does on the water. Pale and smooth is a hole. Darker is a puff. Whitecaps mean strong wind. Land throws a wind shadow, so on light days you often have to go wide to find the breeze. The app points out better wind in sight and whether it pays to go there, or you can tap the sea and sail to it yourself.

![Real sea: darker water has more wind](docs/screenshots/real-sea.png)

The broad wind can come from a live forecast. The shadows, puffs and holes are simulated on top, because no weather service can see them. **Steady wind** switches all of it off.

### Study the Mindoro wind hole

In the northeast monsoon the sea behind Mindoro can have far less wind than a forecast suggests. Turn on **Mindoro wind hole** in any Busuanga race, and choose how far it reaches and how much wind is left. The app then plans the ways past it, and times each one twice: with the hole where you expect it, and with the hole 10 miles wider.

- **Trust the forecast**: planned as if the hole weren't there, then sailed through it.
- **Skirt the edge**: keeps just outside the hole you expect.
- **Go far out**: 10, 20 or 30 miles west of the direct line. Usually a little slower, but safe if the hole is wider than you thought.
- **Go round Cabra**: skips Golo Pass and stays outside Lubang, as [two boats did in 2022](https://www.sail-world.com/news/247246/BPI-Busuanga-Cup-2022-and-Doni-Altura-Inshores). Whole race only.

![The wind hole behind Mindoro, with four routes past it](docs/screenshots/wind-hole.png)

Its shape was drawn to match one forecast map. The size and strength are guesses to study with.

### Find the fastest route

An optional add-on, off by default and remembered for each race. It spreads out from the boat in small time steps, keeps the furthest points, stays off the coast and Apo Reef, and traces back from the finish. This is called isochrone routing. You can switch between **Simple** and **Fastest** at any time.

![The fastest route beside the simple one](docs/screenshots/fastest-route.png)

### Learn as you go

Step-by-step guides with moving diagrams for tacking, gybing and reefing. Change the wind and see how the plan would change before you use it. There are bright, dusk and night colours.

![Phone screens: the plan, how to gybe, changing the wind, and night colours](docs/screenshots/phone.png)

| On the map                  | What it does                                               |
| --------------------------- | ---------------------------------------------------------- |
| **Watch race**              | Plays the whole race. Press again to pause                 |
| **Restart** / **Back**      | Return to the start / undo one step                        |
| **Few turns, Normal, Lots** | How much to zigzag                                         |
| **Live wind**               | Wind and current for the boat's position, every 10 minutes |
| **My GPS**                  | Follows your computer's location                           |
| **Reset all**               | Puts back the start position and example wind              |

## In the terminal or Telegram

```bash
npm run practice   # Busuanga, with the clock set to the 2025 race
npm run cli        # Boracay
```

| Type                           | You get                                                  |
| ------------------------------ | -------------------------------------------------------- |
| `wind 20 from 045 g28`         | Saves the wind. Unclear reports are refused, not guessed |
| `pos 13 30 120 15`             | Saves your position                                      |
| `laylines` · `reef` · `pace 6` | Headings, reefing advice, time check                     |
| `to finish`                    | The route to a mark                                      |
| `live` · `forecast`            | Wind now · the next 24 hours                             |
| `how to gybe`                  | Step-by-step instructions                                |
| `help`                         | Everything else                                          |

Reports sent here appear on the map within 30 seconds.

<details>
<summary><b>Set up the Telegram bot</b></summary>

1. Copy `.env.example` to `.env`. Never commit `.env`.
2. Create a bot with **@BotFather** and fill in `TELEGRAM_BOT_TOKEN`.
3. Run `npm start` and message the bot. It prints your user ID. Put that in `OWNER_ID` and restart.
4. Optional: add `ANTHROPIC_API_KEY` for free-form questions and briefs, then run `npm run eval` to check Claude's answers. That makes a few paid calls.

The bot answers only your user ID, in a private chat, and opens no network ports.

</details>

## Before you trust it

- **Race rules.** Racing Rule 41 limits outside help, and the 2025 Busuanga instructions barred receiving messages that weren't available to every boat, phones included. Ask the organisers. In the bot, `racing` mode turns Claude and live data off by default.
- **Boat speeds are estimates.** "Fastest" means fastest for an estimated boat until `boats/dantes.json` holds real numbers.
- **The Busuanga data is from 2025** and is marked practice only. Boracay is from 2026.
- **Four Boracay marks are disputed** in the source data, so nothing here will navigate to them.
- **Start lines, windward marks and the gates between stages are examples.** The race committee sets the real ones.
- **The real sea is a simulation.** Shadow lengths, puff sizes and the stronger wind near Calavite are estimates. It teaches the habit of looking for wind. It can't show you where the wind is today.
- **Live wind and current are computer models,** not measurements. The current is weak near coasts and in narrow passes.

## How it works

```
Your reports · phone GPS · weather services
                  │
           src/engine/          sailing maths, no AI
           ├── sailing.ts       laylines, leeway, current, reefing
           ├── plan.ts          ordered steps that avoid land
           ├── isochrone.ts     fastest-route search
           ├── sea.ts           wind shadows, puffs, holes and waves
           ├── hole.ts          the big calm behind Mindoro
           └── parse.ts         reads typed wind and positions
                  │
      ┌───────────┴───────────┐
   ui/                      src/
   the map                  terminal, Telegram, reminders,
                            local map server, Claude's read-only tools
```

| Folder            | What's in it                                                       |
| ----------------- | ------------------------------------------------------------------ |
| `src/engine/`     | The sailing engine, shared by everything                           |
| `src/agent/`      | Claude's tools and loop. It can read, never change, your data      |
| `ui/app/`         | The map, in small modules. `ui/tactician.html` is built from these |
| `ui/races.json`   | Every race, stage, guide point and hazard                          |
| `packs/`          | Marks, courses and rules for each event                            |
| `boats/`          | Your boat's speeds, angles and reefing limits                      |
| `test/`, `evals/` | Offline tests, and live checks of Claude                           |

## Changing things

| To                    | Do this                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| Use your own boat     | Edit `boats/dantes.json`, then `npm run build-ui`                                                 |
| Add an event          | Copy a file in `packs/`, run `npm run check-pack packs/yours.json`, and set `RACE_PACK` in `.env` |
| Add a race to the map | Edit `ui/races.json`, then `npm run build-ui`                                                     |
| Check your work       | `npm test` and `npm run typecheck`                                                                |
| Tidy the code         | `npm run format`                                                                                  |

## Credits

- Coastline: [GSHHG](https://www.soest.hawaii.edu/pwessel/gshhg/), LGPL, simplified by `ui/make-coast.py`
- Weather: [Open-Meteo](https://open-meteo.com) (no key, non-commercial use), or [OpenWeather](https://openweathermap.org) with a key
- 2025 Busuanga instructions and the 2024 race report: [Sail-World](https://www.sail-world.com)
