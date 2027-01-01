export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };
const no = (reason: string) => ({ ok: false as const, reason });
const POINTS = ['n', 'nne', 'ne', 'ene', 'e', 'ese', 'se', 'sse', 's', 'ssw', 'sw', 'wsw', 'w', 'wnw', 'nw', 'nnw'];

/** Reads a wind report. If anything is missing or ambiguous it refuses instead of guessing. */
export function parseWind(
  input: string,
): Parsed<{ direction: number; speed: number; gust?: number; reference?: 'true' | 'magnetic' }> {
  let t = input
    .toLowerCase()
    .replace(/^\s*\/?wind\b/, ' ')
    .replace(/[,°]/g, ' ');
  const example = 'Try: wind 33 from 052 g42';
  if (/-\s*\d/.test(t)) return no(`Use single, positive numbers. ${example}`);
  let gust: number | undefined, direction: number | undefined, reference: 'true' | 'magnetic' | undefined;
  t = t.replace(/\bg(?:usts?|usting)?\s*(?:to\s*)?(\d+(?:\.\d+)?)/, (_, g) => {
    gust = Number(g);
    return ' ';
  });
  const setDir = (d: string, ref?: string) => {
    direction = Number(d);
    if (ref) reference = ref.startsWith('t') ? 'true' : 'magnetic';
    return ' ';
  };
  t = t.replace(/\bfrom\s+(\d{1,3})(?![\d.])\s*(true|t|magnetic|mag|m)?\b/, (_, d, r) => setDir(d, r));
  if (direction === undefined) {
    const three = [...t.matchAll(/(?<![\d.])(\d{3})(?![\d.])\s*(true|t|magnetic|mag|m)?\b/g)];
    if (three.length > 1) return no(`I see two directions. ${example}`);
    if (three[0]) {
      const m = three[0];
      t = t.replace(m[0], setDir(m[1]!, m[2]));
    }
  }
  if (direction === undefined) {
    const words = (t.match(/\b[nsew]{1,3}\b/g) ?? []).filter((w) => POINTS.includes(w));
    if (words.length > 1) return no(`I see two directions. ${example}`);
    if (words[0]) direction = POINTS.indexOf(words[0]) * 22.5;
  }
  const nums = (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (nums.length === 0) return no(`I need a wind speed. ${example}`);
  if (nums.length > 1)
    return no(`I can't tell speed from direction. Write directions with three digits or "from". ${example}`);
  if (direction === undefined) return no(`I need a wind direction too. ${example}`);
  const speed = nums[0]!;
  if (direction > 360) return no(`${direction} isn't a compass direction (000-360).`);
  if (speed > 100 || (gust ?? 0) > 150) return no("That speed looks wrong, so I haven't saved it.");
  if (gust !== undefined && gust < speed)
    return no(`The gust (${gust}) is lower than the steady wind (${speed}). Please check.`);
  return {
    ok: true,
    value: {
      direction: direction % 360,
      speed,
      ...(gust !== undefined ? { gust } : {}),
      ...(reference ? { reference } : {}),
    },
  };
}

/** Accepts "14.4367 121.7633" or degrees and minutes "14 26.2 121 45.8" (north and east). */
export function parsePosition(input: string): Parsed<{ lat: number; lon: number }> {
  const n = (input.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  let lat: number, lon: number;
  if (n.length === 2) [lat, lon] = n as [number, number];
  else if (n.length === 4) {
    if (n.some((x) => x < 0) || n[1]! >= 60 || n[3]! >= 60) return no('Minutes must be 0 to 59.9.');
    lat = n[0]! + n[1]! / 60;
    lon = n[2]! + n[3]! / 60;
  } else return no('Try: pos 14 26.2 121 45.8, or share your location in Telegram.');
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return no("That position isn't on Earth. Please check it.");
  return { ok: true, value: { lat, lon } };
}
