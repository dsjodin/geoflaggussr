import test from 'node:test';
import assert from 'node:assert/strict';
import { countryByIso } from '../server/geo.js';
import { answer, createGame, flagFor, markSubmitted, pointsFor, totalScore } from '../server/game.js';

test('poängformel', () => {
  assert.equal(pointsFor(false, 1000), 0);
  assert.equal(pointsFor(true, 0), 1000);
  assert.equal(pointsFor(true, 7500), 750);
  assert.equal(pointsFor(true, 15_000), 500);
  assert.equal(pointsFor(true, 60_000), 500);
});

test('tio unika flaggor per omgång', () => {
  const game = createGame();
  assert.equal(new Set(game.targets).size, 10);
});

test('en hel omgång med tid och poäng mätt på servern', () => {
  let now = 1_000_000;
  const game = createGame(now);
  assert.throws(() => answer(game, { lat: 0, lng: 0 }, now), /inte visats/);
  assert.throws(() => flagFor(game, 1, now), /inte tillgänglig/);

  for (let i = 0; i < 10; i++) {
    const iso = flagFor(game, i, now);
    const c = countryByIso.get(iso);
    now += 2300; // 2 s efter avdrag för fördröjning
    const r = i % 2 === 0 ? answer(game, { lat: c.lat, lng: c.lng }, now) : answer(game, null, now);
    if (i % 2 === 1) assert.equal(r.points, 0);
    assert.equal(r.finished, i === 9);
  }
  assert.ok(totalScore(game) > 0);
  assert.throws(() => answer(game, null, now), /redan slut/);
  markSubmitted(game);
  assert.throws(() => markSubmitted(game), /redan sparat/);
});

test('svar efter tidsgränsen ger 0 poäng', () => {
  let now = 0;
  const game = createGame(now);
  const c = countryByIso.get(flagFor(game, 0, now));
  const r = answer(game, { lat: c.lat, lng: c.lng }, now + 20_000);
  assert.equal(r.timedOut, true);
  assert.equal(r.points, 0);
});
