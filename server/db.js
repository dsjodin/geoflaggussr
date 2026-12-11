// Topplistan i SQLite (Nodes inbyggda node:sqlite).
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS scores (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT    NOT NULL,
      score      INTEGER NOT NULL,
      correct    INTEGER NOT NULL,
      created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS scores_rank ON scores (score DESC, created_at ASC);
  `);

  const insert = db.prepare('INSERT INTO scores (name, score, correct) VALUES (?, ?, ?)');
  const top = db.prepare(
    'SELECT id, name, score, correct, created_at AS createdAt FROM scores ORDER BY score DESC, created_at ASC, id ASC LIMIT ?'
  );
  const better = db.prepare('SELECT COUNT(*) AS n FROM scores WHERE score > ?');

  return {
    addScore(name, score, correct) {
      const { lastInsertRowid } = insert.run(name, score, correct);
      return { id: Number(lastInsertRowid), rank: better.get(score).n + 1 };
    },
    topScores(limit = 20) {
      return top.all(limit).map((r) => ({ ...r }));
    },
    close: () => db.close(),
  };
}

/** Tar bort styrtecken, slår ihop blanksteg och kortar till 20 tecken. */
export function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim();
  const chars = [...name];
  if (chars.length === 0) return null;
  return chars.slice(0, 20).join('');
}
