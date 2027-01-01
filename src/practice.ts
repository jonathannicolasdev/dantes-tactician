// Terminal session on the Busuanga practice pack, with the clock set to the 2025 race.
process.env.RACE_PACK = 'packs/busuanga-practice.json';
process.env.PRACTICE_NOW ||= '2025-01-09T12:00:00+08:00';
await import('./cli.ts');
export {};
