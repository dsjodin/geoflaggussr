import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express from 'express';
import { cleanName } from './db.js';
import { flagPath, mapPayload } from './geo.js';
import {
  GameError,
  QUESTIONS_PER_GAME,
  TIME_LIMIT_MS,
  answer,
  createGame,
  flagFor,
  getGame,
  markSubmitted,
  totalScore,
} from './game.js';

const distDir = fileURLToPath(new URL('../dist', import.meta.url));

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(compression());
  app.use(express.json({ limit: '2kb' }));

  app.get('/api/map', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=86400').type('json').send(mapPayload);
  });

  app.get('/api/leaderboard', (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    res.json(db.topScores(limit));
  });

  app.post('/api/games', (_req, res) => {
    const game = createGame();
    res.status(201).json({ id: game.id, questions: QUESTIONS_PER_GAME, timeLimitMs: TIME_LIMIT_MS });
  });

  app.get('/api/games/:id/flags/:index', (req, res) => {
    const iso = flagFor(getGame(req.params.id), Number(req.params.index));
    res.set('Cache-Control', 'no-store').type('image/svg+xml').sendFile(flagPath(iso));
  });

  app.post('/api/games/:id/answer', (req, res) => {
    const game = getGame(req.params.id);
    const { lat, lng } = req.body ?? {};
    let click = null;
    if (lat != null || lng != null) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new GameError(400, 'Ogiltig position.');
      }
      click = { lat, lng };
    }
    res.json(answer(game, click));
  });

  app.post('/api/games/:id/score', (req, res) => {
    const game = getGame(req.params.id);
    const name = cleanName(req.body?.name);
    if (!name) throw new GameError(400, 'Skriv in ett namn.');
    markSubmitted(game);
    const score = totalScore(game);
    const correct = game.answers.filter((a) => a.correct).length;
    const { id, rank } = db.addScore(name, score, correct);
    res.status(201).json({ id, rank, name, score, correct });
  });

  app.use('/api', (_req, _res, next) => next(new GameError(404, 'Hittades inte.')));

  if (existsSync(distDir)) {
    app.use(express.static(distDir, { maxAge: '1h', index: 'index.html' }));
  }

  app.use((err, _req, res, _next) => {
    const status = err instanceof GameError ? err.status : err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Något gick fel på servern.' : err.message });
  });

  return app;
}
