# Geoflaggussr

Ett flaggspel på en 3D-jordglob. En flagga visas och man ska hitta landet på globen och klicka på det. Varje omgång har 10 flaggor från FN:s 193 medlemsländer, och man har 15 sekunder per flagga. Efter omgången kan man skriva in sitt namn på topplistan.

## Poäng

- Rätt svar ger 500 p plus en tidsbonus på upp till 500 p. Bonusen sjunker linjärt till 0 vid 15 s, så maxpoängen för en omgång är 10 000 p.
- Fel svar eller när tiden tar slut ger 0 p.
- Servern mäter tiden från att flaggan hämtas till att svaret kommer in. 300 ms dras av för nätverksfördröjning.

## Träffbedömning

Klicket skickas som latitud och longitud, och servern avgör om det är rätt:

1. Träffar klicket landets kontur är det rätt.
2. Hamnar klicket i havet inom 150 km från landet är det rätt. Det gör öar och små kuststater spelbara.
3. Hamnar klicket i ett annat land är det fel. Undantaget är små länder (under 2 000 km²), där ett klick inom 30 km också räknas. Annars går San Marino och Liechtenstein inte att träffa.

Inställningarna finns överst i `server/geo.js`.

## Kom igång

Kräver Node 22.13 eller senare (för den inbyggda `node:sqlite`).

```bash
npm install
```

```bash
npm run dev
```

Utvecklingsläget startar servern på port 7010 och Vite på http://localhost:5173, med `/api` vidarekopplat till servern.

```bash
npm run build && npm start
```

Produktionsläget serverar det byggda gränssnittet och API:et på http://localhost:7010.

```bash
npm test
```

## Docker

```bash
docker compose up -d --build
```

Spelet kör på port 7010. Topplistan sparas i SQLite-filen `/data/scores.db` på volymen `scores`, så den överlever omstarter och nya versioner av imagen.

| Variabel  | Standard                               | Beskrivning              |
|-----------|----------------------------------------|--------------------------|
| `PORT`    | `7010`                                 | Port för webbservern     |
| `DB_PATH` | `./data/scores.db` (`/data/scores.db` i Docker) | Sökväg till databasen |

## Struktur

```
server/
  index.js   start av servern
  app.js     Express-rutter (/api/map, /api/games, /api/leaderboard)
  game.js    spelomgångar, tidtagning och poäng
  geo.js     kartdata, svenska landsnamn och träffbedömning
  db.js      topplistan i SQLite
client/
  index.html
  public/textures/  satellitbild, höjdkarta och vattenmask
  src/globe.js      globen: texturer, gränslinjer, hovring, mjuk zoom och kameraflygningar
  src/main.js       spelflöde, resultat och topplista
test/        tester för träffbedömning, poäng och API
```

## API

| Metod | Sökväg                              | Beskrivning |
|-------|-------------------------------------|-------------|
| GET   | `/api/map`                          | Landskonturer som TopoJSON med ISO-kod och svenskt namn |
| POST  | `/api/games`                        | Ny omgång |
| GET   | `/api/games/:id/flags/:index`       | Flaggan för en fråga. Första hämtningen startar klockan |
| POST  | `/api/games/:id/answer`             | `{ lat, lng }`, eller `{}` när tiden har gått ut |
| POST  | `/api/games/:id/score`              | `{ name }` sparar resultatet när omgången är klar |
| GET   | `/api/leaderboard?limit=20`         | Topplistan |

Omgångar ligger i minnet och försvinner efter en timme eller vid omstart.

## Data och licenser

- Landskonturer: [Natural Earth](https://www.naturalearthdata.com/) 1:50m via `world-atlas` (public domain). Tuvalu saknas i den upplösningen och ritas som en liten cirkel kring Funafuti.
- Landsinformation och svenska namn: `world-countries` (ODbL).
- Flaggor: `flag-icons` (MIT).
- Satellitbild: NASA Blue Marble Next Generation med topografi och batymetri, juli 2004 (public domain), nedskalad till 8192 och 4096 px i `client/public/textures/`. Datorer får 8192 px, mobiler och svagare grafikkort 4096 px.
- Höjdkarta för terrängskuggning: NASA/GEBCO (public domain). Vattenmasken för havsglansen är framräknad ur satellitbildens färger.
- Glob: `globe.gl` (MIT).
