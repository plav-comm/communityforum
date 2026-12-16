/**
 * U.S. House districts for the towns and counties on the site.
 *
 * District lines are the maps used for the November 2026 election (in force
 * for the Congress that starts January 3, 2027). A place that spans several
 * districts lists each one. Only places checked against a source are listed;
 * anything missing simply shows no district.
 *
 * Not yet mapped: California, Florida and Texas, which all redrew their maps
 * for 2026. Add them here once the new place-by-district lists are checked.
 *
 * To add or fix a town: find its state below and edit the list, e.g.
 *   'High Point': ['NC-6'],
 * The name must match the town name on the site exactly.
 */

/** Seats that will be held by a different party from January 3, 2027 (both directions). */
const CHANGED_2026 = [
  'AZ-1', 'AZ-6',
  'MI-4', 'MI-7', 'MI-10',
  'NC-3', 'NC-5', 'NC-6', 'NC-9', 'NC-11', 'NC-13', 'NC-14',
  'NV-2',
  'OH-7', 'OH-10', 'OH-15',
  'PA-1', 'PA-7', 'PA-8', 'PA-10',
  'WI-1', 'WI-3'
];

/** Which states are mapped, so pages can say so honestly. */
const MAPPED_STATES = ['AZ', 'GA', 'MI', 'NC', 'NV', 'OH', 'PA', 'WI'];

const TOWNS = {
  AZ: {
    Tucson: ['AZ-6', 'AZ-7'],
    Mesa: ['AZ-4', 'AZ-5'],
    Chandler: ['AZ-4', 'AZ-5'],
    Gilbert: ['AZ-5'],
    Scottsdale: ['AZ-1'],
    Tempe: ['AZ-4'],
    Flagstaff: ['AZ-2'],
    'Pima County': ['AZ-6', 'AZ-7']
  },
  GA: {
    Atlanta: ['GA-5'],
    Columbus: ['GA-2', 'GA-3'],
    Augusta: ['GA-12'],
    Savannah: ['GA-1'],
    Athens: ['GA-10'],
    Macon: ['GA-2', 'GA-8'],
    Milledgeville: ['GA-10'],
    'Chatham County': ['GA-1']
  },
  MI: {
    Detroit: ['MI-12', 'MI-13'],
    'Grand Rapids': ['MI-3'],
    'Sterling Heights': ['MI-10'],
    'Ann Arbor': ['MI-6'],
    Lansing: ['MI-7'],
    Dearborn: ['MI-12'],
    Kalamazoo: ['MI-4'],
    'Traverse City': ['MI-1'],
    Flint: ['MI-8'],
    'Wayne County': ['MI-6', 'MI-12', 'MI-13'],
    'Oakland County': ['MI-7', 'MI-9', 'MI-10', 'MI-11', 'MI-12'],
    'Macomb County': ['MI-9', 'MI-10'],
    'Kent County': ['MI-2', 'MI-3'],
    Warren: ['MI-10'],
    'Rochester Hills': ['MI-10'],
    Troy: ['MI-11'],
    'East Lansing': ['MI-7'],
    'Livingston County': ['MI-7'],
    Holland: ['MI-4']
  },
  NC: {
    Charlotte: ['NC-12', 'NC-14'],
    Raleigh: ['NC-2'],
    Greensboro: ['NC-5', 'NC-9'],
    Durham: ['NC-4'],
    'Winston-Salem': ['NC-6', 'NC-10'],
    Fayetteville: ['NC-7', 'NC-9'],
    Wilmington: ['NC-7'],
    Asheville: ['NC-11'],
    'Chapel Hill': ['NC-4'],
    'Mecklenburg County': ['NC-8', 'NC-12', 'NC-14'],
    'Wake County': ['NC-2', 'NC-4', 'NC-13'],
    'Durham County': ['NC-4'],
    'High Point': ['NC-6'],
    'Guilford County': ['NC-5', 'NC-6', 'NC-9']
  },
  NV: {
    'Las Vegas': ['NV-1', 'NV-3', 'NV-4'],
    Henderson: ['NV-1', 'NV-3'],
    Reno: ['NV-2'],
    'North Las Vegas': ['NV-4'],
    'Boulder City': ['NV-1'],
    'Clark County': ['NV-1', 'NV-3', 'NV-4'],
    'Washoe County': ['NV-2']
  },
  OH: {
    Columbus: ['OH-3', 'OH-15'],
    Cleveland: ['OH-11'],
    Cincinnati: ['OH-1'],
    Toledo: ['OH-9'],
    Akron: ['OH-13'],
    Dayton: ['OH-10'],
    Athens: ['OH-2'],
    'Franklin County': ['OH-3', 'OH-15'],
    Hilliard: ['OH-15']
  },
  PA: {
    Philadelphia: ['PA-2', 'PA-3', 'PA-5'],
    Pittsburgh: ['PA-12'],
    Reading: ['PA-6'],
    Erie: ['PA-16'],
    Scranton: ['PA-8'],
    Bethlehem: ['PA-7'],
    Harrisburg: ['PA-10'],
    'Wilkes-Barre': ['PA-8'],
    Doylestown: ['PA-1'],
    Gettysburg: ['PA-13'],
    'Allegheny County': ['PA-12', 'PA-17'],
    'Montgomery County': ['PA-1', 'PA-4', 'PA-5'],
    'Bucks County': ['PA-1'],
    'Chester County': ['PA-6'],
    'York County': ['PA-10', 'PA-11'],
    'Luzerne County': ['PA-8', 'PA-9'],
    'Northampton County': ['PA-7'],
    'Dauphin County': ['PA-10'],
    Easton: ['PA-7'],
    York: ['PA-10'],
    'Cumberland County': ['PA-10', 'PA-13'],
    'Lackawanna County': ['PA-8']
  },
  WI: {
    Milwaukee: ['WI-4'],
    Kenosha: ['WI-1'],
    Janesville: ['WI-1'],
    Madison: ['WI-2'],
    'Green Bay': ['WI-8'],
    Racine: ['WI-1'],
    'Eau Claire': ['WI-3'],
    'Stevens Point': ['WI-3'],
    'Milwaukee County': ['WI-1', 'WI-4'],
    'Dane County': ['WI-2'],
    'Racine County': ['WI-1'],
    'Kenosha County': ['WI-1'],
    Waukesha: ['WI-5']
  }
};

const changed = new Set(CHANGED_2026);

/** Districts for one place, e.g. ('NC', 'High Point') -> ['NC-6']. Empty when not mapped. */
function districtsFor(stateCode, municipality) {
  const s = TOWNS[String(stateCode || '').toUpperCase()];
  return (s && s[municipality]) || [];
}

/** Sort key so NC-2 comes before NC-10. */
function districtOrder(a, b) {
  const [sa, na] = a.split('-');
  const [sb, nb] = b.split('-');
  return sa === sb ? Number(na) - Number(nb) : sa.localeCompare(sb);
}

/** "NC-6" -> "North Carolina's 6th district" style ordinal. */
function ordinal(n) {
  const v = Number(n) % 100;
  const suf = (v >= 11 && v <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[v % 10] || 'th');
  return n + suf;
}

module.exports = {
  CHANGED_2026, MAPPED_STATES, TOWNS,
  districtsFor, districtOrder, ordinal,
  changedIn2026: (d) => changed.has(d)
};
