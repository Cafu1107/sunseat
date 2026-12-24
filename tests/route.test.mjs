import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversine, bearing, atDistance, sampleRoute, decodePolyline, valhallaRoute, fetchRoutes, addBreak } from '../assets/js/route.js';

const ISTANBUL = [41.0082, 28.9784];
const ANKARA = [39.9334, 32.8597];

test('haversine: Istanbul to Ankara is about 350 km as the crow flies', () => {
  const km = haversine(ISTANBUL, ANKARA) / 1000;
  assert.ok(km > 345 && km < 355, `${km} km`);
  assert.equal(haversine(ISTANBUL, ISTANBUL), 0);
});

test('bearing: the four compass directions', () => {
  const near = (a, b) => Math.abs(((a - b + 540) % 360) - 180) < 0.5;
  assert.ok(near(bearing([40, 30], [41, 30]), 0));
  assert.ok(near(bearing([40, 30], [40, 30.01]), 90));
  assert.ok(near(bearing([40, 30], [39, 30]), 180));
  assert.ok(near(bearing([40, 30], [40, 29.99]), 270));
});

// A straight road heading east: 0.1 degree of longitude every minute.
function straightRoute(points = 31) {
  const coords = [], cumT = new Float64Array(points), cumD = new Float64Array(points);
  for (let i = 0; i < points; i++) {
    coords.push([40, 30 + i * 0.1]);
    if (i) {
      cumT[i] = cumT[i - 1] + 60;
      cumD[i] = cumD[i - 1] + haversine(coords[i - 1], coords[i]);
    }
  }
  return { coords, cumT, cumD, duration: cumT[points - 1], distance: cumD[points - 1] };
}

test('atDistance interpolates along the route', () => {
  const r = straightRoute();
  const mid = atDistance(r, r.distance / 2);
  assert.ok(Math.abs(mid[1] - 31.5) < 0.01, `${mid}`);
  assert.deepEqual(atDistance(r, -5), r.coords[0]);
  assert.deepEqual(atDistance(r, r.distance + 5), r.coords[r.coords.length - 1]);
});

test('sampleRoute: evenly timed samples with the right heading', () => {
  const r = straightRoute();
  const s = sampleRoute(r);
  assert.equal(s[0].t, 0);
  assert.equal(s[s.length - 1].t, r.duration);
  for (let i = 1; i < s.length; i++) {
    assert.ok(s[i].t > s[i - 1].t, 'time must increase');
    assert.ok(s[i].dist >= s[i - 1].dist, 'distance must not go back');
  }
  for (const p of s) assert.ok(Math.abs(p.heading - 90) < 1, `heading ${p.heading}`);
  assert.ok(s.length <= 400);
});

test('decodePolyline: the example from the polyline format documentation', () => {
  const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
  assert.deepEqual(pts, [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
});

// Encode with the same algorithm so a Valhalla-like trip can be built in the test.
function encode(points, precision = 6) {
  const f = 10 ** precision;
  let out = '', pLat = 0, pLng = 0;
  const put = (v) => {
    v = v < 0 ? ~(v << 1) : v << 1;
    while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
    out += String.fromCharCode(v + 63);
  };
  for (const [lat, lng] of points) {
    const a = Math.round(lat * f), b = Math.round(lng * f);
    put(a - pLat); put(b - pLng);
    pLat = a; pLng = b;
  }
  return out;
}

const SHAPE = [[40, 30], [40, 30.01], [40, 30.02], [40, 30.04]];
const TRIP = {
  summary: { time: 300 },
  legs: [{
    shape: encode(SHAPE),
    maneuvers: [
      { time: 60, begin_shape_index: 0, end_shape_index: 2 },
      { time: 240, begin_shape_index: 2, end_shape_index: 3 },
      { time: 0, begin_shape_index: 3, end_shape_index: 3 },
    ],
  }],
};

test('valhallaRoute spreads each manoeuvre time over its stretch', () => {
  const r = valhallaRoute(TRIP);
  assert.equal(r.coords.length, 4);
  assert.ok(Math.abs(r.cumT[1] - 30) < 0.5, `${r.cumT[1]}`);
  assert.ok(Math.abs(r.cumT[2] - 60) < 1e-9);
  assert.equal(r.duration, 300);
  assert.ok(Math.abs(r.distance - haversine(SHAPE[0], SHAPE[3])) < 1);
});

function mockFetch(handler) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts) => handler(String(url), opts);
  return () => { globalThis.fetch = real; };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const FROM = { lat: 40, lng: 30 }, TO = { lat: 40, lng: 30.04 };

test('fetchRoutes falls back to Valhalla when OSRM fails', async () => {
  const asked = [];
  const restore = mockFetch((url) => {
    asked.push(new URL(url).hostname);
    return url.includes('project-osrm') ? new Response('', { status: 502 }) : json({ trip: TRIP });
  });
  try {
    const routes = await fetchRoutes(FROM, TO);
    assert.equal(routes.length, 1);
    assert.equal(routes[0].duration, 300);
    assert.deepEqual(asked, ['router.project-osrm.org', 'valhalla1.openstreetmap.de']);
  } finally { restore(); }
});

test('fetchRoutes keeps OSRM when it answers, and trusts its "no route"', async () => {
  const osrm = { code: 'Ok', routes: [{ duration: 120, geometry: { coordinates: [[30, 40], [30.04, 40]] }, legs: [{}] }] };
  let restore = mockFetch((url) => (url.includes('project-osrm') ? json(osrm) : assert.fail('Valhalla must not be asked')));
  try {
    const routes = await fetchRoutes(FROM, TO);
    assert.equal(routes[0].duration, 120);
  } finally { restore(); }

  restore = mockFetch((url) => (url.includes('project-osrm') ? json({ code: 'NoRoute', routes: [] }) : assert.fail('no fallback')));
  try {
    await assert.rejects(fetchRoutes(FROM, TO), { code: 'noroute' });
  } finally { restore(); }
});

test('fetchRoutes reports the first error when both services fail', async () => {
  const restore = mockFetch((url) => new Response('', { status: url.includes('project-osrm') ? 429 : 503 }));
  try {
    await assert.rejects(fetchRoutes(FROM, TO), { code: 'busy' });
  } finally { restore(); }
});

// Two legs through a stop at 30.02: OSRM lists the stop once in the geometry and gives annotations per leg.
const VIA = { lat: 40, lng: 30.02 };
const OSRM_VIA = {
  code: 'Ok',
  routes: [{
    duration: 300,
    geometry: { coordinates: [[30, 40], [30.01, 40], [30.02, 40], [30.04, 40]] },
    legs: [
      { annotation: { duration: [50, 50], distance: [850, 850] } },
      { annotation: { duration: [200], distance: [1700] } },
    ],
  }],
};

test('fetchRoutes: a stop goes between the two ends and is found on the route', async () => {
  let asked;
  const restore = mockFetch((url) => { asked = url; return json(OSRM_VIA); });
  try {
    const [r] = await fetchRoutes(FROM, TO, { via: VIA });
    assert.ok(asked.includes('/30,40;30.02,40;30.04,40?'), asked);
    assert.ok(!asked.includes('alternatives'), asked);
    assert.equal(r.stopIdx, 2);
    assert.equal(r.cumT[2], 100);
    assert.equal(r.duration, 300);
    assert.equal(r.distance, 3400);
  } finally { restore(); }
});

test('fetchRoutes: the stop is still found when OSRM sends no annotations', async () => {
  const bare = { ...OSRM_VIA, routes: [{ ...OSRM_VIA.routes[0], legs: [{}, {}] }] };
  const restore = mockFetch(() => json(bare));
  try {
    const [r] = await fetchRoutes(FROM, TO, { via: VIA });
    assert.equal(r.stopIdx, 2);
  } finally { restore(); }
});

test('valhallaRoute: the first leg ends at the stop', () => {
  const leg = (from, to, time) => ({ shape: encode(SHAPE.slice(from, to + 1)), maneuvers: [{ time, begin_shape_index: 0, end_shape_index: to - from }] });
  const r = valhallaRoute({ summary: { time: 300 }, legs: [leg(0, 2, 100), leg(2, 3, 200)] });
  assert.equal(r.coords.length, 4);
  assert.equal(r.stopIdx, 2);
  assert.ok(Math.abs(r.cumT[2] - 100) < 1e-9);
});

test('addBreak: everything after the stop shifts, the road stays the same', () => {
  const r = straightRoute();
  assert.equal(addBreak(r, 30), r, 'no stop, no break');
  const b = addBreak({ ...r, drive: r.duration, stopIdx: 10 }, 30);
  assert.equal(b.duration, r.duration + 1800);
  assert.equal(b.drive, r.duration);
  assert.equal(b.distance, r.distance);
  assert.deepEqual([b.stop.start, b.stop.end], [600, 2400]);
  assert.equal(b.cumT[10], 600);
  assert.equal(b.cumT[11], 2400);
  assert.equal(b.cumT[b.cumT.length - 1], b.duration);

  const s = sampleRoute(b);
  const parked = s.filter((p) => p.parked);
  assert.equal(parked[0].t, 600);
  assert.ok(parked.every((p) => p.t >= 600 && p.t < 2400 && p.lng === 31));
  assert.ok(s.some((p) => p.t === 2400 && !p.parked), 'the drive goes on exactly when the break ends');
  for (let i = 1; i < s.length; i++) assert.ok(s[i].t > s[i - 1].t, 'time must increase');
});
