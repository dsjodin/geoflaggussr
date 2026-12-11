import test from 'node:test';
import assert from 'node:assert/strict';
import { countries, countryByIso, featureAt, judgeClick } from '../server/geo.js';

test('poolen är FN:s 193 medlemsländer med svenska namn', () => {
  assert.equal(countries.length, 193);
  assert.equal(countryByIso.has('VA'), false);
  assert.equal(countryByIso.get('SE').name, 'Sverige');
  assert.equal(countryByIso.get('SZ').name, 'Eswatini');
});

test('varje lands markeringspunkt ligger inne i landet', () => {
  for (const c of countries) {
    assert.equal(featureAt(c.lat, c.lng)?.iso, c.iso, `${c.iso} ${c.name}`);
  }
});

test('klick inne i landet är rätt, i grannlandet fel', () => {
  assert.equal(judgeClick('SE', 62.5, 15.5).correct, true);
  const oslo = judgeClick('SE', 59.91, 10.75);
  assert.equal(oslo.correct, false);
  assert.equal(oslo.clicked.iso, 'NO');
});

test('klick i havet nära landet räknas, långt bort inte', () => {
  assert.equal(judgeClick('MT', 35.7, 14.6).correct, true); // Utanför Malta
  assert.equal(judgeClick('MT', 33.0, 18.0).correct, false); // Mitt i Medelhavet
});

test('mikrostater får tolerans även på grannlandets mark', () => {
  assert.equal(judgeClick('SM', 43.93, 12.40).correct, true); // Italien precis utanför San Marino
  assert.equal(judgeClick('IT', 43.93, 12.45).correct, false); // Klick i San Marino när svaret är Italien
});

test('länder över datumgränsen', () => {
  assert.equal(judgeClick('FJ', -16.5, -179.9).correct, true);
  assert.equal(featureAt(65, -175).iso, 'RU');
});

test('Tuvalu saknas i 50m-kartan men finns som cirkel', () => {
  assert.equal(featureAt(-8.52, 179.2).iso, 'TV');
});
