// Spelomgångar: slumpar flaggor, mäter tid och räknar poäng på servern.
import { randomUUID, randomInt } from 'node:crypto';
import { countries, countryByIso, judgeClick } from './geo.js';

export const QUESTIONS_PER_GAME = 10;
export const TIME_LIMIT_MS = 15_000;
export const BASE_POINTS = 500;
export const MAX_SPEED_BONUS = 500;
// Avdrag för nätverksfördröjning innan tiden börjar räknas mot spelaren.
const LATENCY_ALLOWANCE_MS = 300;
// Svar som kommer lite efter tidsgränsen godtas (som 0 poäng) i stället för att ge fel.
const TIMEOUT_GRACE_MS = 2_000;
const GAME_TTL_MS = 60 * 60 * 1000;

const games = new Map();

export class GameError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** 500p för rätt svar plus upp till 500p som sjunker linjärt till 0 vid tidsgränsen. */
export function pointsFor(correct, elapsedMs) {
  if (!correct) return 0;
  const t = Math.min(Math.max(elapsedMs, 0), TIME_LIMIT_MS);
  return BASE_POINTS + Math.round(MAX_SPEED_BONUS * (1 - t / TIME_LIMIT_MS));
}

function pickCountries(n) {
  const pool = countries.map((c) => c.iso);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

export function createGame(now = Date.now()) {
  const game = {
    id: randomUUID(),
    targets: pickCountries(QUESTIONS_PER_GAME),
    index: 0,
    startedAt: null,
    answers: [],
    createdAt: now,
    submitted: false,
  };
  games.set(game.id, game);
  return game;
}

export function getGame(id) {
  const game = games.get(id);
  if (!game) throw new GameError(404, 'Spelomgången finns inte eller har gått ut.');
  return game;
}

export const isFinished = (game) => game.index >= QUESTIONS_PER_GAME;
export const totalScore = (game) => game.answers.reduce((sum, a) => sum + a.points, 0);

/**
 * Flaggan för fråga `index`. Första hämtningen av den aktuella frågans flagga
 * startar klockan. Gamla flaggor får hämtas, framtida inte.
 */
export function flagFor(game, index, now = Date.now()) {
  if (!Number.isInteger(index) || index < 0 || index > game.index || index >= QUESTIONS_PER_GAME) {
    throw new GameError(403, 'Den flaggan är inte tillgänglig än.');
  }
  if (index === game.index && game.startedAt === null) game.startedAt = now;
  return game.targets[index];
}

/** Tar emot ett svar. `click` är {lat, lng}, eller null om tiden tog slut. */
export function answer(game, click, now = Date.now()) {
  if (isFinished(game)) throw new GameError(409, 'Omgången är redan slut.');
  if (game.startedAt === null) throw new GameError(409, 'Flaggan har inte visats än.');

  const iso = game.targets[game.index];
  const target = countryByIso.get(iso);
  const elapsedMs = Math.max(0, now - game.startedAt - LATENCY_ALLOWANCE_MS);
  const timedOut = click === null || elapsedMs > TIME_LIMIT_MS + TIMEOUT_GRACE_MS;

  let result = { correct: false, clicked: null, distanceKm: null };
  if (click !== null) result = judgeClick(iso, click.lat, click.lng);
  const correct = !timedOut && result.correct;
  const points = pointsFor(correct, elapsedMs);

  const entry = {
    index: game.index,
    iso,
    name: target.name,
    correct,
    timedOut,
    points,
    elapsedMs: Math.min(elapsedMs, TIME_LIMIT_MS),
    clicked: result.clicked,
    distanceKm: result.distanceKm,
    target: { lat: target.lat, lng: target.lng, area: target.area },
  };
  game.answers.push(entry);
  game.index += 1;
  game.startedAt = null;

  return { ...entry, totalScore: totalScore(game), finished: isFinished(game) };
}

export function markSubmitted(game) {
  if (!isFinished(game)) throw new GameError(409, 'Omgången är inte klar än.');
  if (game.submitted) throw new GameError(409, 'Resultatet är redan sparat.');
  game.submitted = true;
}

export function pruneGames(now = Date.now()) {
  for (const [id, game] of games) {
    if (now - game.createdAt > GAME_TTL_MS) games.delete(id);
  }
}
