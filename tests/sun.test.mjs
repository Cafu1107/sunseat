// Güneş konumu, NOAA'nın "General Solar Position Calculations" denklemleriyle bağımsız olarak
// hesaplanan değerlerle karşılaştırılır. sun.js SunCalc formüllerini kullanıyor; iki farklı yöntem
// aynı sonucu veriyorsa sadeleştirmede bir sabit bozulmamış demektir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sunPosition, sunTimes } from '../assets/js/sun.js';

const RAD = Math.PI / 180;

function dayOfYear(d) {
  return Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
}

// NOAA Global Monitoring Laboratory, General Solar Position Calculations.
function noaa(ms, lat, lng) {
  const d = new Date(ms);
  const hour = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const g = (2 * Math.PI / 365) * (dayOfYear(d) - 1 + (hour - 12) / 24);
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const tst = hour * 60 + eqtime + 4 * lng;
  const ha = (tst / 4 - 180) * RAD;
  const phi = lat * RAD;
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const elevation = 90 - Math.acos(Math.max(-1, Math.min(1, cosZ))) / RAD;
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / RAD + 180;
  // Sunrise and sunset (UTC minutes of the day) for the zenith 90.833 degrees.
  const cosH0 = Math.cos(90.833 * RAD) / (Math.cos(phi) * Math.cos(decl)) - Math.tan(phi) * Math.tan(decl);
  const h0 = Math.abs(cosH0) <= 1 ? Math.acos(cosH0) / RAD : null;
  return {
    azimuth: (az + 360) % 360,
    elevation,
    riseMin: h0 === null ? null : 720 - 4 * (lng + h0) - eqtime,
    setMin: h0 === null ? null : 720 - 4 * (lng - h0) - eqtime,
  };
}

const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// Angle between two sun directions on the sky. Azimuth alone is unstable near the zenith.
function separation(az1, alt1, az2, alt2) {
  const c = Math.sin(alt1 * RAD) * Math.sin(alt2 * RAD) + Math.cos(alt1 * RAD) * Math.cos(alt2 * RAD) * Math.cos((az1 - az2) * RAD);
  return Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
}

const PLACES = {
  Istanbul: [41.01, 28.98],
  Ankara: [39.93, 32.86],
  Tromso: [69.65, 18.96],
  Sydney: [-33.87, 151.21],
  Quito: [-0.18, -78.47],
  Reykjavik: [64.15, -21.94],
};
const DAYS = ['2026-03-20', '2026-06-21', '2026-08-07', '2026-09-23', '2026-12-21', '2027-02-14'];

test('position matches NOAA everywhere the sun is clearly up', () => {
  let checked = 0;
  for (const [name, [lat, lng]] of Object.entries(PLACES)) {
    for (const day of DAYS) {
      for (let h = 0; h < 24; h++) {
        const ms = Date.parse(`${day}T${String(h).padStart(2, '0')}:20:00Z`);
        const ref = noaa(ms, lat, lng);
        if (ref.elevation < 5) continue;
        const got = sunPosition(ms, lat, lng, false); // NOAA's elevation has no refraction
        const sep = separation(got.azimuth, got.altitude, ref.azimuth, ref.elevation);
        assert.ok(sep < 0.3, `${name} ${day} ${h}h: ${sep.toFixed(3)} degrees apart`);
        checked++;
      }
    }
  }
  assert.ok(checked > 150, `only ${checked} samples were compared`);
});

test('noon sun is in the south up north and in the north down under', () => {
  // Solar noon is near 12:00 minus longitude/15 hours (UTC).
  const istanbul = sunPosition(Date.parse('2026-06-21T10:05:00Z'), 41.01, 28.98);
  assert.ok(angleDiff(istanbul.azimuth, 180) < 5, `Istanbul azimuth ${istanbul.azimuth}`);
  assert.ok(Math.abs(istanbul.altitude - (90 - 41.01 + 23.44)) < 0.5);
  const sydney = sunPosition(Date.parse('2026-06-21T01:55:00Z'), -33.87, 151.21);
  assert.ok(angleDiff(sydney.azimuth, 0) < 5, `Sydney azimuth ${sydney.azimuth}`);
});

test('midnight sun and polar night in Tromso', () => {
  // Local solar midnight is about 22:44 UTC, solar noon about 10:44 UTC.
  assert.ok(sunPosition(Date.parse('2026-06-21T22:44:00Z'), 69.65, 18.96).altitude > 2);
  assert.ok(sunPosition(Date.parse('2026-12-21T10:44:00Z'), 69.65, 18.96).altitude < 0);
});

test('refraction lifts the sun near the horizon only', () => {
  const lift = (iso) => {
    const ms = Date.parse(iso);
    return sunPosition(ms, 41.01, 28.98).altitude - sunPosition(ms, 41.01, 28.98, false).altitude;
  };
  const low = lift('2026-03-20T16:05:00Z'); // about 1 degree above the horizon in Istanbul
  const high = lift('2026-03-20T10:05:00Z'); // around noon
  assert.ok(low > 0.3 && low < 0.6, `near the horizon: ${low}`);
  assert.ok(high > 0 && high < 0.03, `at noon: ${high}`);
});

// ---------- sunTimes ----------

function utcMinutes(ms) {
  const d = new Date(ms);
  return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
}

test('sunrise and sunset agree with NOAA within a few minutes', () => {
  for (const [name, [lat, lng]] of Object.entries(PLACES)) {
    for (const day of DAYS) {
      const noon = Date.parse(`${day}T12:00:00Z`) - (lng / 15) * 3600e3; // local solar noon
      const ref = noaa(noon, lat, lng);
      const got = sunTimes(noon, lat, lng);
      if (ref.riseMin === null) {
        assert.equal(got.rise, null, `${name} ${day}: no sunrise expected`);
        assert.equal(got.set, null, `${name} ${day}: no sunset expected`);
        continue;
      }
      const wrap = (m) => ((m % 1440) + 1440) % 1440;
      const diff = (a, b) => Math.min(Math.abs(a - b), 1440 - Math.abs(a - b));
      // The sun crosses the horizon slowly far from the equator, so small angle differences cost more minutes there.
      const tol = 3 / Math.cos(lat * RAD);
      assert.ok(diff(utcMinutes(got.rise), wrap(ref.riseMin)) < tol, `${name} ${day} sunrise`);
      assert.ok(diff(utcMinutes(got.set), wrap(ref.setMin)) < tol, `${name} ${day} sunset`);
      assert.ok(got.rise < noon && noon < got.set, `${name} ${day}: noon must lie between sunrise and sunset`);
    }
  }
});

test("sunTimes uses the place's own day, whatever the browser's time zone", () => {
  const before = process.env.TZ;
  try {
    const ms = Date.parse('2026-06-21T09:00:00Z'); // morning in Istanbul
    process.env.TZ = 'Europe/Istanbul';
    const home = sunTimes(ms, 41.01, 28.98);
    process.env.TZ = 'America/Los_Angeles';
    const abroad = sunTimes(ms, 41.01, 28.98);
    process.env.TZ = 'Pacific/Kiritimati';
    const farAway = sunTimes(ms, 41.01, 28.98);
    assert.deepEqual(abroad, home);
    assert.deepEqual(farAway, home);
    assert.ok(home.rise < ms && ms < home.set);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});
