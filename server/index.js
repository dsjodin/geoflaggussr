import { openDb } from './db.js';
import { createApp } from './app.js';
import { pruneGames } from './game.js';

const port = Number(process.env.PORT) || 7010;
const dbPath = process.env.DB_PATH ?? new URL('../data/scores.db', import.meta.url).pathname;

const db = openDb(dbPath);
const app = createApp(db);
setInterval(pruneGames, 5 * 60 * 1000).unref();

const server = app.listen(port, () => console.log(`Geoflaggussr lyssnar på http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
