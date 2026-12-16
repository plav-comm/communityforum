/**
 * Map coordinates for a town or county on the site, from the bundled table in
 * server/data/places.json (every U.S. city and county). Nothing to maintain:
 * a newly added town gets a map dot as long as its name matches.
 *
 *   coordsFor('NC', 'High Point')       -> [35.958, -79.996]
 *   coordsFor('PA', 'Bucks County')     -> centre of the county
 *   coordsFor('XX', 'Nowhere')          -> null
 */
const path = require('path');

/** Places the city table lacks (hyphenated names, townships). Add more here if a town has no dot. */
const EXTRA = {
  'NC|winston-salem': [36.100, -80.244],
  'PA|wilkes-barre': [41.246, -75.881],
  'PA|lower merion': [40.020, -75.280],
  'MI|rochester hills': [42.658, -83.150]
};

let table = null;
function load() {
  if (!table) table = require(path.join(__dirname, '..', 'data', 'places.json'));
  return table;
}

function coordsFor(stateCode, municipality) {
  const t = load();
  const st = String(stateCode || '').toUpperCase();
  const name = String(municipality || '').trim().toLowerCase();
  if (!st || !name) return null;
  const county = name.match(/^(.*?)\s+(county|parish|borough)$/);
  if (county) return t.counties[st + '|' + county[1]] || null;
  return EXTRA[st + '|' + name] || t.cities[st + '|' + name]
    || t.cities[st + '|' + name.replace(/^(city|town|village) of\s+/, '')]
    || t.cities[st + '|' + name.replace(/\s+(township|charter township|twp\.?)$/, '')]
    || t.cities[st + '|' + name.replace(/^saint\s/, 'st. ')]
    || null;
}

module.exports = { coordsFor };
