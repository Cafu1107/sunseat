import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversine, bearing, atDistance, sampleRoute } from '../assets/js/route.js';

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
