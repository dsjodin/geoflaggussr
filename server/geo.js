// Kartdata, landsinformation och träffbedömning för klick på globen.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';
import { geoArea, geoBounds, geoCentroid, geoCircle, geoContains, geoDistance } from 'd3-geo';

const require = createRequire(import.meta.url);
const readJson = (pkgPath) => JSON.parse(readFileSync(require.resolve(pkgPath), 'utf8'));

const EARTH_RADIUS_KM = 6371;

// Klick i havet inom så här många km från rätt land räknas som rätt.
export const SEA_TOLERANCE_KM = 150;
// Små länder (under SMALL_AREA_KM2) får även godkänt klick på ett grannland
// inom LAND_TOLERANCE_KM, annars går t.ex. San Marino inte att träffa.
export const SMALL_AREA_KM2 = 2000;
export const LAND_TOLERANCE_KM = 30;

// Svenska namn där world-countries har en äldre eller sämre form.
const NAME_OVERRIDES = { SZ: 'Eswatini', XK: 'Kosovo' };
// Fasta markeringspunkter där den beräknade hamnar fel: Tuvalu saknar kontur,
// Israels tyngdpunkt hamnar på Västbanken och Marshallöarnas i en lagun.
const LATLNG_OVERRIDES = { TV: [-8.52, 179.2], IL: [31.0, 34.85], MH: [7.1, 171.37] };

// Kartobjekt i Natural Earth som saknar numerisk ISO-kod.
const UNNAMED_FEATURES = {
  Somaliland: 'SO',
  'N. Cyprus': 'CY',
  'Indian Ocean Ter.': 'AU',
  Kosovo: 'XK',
  'Siachen Glacier': null,
};

const allCountries = readJson('world-countries/countries.json');
const byNumeric = new Map(allCountries.filter((c) => c.ccn3).map((c) => [c.ccn3, c]));
const byIso = new Map(allCountries.map((c) => [c.cca2, c]));

function swedishName(iso, fallback) {
  if (NAME_OVERRIDES[iso]) return NAME_OVERRIDES[iso];
  return byIso.get(iso)?.translations?.swe?.common ?? fallback;
}

// De 193 FN-medlemsländerna (Vatikanstaten är observatör, inte medlem).
export const countries = allCountries
  .filter((c) => c.unMember && c.cca2 !== 'VA')
  .map((c) => ({
    iso: c.cca2,
    name: swedishName(c.cca2, c.name.common),
    lat: (LATLNG_OVERRIDES[c.cca2] ?? c.latlng)[0],
    lng: (LATLNG_OVERRIDES[c.cca2] ?? c.latlng)[1],
    area: c.area,
  }))
  .sort((a, b) => a.name.localeCompare(b.name, 'sv'));

export const countryByIso = new Map(countries.map((c) => [c.iso, c]));

// --- Kartdata ---------------------------------------------------------------

const topology = readJson('world-atlas/countries-50m.json');

for (const geom of topology.objects.countries.geometries) {
  const englishName = geom.properties?.name;
  const iso = geom.id != null ? byNumeric.get(geom.id)?.cca2 ?? null : UNNAMED_FEATURES[englishName] ?? null;
  geom.properties = { iso, name: iso ? swedishName(iso, englishName) : englishName };
}

// Länder som saknar kontur i 50m-datan ritas som en liten cirkel kring huvudön.
const extraFeatures = countries
  .filter((c) => !topology.objects.countries.geometries.some((g) => g.properties.iso === c.iso))
  .map((c) => ({
    type: 'Feature',
    properties: { iso: c.iso, name: c.name },
    geometry: geoCircle().center([c.lng, c.lat]).radius(0.15)(),
  }));

/** Det som skickas till klienten: TopoJSON plus eventuella extra GeoJSON-objekt. */
export const mapPayload = JSON.stringify({ topology, extra: extraFeatures });

const features = [...feature(topology, topology.objects.countries).features, ...extraFeatures].map((f) => {
  const [[x0, y0], [x1, y1]] = geoBounds(f);
  return { iso: f.properties.iso, name: f.properties.name, feature: f, bounds: { x0, y0, x1, y1 } };
});

function inBounds({ x0, y0, x1, y1 }, lng, lat) {
  if (lat < y0 || lat > y1) return false;
  // x0 > x1 betyder att objektet korsar datumgränsen.
  return x0 <= x1 ? lng >= x0 && lng <= x1 : lng >= x0 || lng <= x1;
}

/** Vilket kartobjekt ligger under en punkt, eller null om det är hav. */
export function featureAt(lat, lng) {
  for (const f of features) {
    if (inBounds(f.bounds, lng, lat) && geoContains(f.feature, [lng, lat])) return f;
  }
  return null;
}

// Markeringspunkt per land: tyngdpunkten i landets största polygon, så att
// pinnen hamnar på fastlandet eller huvudön. Faller tyngdpunkten utanför
// polygonen (konkava former) behålls world-countries mittpunkt.
{
  const largest = new Map();
  for (const f of features) {
    if (!countryByIso.has(f.iso) || LATLNG_OVERRIDES[f.iso]) continue;
    const g = f.feature.geometry;
    const polygons = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
    for (const coordinates of polygons) {
      const poly = { type: 'Polygon', coordinates };
      const area = geoArea(poly);
      if (area > (largest.get(f.iso)?.area ?? -1)) largest.set(f.iso, { area, poly });
    }
  }
  for (const [iso, { poly }] of largest) {
    const [lng, lat] = geoCentroid(poly);
    if (geoContains(poly, [lng, lat])) Object.assign(countryByIso.get(iso), { lat, lng });
  }
}

// Alla hörnpunkter per land, för avståndsberäkning till närmaste kust eller gräns.
const verticesByIso = new Map();
function collect(coords, out) {
  if (typeof coords[0] === 'number') out.push(coords);
  else for (const c of coords) collect(c, out);
}
for (const f of features) {
  if (!f.iso) continue;
  if (!verticesByIso.has(f.iso)) verticesByIso.set(f.iso, []);
  collect(f.feature.geometry.coordinates, verticesByIso.get(f.iso));
}

/** Kortaste avståndet i km från en punkt till landets kontur. */
export function distanceToCountryKm(iso, lat, lng) {
  const vertices = verticesByIso.get(iso);
  const point = [lng, lat];
  let min = Infinity;
  if (vertices) {
    for (const v of vertices) {
      const d = geoDistance(point, v);
      if (d < min) min = d;
    }
  } else {
    const c = countryByIso.get(iso);
    if (c) min = geoDistance(point, [c.lng, c.lat]);
  }
  return min * EARTH_RADIUS_KM;
}

/**
 * Bedömer ett klick. Rätt om klicket träffar landet, om det hamnar i havet
 * nära landet, eller om ett litet land ligger nära ett grannlands gräns.
 */
export function judgeClick(targetIso, lat, lng) {
  const target = countryByIso.get(targetIso);
  const hit = featureAt(lat, lng);
  const clicked = hit ? { iso: hit.iso, name: hit.name } : null;

  if (hit?.iso === targetIso) return { correct: true, clicked, distanceKm: 0 };

  const distanceKm = distanceToCountryKm(targetIso, lat, lng);
  const correct = hit
    ? target.area < SMALL_AREA_KM2 && distanceKm <= LAND_TOLERANCE_KM
    : distanceKm <= SEA_TOLERANCE_KM;
  return { correct, clicked, distanceKm: Math.round(distanceKm) };
}

export function flagPath(iso) {
  return require.resolve(`flag-icons/flags/4x3/${iso.toLowerCase()}.svg`);
}
