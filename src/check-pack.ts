import { loadPack } from './config.ts';
const p = loadPack(process.argv[2]);
console.log(`${p.name}: structure OK, ${Object.keys(p.marks).length} marks, ${Object.keys(p.courses).length} courses.`);
for (const m of Object.values(p.marks)) if (m.disputed) console.log(`  DISPUTED  ${m.name}: ${m.disputed}`);
if (p.practiceOnly) console.log(`  PRACTICE ONLY: ${p.practiceOnly}`);
else if (Date.parse(p.window.end) < Date.now()) console.log('  NOTE: this race is over.');
