import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, sunSide, findGlare, findTwilight, seatFamily, armIndex, compareTrips } from '../assets/js/sim.js';
import { CARS, drivesOnLeft } from '../assets/js/cars.js';
import { tripCabin } from '../assets/js/cabin.js';

test('sunSide', () => {
  assert.equal(sunSide(0, -5), 'none');
  assert.equal(sunSide(0, 70), 'top');
  assert.equal(sunSide(10, 20), 'front');
  assert.equal(sunSide(170, 20), 'back');
  assert.equal(sunSide(90, 20), 'right');
  assert.equal(sunSide(-90, 20), 'left');
});

test('findTwilight spots sunrise and sunset', () => {
  const pts = [-3, -1, 2, 5, 3, -2].map((sunAlt, i) => ({ sunAlt, ms: i * 6e4 }));
  assert.deepEqual(findTwilight(pts), [{ kind: 'rise', ms: 2 * 6e4 }, { kind: 'set', ms: 5 * 6e4 }]);
});

test('findGlare: low sun straight ahead for a few minutes', () => {
  const pts = Array.from({ length: 10 }, (_, i) => ({
    ms: i * 6e4, dtMin: 1, dist: i * 1000, sunAlt: 8, rel: 5, cloud: 0.1,
  }));
  const glare = findGlare(pts);
  assert.equal(glare.length, 1);
  assert.equal(glare[0].kind, 'front');
  assert.ok(glare[0].minutes >= 9);
  // Thick cloud: no glare.
  assert.deepEqual(findGlare(pts.map((p) => ({ ...p, cloud: 0.95 }))), []);
});

// Driving due north for an hour in Istanbul on a June evening: the sun is in the west, on the left.
function northbound(depart, opts = {}) {
  const samples = Array.from({ length: 61 }, (_, i) => ({ t: i * 60, lat: 41 + i * 0.01, lng: 29, dist: i * 1100, heading: 0 }));
  return simulate({ samples, depart, car: CARS[0], opts, weather: null });
}

test('right-hand drive: driver and passenger swap, the back row stays', () => {
  const at = Date.parse('2026-06-21T15:00:00Z');
  const l = northbound(at), r = northbound(at, { rhd: true });
  assert.deepEqual(r.seatKeys, l.seatKeys);
  assert.equal(r.dose[0], l.dose[1]);
  assert.equal(r.dose[1], l.dose[0]);
  assert.deepEqual(r.dose.slice(2), l.dose.slice(2));
  // The sun is on the left: only the left-hand driver's window arm gets it.
  assert.ok(armIndex(l.points, CARS[0], {}) > armIndex(r.points, CARS[0], { rhd: true }));
});

test('rear sunshades cool the back row, not the front side windows', () => {
  const at = Date.parse('2026-06-21T15:00:00Z');
  const bare = northbound(at), shaded = northbound(at, { shades: true });
  assert.ok(shaded.dose[2] < bare.dose[2] * 0.7, `${shaded.dose[2]} vs ${bare.dose[2]}`);
  assert.equal(shaded.points[0].win.fl, bare.points[0].win.fl);
});

test('seatFamily: a baby gets the coolest rear seat, never the front', () => {
  const people = [{ name: 'A', pref: 'any' }, { name: 'B', pref: 'shade' }, { name: 'C', pref: 'baby' }];
  const seated = seatFamily(people, [50, 1, 30, 20, 10]);
  assert.equal(seated[4].name, 'C');
  assert.equal(seated[1].name, 'B');
  // Two seats: no place for a baby.
  assert.equal(seatFamily([{ name: 'A', pref: 'any' }, { name: 'C', pref: 'baby' }], [5, 1])[1], null);
});

test('compareTrips: swap seats when the sun changes sides, never suggest the driver seat', () => {
  const c = compareTrips([0, 30, 40, 20, 5], [0, 35, 6, 20, 45]);
  assert.deepEqual([c.out, c.back, c.stay], [4, 2, 3]);
  assert.deepEqual(c.sum, [0, 65, 46, 40, 50]);
  assert.equal(c.saved, 40 - (5 + 6));
  // One seat wins both ways: nothing to gain.
  assert.equal(compareTrips([9, 1, 5], [9, 2, 7]).saved, 0);
  // Two-seater: the only passenger seat.
  assert.equal(compareTrips([1, 9], [1, 9]).stay, 1);
});

test('drivesOnLeft knows the country codes', () => {
  for (const cc of ['GB', 'cy', 'JP', 'AU', 'ZA']) assert.ok(drivesOnLeft(cc), cc);
  for (const cc of ['TR', 'de', 'US', '', undefined]) assert.ok(!drivesOnLeft(cc), String(cc));
});

test('evening drive north: the left side gets the sun', () => {
  const r = northbound(Date.parse('2026-06-21T15:00:00Z'));
  const dose = Object.fromEntries(r.seatKeys.map((k, i) => [k, r.dose[i]]));
  assert.ok(dose.driver > dose.passenger, JSON.stringify(dose));
  assert.ok(dose.rearLeft > dose.rearRight, JSON.stringify(dose));
});

test('night drive: no sun at all', () => {
  const r = northbound(Date.parse('2026-06-21T22:00:00Z'));
  assert.ok(r.dose.every((d) => d === 0), JSON.stringify(r.dose));
});

test('seatFamily: shade lovers get the coolest seats', () => {
  const dose = [10, 9, 1, 5, 8];
  const people = [
    { name: 'Driver', pref: 'any' },
    { name: 'Ada', pref: 'shade' },
    { name: 'Can', pref: 'sun' },
  ];
  const result = seatFamily(people, dose);
  assert.equal(result[0].name, 'Driver');
  assert.equal(result.findIndex((p) => p && p.name === 'Ada'), 2);
  assert.equal(result.findIndex((p) => p && p.name === 'Can'), 1);
});

// Forty minutes north, a 30 minute break, forty minutes south.
function withBreak(extra = {}) {
  const samples = Array.from({ length: 111 }, (_, i) => ({
    t: i * 60, lat: 41, lng: 29, dist: i * 1000, heading: i < 70 ? 0 : 180, ...(i >= 40 && i < 70 ? { parked: true } : {}),
  }));
  return simulate({ samples, depart: Date.parse('2026-06-21T15:00:00Z'), car: CARS[0], opts: {}, weather: null, ...extra });
}

test('a break: nobody is in the car, so it adds nothing to the seats', () => {
  const r = withBreak();
  assert.equal(r.legs.length, 2);
  r.dose.forEach((d, i) => assert.ok(Math.abs(d - r.legs[0][i] - r.legs[1][i]) < 1e-9));
  const driving = r.points.filter((p) => !p.parked).reduce((a, p) => a + p.seats[2] * p.dtMin, 0);
  assert.ok(Math.abs(r.dose[2] - driving) < 1e-9);
  assert.ok(r.points.some((p) => p.parked && p.sunAlt > 0), 'the sun is still followed');
  // The road turns back after the break: the cool side changes.
  const rearLeft = 2, rearRight = r.seatKeys.indexOf('rearRight');
  assert.ok(r.legs[0][rearLeft] > r.legs[0][rearRight]);
  assert.ok(r.legs[1][rearLeft] < r.legs[1][rearRight]);
  assert.ok(compareTrips(r.legs[0], r.legs[1]).saved > 2);
});

test('a break: the car faces the chosen way and heats up like a parked car', () => {
  const r = withBreak({ parkHeading: 90 });
  assert.ok(r.points.every((p) => p.heading === (p.parked ? 90 : p.t < 4200 ? 0 : 180)));
  assert.deepEqual(r.dose, withBreak().dose, 'the parking direction does not touch the seats');
  const { temps } = tripCabin(r.points, 0.9);
  assert.ok(temps[70] > temps[40] + 3, `${temps[40]} -> ${temps[70]}`);
  assert.ok(temps[100] < temps[70], 'and cools down again on the road');
});

test('a break: no glare warnings while parked', () => {
  const pts = Array.from({ length: 10 }, (_, i) => ({ ms: i * 6e4, dtMin: 1, dist: 0, sunAlt: 8, rel: 5, cloud: 0, parked: true }));
  assert.deepEqual(findGlare(pts), []);
});
