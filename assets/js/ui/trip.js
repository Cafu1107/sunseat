// Yolculuk hesabı: rota ve hava alınır, simülasyon kurulur, ekran yenilenir.
import { carById, colorById } from '../cars.js';
import { t } from '../i18n.js';
import { parkScan } from '../park.js';
import { fetchRoutes, sampleRoute, addBreak, haversine } from '../route.js';
import { simulate, findTwilight, departureScan } from '../sim.js';
import { fetchWeather } from '../weather.js';
import { $, reduceMotion, state, simOpts, award, showError, hideError } from './core.js';
import { autoWheelSide, resolvePlace, setLoading, crank } from './form.js';
import { updateHash } from './link.js';
import { drawRouteOnMap, paintRoute } from './map.js';
import { runPark } from './parking.js';
import { renderAll, setScrub, stopPlay } from './results.js';

// Araba, renk ya da ayar değişince: hangi moddaysak onu yeniden hesapla.
export function refreshResults() {
  if (state.mode === 'park' && state.park) { runPark({ quiet: true }); return; }
  if (state.sim) { recompute(); updateHash(); }
}

async function ensureWeather(depart) {
  const start = depart - 4 * 36e5;
  const end = depart + state.route.duration * 1000 + 4 * 36e5;
  const key = `${state.routeKey}|${new Date(start).toISOString().slice(0, 10)}|${new Date(end).toISOString().slice(0, 10)}`;
  if (key === state.weatherKey) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    state.weather = await fetchWeather(state.route, start, end, ctrl.signal);
  } catch (e) {
    state.weather = null;
  } finally { clearTimeout(timer); }
  state.weatherKey = key;
}

export async function run() {
  if (state.mode === 'park') return runPark();
  hideError();
  stopPlay();
  const token = ++state.runToken;
  const dateV = $('date').value, timeV = $('time').value;
  if (!dateV || !timeV) { showError(t('err.date')); return; }

  crank();
  setLoading(true, 'map.loading');
  try {
    const from = await resolvePlace('from');
    const to = await resolvePlace('to');
    const stop = await resolvePlace('stop');
    if (!from || !to) { showError(t('err.places')); return; }
    autoWheelSide();
    if (haversine([from.lat, from.lng], [to.lat, to.lng]) < 300) { showError(t('err.same')); return; }
    if (stop && [from, to].some((p) => haversine([p.lat, p.lng], [stop.lat, stop.lng]) < 300)) { showError(t('err.stopSame')); return; }

    const key = [from, stop, to].filter(Boolean).map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');
    const newRoute = key !== state.routeKey;
    if (newRoute) {
      const routes = await fetchRoutes(from, to, { via: stop });
      if (token !== state.runToken) return;
      state.rawRoutes = routes;
      state.routeIdx = Math.min(state.pendingRouteIdx || 0, routes.length - 1);
      state.pendingRouteIdx = 0;
      state.routeKey = key;
      state.weatherKey = '';
      state.idx = 0;
    }
    // Mola süresi değişince yol aynı kalır, sadece saatler kayar.
    const breakMin = stop ? state.stopMin : 0;
    if (newRoute || breakMin !== state.breakMin) {
      state.breakMin = breakMin;
      state.routes = state.rawRoutes.map((r) => {
        const route = addBreak(r, breakMin);
        return { route, samples: sampleRoute(route) };
      });
      state.route = state.routes[state.routeIdx].route;
      state.samples = state.routes[state.routeIdx].samples;
    }
    const depart = new Date(`${dateV}T${timeV}`).getTime();
    $('loadingText').textContent = t('map.loadingWx');
    await ensureWeather(depart);
    if (token !== state.runToken) return;
    $('loadingText').textContent = t('map.loadingSun');
    state.depart = depart;
    compute();
    renderAll(true);
    drawRouteOnMap(newRoute);
    setScrub(Math.min(state.idx, state.sim.points.length - 1));
    updateHash();
    checkTripBadges();
    if (window.innerWidth < 980 && newRoute) {
      document.querySelector('.map-wrap').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  } catch (e) {
    if (token !== state.runToken) return;
    if (e.code === 'notFound') showError(t('err.notFound', { q: e.q }));
    else if (e.code === 'busy') showError(t('err.busy'));
    else if (e.code === 'noroute' || e.code === 'route') showError(t('err.noroute'));
    else { console.error(e); showError(t('err.net')); }
  } finally {
    if (token === state.runToken) setLoading(false);
  }
}

function compute() {
  const car = carById(state.carId);
  const opts = simOpts();
  state.stopPark = scanStop(car, opts);
  const parkHeading = state.stopPark && state.stopPark.worst.score >= 1 ? state.stopPark.best.heading : null;
  state.sim = simulate({ samples: state.samples, depart: state.depart, car, opts, weather: state.weather, parkHeading });
  state.mySeat = Math.min(state.mySeat, state.sim.seatKeys.length - 1);
  state.scan = departureScan({ samples: state.samples, depart: state.depart, car, opts, weather: state.weather, seat: state.mySeat });
  computeAlts();
}

// Moladayken araba hangi yöne bakmalı?
function scanStop(car, opts) {
  const { stop } = state.route;
  if (!stop) return null;
  return parkScan({
    lat: stop.lat, lng: stop.lng, start: state.depart + stop.start * 1000, hours: (stop.end - stop.start) / 3600, step: 5,
    car, opts, weather: state.weather, absorb: colorById(state.colorId).abs,
  });
}

// Her güzergah için seçili koltuğun güneş dozu.
export function computeAlts() {
  if (state.routes.length < 2) { state.altDoses = null; return; }
  const car = carById(state.carId);
  const opts = simOpts();
  state.altDoses = state.routes.map((r, i) => (i === state.routeIdx
    ? state.sim.dose[state.mySeat]
    : simulate({ samples: r.samples, depart: state.depart, car, opts, weather: state.weather, detail: false }).dose[state.mySeat]));
}

export function selectRoute(i) {
  if (i === state.routeIdx || !state.routes[i]) return;
  stopPlay();
  state.routeIdx = i;
  state.route = state.routes[i].route;
  state.samples = state.routes[i].samples;
  state.idx = 0;
  compute();
  renderAll(false);
  drawRouteOnMap(false);
  setScrub(0);
  updateHash();
}

function checkTripBadges() {
  const pts = state.sim.points;
  award('first');
  if (findTwilight(pts).some((x) => x.kind === 'set')) award('sunset');
  if (!pts.some((p) => p.sunAlt > 0)) award('night');
  if (state.route.distance > 500000) award('long');
  if (state.route.stop) award('break');
  const car = carById(state.carId);
  if (car.roof === 'soft' && state.roofOpen) award('roofless');
  const out = (p) => p.lat < 35.8 || p.lat > 42.2 || p.lng < 25.6 || p.lng > 44.9;
  if (out(state.from) || out(state.to)) award('world');
}

let recomputeTimer;
function recompute() {
  clearTimeout(recomputeTimer);
  recomputeTimer = setTimeout(() => {
    if (!state.sim) return;
    compute();
    renderAll(false);
    paintRoute();
    setScrub(Math.min(state.idx, state.sim.points.length - 1));
  }, 60);
}
