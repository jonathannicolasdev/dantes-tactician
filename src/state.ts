import { DatabaseSync } from 'node:sqlite';
import type { Current, Wind } from './engine/sailing.ts';
import type { LatLon } from './engine/geo.ts';

type Values = { wind: Wind; current: Current; position: LatLon };
type Settings = {
  mode: 'planning' | 'racing';
  leg: 'offshore' | 'inshore';
  course: string;
  windwardRounding: 'PORT' | 'STARBOARD';
};
export type Reading<T> = { value: T; source: string; at: number };

/** After `warn` minutes a reading is flagged as old; after `reject` it is no longer used for calculations. */
export const LIMITS = {
  wind: { warn: 20, reject: 180 },
  position: { warn: 10, reject: 120 },
  current: { warn: 120, reject: 720 },
};

export class State {
  private db: DatabaseSync;
  constructor(file = ':memory:') {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;'); // the bot and the map can share the file
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS readings(id INTEGER PRIMARY KEY, kind TEXT, value TEXT, source TEXT, at INTEGER);
      CREATE INDEX IF NOT EXISTS readings_kind ON readings(kind, at);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS alerts(key TEXT PRIMARY KEY, at INTEGER);`);
  }
  record<K extends keyof Values>(kind: K, value: Values[K], source: string, at: number) {
    this.db
      .prepare('INSERT INTO readings(kind,value,source,at) VALUES(?,?,?,?)')
      .run(kind, JSON.stringify(value), source, at);
  }
  latest<K extends keyof Values>(kind: K): Reading<Values[K]> | undefined {
    const r = this.db
      .prepare('SELECT value,source,at FROM readings WHERE kind=? ORDER BY at DESC,id DESC LIMIT 1')
      .get(kind) as { value: string; source: string; at: number } | undefined;
    return r && { value: JSON.parse(r.value), source: r.source, at: r.at };
  }
  get<K extends keyof Settings>(key: K): Settings[K] | undefined {
    return (this.db.prepare('SELECT value FROM settings WHERE key=?').get(key) as { value: Settings[K] } | undefined)
      ?.value;
  }
  set<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.db
      .prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(key, value);
  }
  /** Waypoints the skipper read off a chart, kept separately for each race pack. */
  saveMark(pack: string, id: string, p: LatLon) {
    this.db
      .prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(`mark:${pack}:${id}`, JSON.stringify(p));
  }
  savedMarks(pack: string): Record<string, LatLon> {
    const prefix = `mark:${pack}:`;
    const rows = this.db
      .prepare('SELECT key,value FROM settings WHERE substr(key,1,?)=?')
      .all(prefix.length, prefix) as { key: string; value: string }[];
    return Object.fromEntries(rows.map((r) => [r.key.slice(prefix.length), JSON.parse(r.value)]));
  }
  wasSent(key: string) {
    return !!this.db.prepare('SELECT 1 FROM alerts WHERE key=?').get(key);
  }
  markSent(key: string, at: number) {
    this.db.prepare('INSERT OR IGNORE INTO alerts VALUES(?,?)').run(key, at);
  }
}
