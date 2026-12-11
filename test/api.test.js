import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { cleanName, openDb } from '../server/db.js';

test('API: spela, spara och läs topplistan', async (t) => {
  const db = openDb(':memory:');
  const server = createApp(db).listen(0);
  t.after(() => { server.close(); db.close(); });
  const base = `http://localhost:${server.address().port}`;
  const post = (url, body) =>
    fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

  const map = await (await fetch(`${base}/api/map`)).json();
  assert.ok(map.topology.objects.countries.geometries.length > 200);

  const game = await (await post('/api/games')).json();
  assert.equal((await post(`/api/games/${game.id}/score`, { name: 'Tidig' })).status, 409);

  for (let i = 0; i < 10; i++) {
    const flag = await fetch(`${base}/api/games/${game.id}/flags/${i}`);
    assert.equal(flag.headers.get('content-type'), 'image/svg+xml');
    await flag.arrayBuffer();
    const r = await (await post(`/api/games/${game.id}/answer`, { lat: 10, lng: 20 })).json();
    assert.equal(r.index, i);
  }
  assert.equal((await post(`/api/games/${game.id}/answer`, { lat: 999, lng: 0 })).status, 400);

  const saved = await (await post(`/api/games/${game.id}/score`, { name: '  Anna\u0000  Svensson  ' })).json();
  assert.equal(saved.name, 'Anna Svensson');
  assert.equal(saved.rank, 1);
  assert.equal((await post(`/api/games/${game.id}/score`, { name: 'Igen' })).status, 409);

  const board = await (await fetch(`${base}/api/leaderboard`)).json();
  assert.equal(board.length, 1);
  assert.equal(board[0].name, 'Anna Svensson');
});

test('namn rensas och kortas', () => {
  assert.equal(cleanName('   '), null);
  assert.equal(cleanName(42), null);
  assert.equal([...cleanName('x'.repeat(50))].length, 20);
});
