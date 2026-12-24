import { carById, colorById } from './cars.js';
import { renderBadges, renderPark } from './features.js';
import { t, setLang, getLang, applyI18n } from './i18n.js';
import { parkScan } from './park.js';
import { refreshHeatBase } from './render.js';
import { fetchRoutes, sampleRoute, addBreak, haversine } from './route.js';
import { simulate, findTwilight, departureScan } from './sim.js';
import { fetchWeather } from './weather.js';
import { $, store, reduceMotion, state, sound, pad, simOpts, toast, isDark, award, showError, hideError } from './ui/core.js';
import { renderFamilyResult } from './ui/family.js';
import {
  showStop, removeStop, renderStopMinutes, saveCurrentRoute, renderPresets, renderCars, goLabelText, autoWheelSide,
  updateCustom, renderSwatches, setupAutocomplete, resolvePlace, setLoading, crank, swapEnds,
} from './ui/form.js';
import { updateHash, readHash, shareCard, copyLink } from './ui/link.js';
import {
  map, casing, heatLayer, carMarker, markers, setTiles, initMap, placeMarkers, picking, startPick, finishPick,
  locateMe, altLayer, drawRouteOnMap, paintRoute, setParkMarker, clearParkMarker,
} from './ui/map.js';
import { renderAll, drawStrips, setScrub, togglePlay, stopPlay, paintSound, renderFact } from './ui/results.js';
import { renderReturn, openReturn } from './ui/return.js';

function applyTheme() {
  $('themeToggle').classList.toggle('is-dark', isDark());
  refreshHeatBase();
  if (map) setTiles();
  if (state.sim) { drawStrips(); paintRoute(); setScrub(state.idx); renderFamilyResult(); }
}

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
async function runPark({ quiet = false } = {}) {
  hideError();
  stopPlay();
  const token = ++state.runToken;
  const dateV = $('date').value, timeV = $('time').value;
  if (!dateV || !timeV) { showError(t('err.date')); return; }
  if (!quiet) { crank(); setLoading(true, 'park.loading'); }
  try {
    const at = await resolvePlace('from');
    if (!at) { showError(t('err.places')); return; }
    autoWheelSide();
    const start = new Date(`${dateV}T${timeV}`).getTime();
    const hours = state.parkHours;
    const key = `${at.lat.toFixed(4)},${at.lng.toFixed(4)}|${dateV}|${hours}`;
    if (key !== state.parkWxKey) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try { state.parkWeather = await fetchWeather({ coords: [[at.lat, at.lng]] }, start, start + hours * 36e5, ctrl.signal); }
      catch (e) { state.parkWeather = null; }
      finally { clearTimeout(timer); }
      state.parkWxKey = key;
    }
    if (token !== state.runToken) return;
    const color = colorById(state.colorId);
    state.park = parkScan({ lat: at.lat, lng: at.lng, start, hours, car: carById(state.carId), opts: simOpts(), weather: state.parkWeather, absorb: color.abs });
    showPark(!quiet);
    award('park');
    updateHash();
  } catch (e) {
    if (token !== state.runToken) return;
    if (e.code === 'notFound') showError(t('err.notFound', { q: e.q }));
    else { console.error(e); showError(t('err.net')); }
  } finally {
    if (token === state.runToken && !quiet) setLoading(false);
  }
}

function showPark(animate) {
  $('empty').hidden = true;
  $('results').hidden = true;
  const box = $('parkResults');
  box.hidden = false;
  if (animate) {
    box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
    box.querySelectorAll('.reveal').forEach((el, i) => el.style.setProperty('--i', i));
  }
  const at = state.from;
  renderPark({ res: state.park, hours: state.parkHours, onPreview: (h) => setParkMarker(at, h) });
  if (animate) map.flyTo([at.lat, at.lng], Math.max(map.getZoom(), 17), { duration: reduceMotion() ? 0 : 0.8 });
}

// ---------- Mod ----------
export function setMode(m) {
  if (m === state.mode) return;
  stopPlay();
  finishPick(false);
  state.mode = m;
  document.documentElement.dataset.mode = m;
  document.querySelectorAll('.mode-tab').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === m ? 'true' : 'false'));
  applyModeTexts();
  hideError();
  const park = m === 'park';
  // Haritadaki katmanlar
  [casing, heatLayer, altLayer, carMarker, markers.to, markers.stop].forEach((l) => {
    if (!l) return;
    if (park) map.removeLayer(l); else l.addTo(map);
  });
  if (!park) clearParkMarker();
  $('mapLegend').hidden = park || !state.sim;
  $('results').hidden = park || !state.sim;
  $('parkResults').hidden = !park || !state.park;
  $('empty').hidden = park ? !!state.park : !!state.sim;
  if (park && state.from) runPark({ quiet: !!state.park });
  else if (!park && state.sim) { requestAnimationFrame(() => { drawStrips(); map.invalidateSize(); }); }
  updateHash();
}

function applyModeTexts() {
  const park = state.mode === 'park';
  $('fromLabel').textContent = t(park ? 'form.parkFrom' : 'form.from');
  $('timeLabel').textContent = t(park ? 'form.parkTime' : 'form.time');
  $('goLabel').textContent = goLabelText();
  const eh = document.querySelector('#empty h2'), ep = document.querySelector('#empty p');
  eh.textContent = t(park ? 'empty.parkTitle' : 'empty.title');
  ep.textContent = t(park ? 'empty.parkBody' : 'empty.body');
  $('parkHoursOut').textContent = t('park.hoursOut', { h: state.parkHours });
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

// ---------- Dil ----------
function applyLang(l) {
  setLang(l);
  store.set('sunseat.lang', l);
  applyI18n();
  renderPresets();
  renderStopMinutes();
  renderCars();
  renderSwatches();
  applyModeTexts();
  renderBadges();
  if (state.mode === 'park' && state.park) showPark(false);
  if (state.sim) {
    state.family = state.family && state.family.map((p, i) => {
      const other = l === 'tr' ? ['Me', 'Ece', 'Mert', 'Grandpa'] : ['Ben', 'Ece', 'Mert', 'Dede'];
      return p.name === other[i] ? { ...p, name: t('family.defaults')[i] } : p;
    });
    renderAll(false);
    paintRoute();
    drawStrips();
    setScrub(state.idx);
  } else if (state.family) state.family = null;
}

// ---------- Başlat ----------
function init() {
  const saved = store.get('sunseat.lang');
  setLang(saved || ((navigator.language || 'tr').toLowerCase().startsWith('tr') ? 'tr' : 'en'));
  applyI18n();
  refreshHeatBase();

  const now = new Date();
  now.setMinutes(Math.ceil(now.getMinutes() / 15) * 15, 0, 0);
  $('date').value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  $('time').value = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

  renderStopMinutes();
  const fromHash = readHash();
  if (fromHash === 'park') { state.mode = 'park'; document.documentElement.dataset.mode = 'park'; }
  document.querySelectorAll('.mode-tab').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === state.mode ? 'true' : 'false'));
  $('parkHours').value = String(state.parkHours);
  $('tint').value = String(state.tint);
  $('tintOut').textContent = getLang() === 'tr' ? `%${state.tint}` : `${state.tint}%`;

  $('rhd').checked = state.rhd;
  $('shades').checked = state.shades;

  renderPresets();
  renderCars();
  renderSwatches();
  renderBadges();
  applyModeTexts();
  initMap();
  $('themeToggle').classList.toggle('is-dark', isDark());

  setupAutocomplete('from');
  setupAutocomplete('to');
  setupAutocomplete('stop');
  $('stopAdd').addEventListener('click', () => { showStop(true); $('stop').focus(); });
  $('stopRemove').addEventListener('click', removeStop);
  $('stopMin').addEventListener('change', (e) => {
    state.stopMin = Number(e.target.value);
    if (state.sim && state.stop) run();
  });
  document.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
    if (picking === b.dataset.pick) finishPick(false); else startPick(b.dataset.pick);
  }));
  document.querySelectorAll('[data-gps]').forEach((b) => b.addEventListener('click', () => locateMe(b.dataset.gps, b)));
  $('pickerOk').addEventListener('click', () => finishPick(true));
  $('pickerCancel').addEventListener('click', () => finishPick(false));
  document.addEventListener('keydown', (e) => {
    if (!picking) return;
    if (e.key === 'Escape') finishPick(false);
    if (e.key === 'Enter' && document.activeElement && document.activeElement.closest('.picker-bar, #map')) { e.preventDefault(); finishPick(true); }
  });

  $('tripForm').addEventListener('submit', (e) => { e.preventDefault(); run(); });
  document.querySelectorAll('.mode-tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('parkHours').addEventListener('input', (e) => {
    state.parkHours = Number(e.target.value);
    $('parkHoursOut').textContent = t('park.hoursOut', { h: state.parkHours });
  });
  $('parkHours').addEventListener('change', () => { if (state.park) runPark({ quiet: true }); });
  $('bPrivacy').addEventListener('change', (e) => updateCustom({ privacy: e.target.checked }));
  $('bAc').addEventListener('change', (e) => updateCustom({ ac: e.target.checked }));
  $('saveRoute').addEventListener('click', saveCurrentRoute);
  // Mevsim tablosu görününce rozet.
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { award('season'); io.disconnect(); } }, { threshold: 0.6 });
    io.observe($('seasonCard'));
  }
  $('swapBtn').addEventListener('click', () => {
    const b = $('swapBtn');
    b.classList.toggle('flip');
    swapEnds();
    if (state.sim && state.from && state.to) run();
  });
  $('tint').addEventListener('input', (e) => {
    state.tint = Number(e.target.value);
    $('tintOut').textContent = getLang() === 'tr' ? `%${state.tint}` : `${state.tint}%`;
    refreshResults();
  });
  $('tint').addEventListener('change', updateHash);
  $('roofOpen').addEventListener('change', (e) => { state.roofOpen = e.target.checked; refreshResults(); if (state.sim && state.roofOpen && carById(state.carId).roof === 'soft') award('roofless'); });
  $('shades').addEventListener('change', (e) => { state.shades = e.target.checked; refreshResults(); });
  $('rhd').addEventListener('change', (e) => {
    state.rhd = e.target.checked;
    store.set('sunseat.rhd', state.rhd ? '1' : '0');
    refreshResults();
  });
  $('retGo').addEventListener('click', () => {
    state.ret.on = true;
    renderReturn();
    updateHash();
    $('retDate').focus();
  });
  ['retDate', 'retTime'].forEach((id) => $(id).addEventListener('change', () => {
    if (!$('retDate').value || !$('retTime').value) return;
    Object.assign(state.ret, { touched: true, value: `${$('retDate').value}T${$('retTime').value}` });
    renderReturn();
    updateHash();
  }));
  $('retOpen').addEventListener('click', openReturn);
  const timeChanged = () => { if (state.mode === 'park' ? state.park : state.sim) run(); };
  $('date').addEventListener('change', timeChanged);
  $('time').addEventListener('change', timeChanged);

  $('scrub').addEventListener('input', (e) => { stopPlay(); setScrub(Number(e.target.value)); });
  $('playBtn').addEventListener('click', togglePlay);
  $('soundBtn').hidden = !sound.supported;
  $('soundBtn').addEventListener('click', () => {
    sound.on = !sound.on;
    store.set('sunseat.sound', sound.on ? '1' : '0');
    paintSound();
    sound.tick(0.5); // açıldığını duyur
  });
  paintSound();
  $('factNext').addEventListener('click', () => { state.factIdx++; renderFact(); });
  $('shareBtn').addEventListener('click', shareCard);
  $('copyLink').addEventListener('click', copyLink);

  $('langToggle').addEventListener('click', () => applyLang(getLang() === 'tr' ? 'en' : 'tr'));
  $('themeToggle').addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('sunseat.theme', next);
    applyTheme();
    if (next === 'dark') toast(t('egg.night'));
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!document.documentElement.dataset.theme) applyTheme(); });

  // Logoya 5 kez dokun.
  let taps = 0, tapTimer;
  $('brand').addEventListener('click', (e) => {
    e.preventDefault();
    taps++;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => { taps = 0; }, 1500);
    if (taps >= 5) {
      taps = 0;
      const b = $('brand');
      b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin');
      toast(t('egg.logo'));
      award('logo');
    } else window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  });

  let rz;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { drawStrips(); if (map) map.invalidateSize(); }, 120); });

  if (fromHash) { placeMarkers(); run(); }
  setupPwa();
}

// ---------- PWA ----------
let installEvt = null;
function setupPwa() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* yoksa da çalışır */ });
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvt = e;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    const r = await installEvt.userChoice.catch(() => null);
    installEvt = null;
    $('installBtn').hidden = true;
    if (r && r.outcome === 'accepted') toast(t('pwa.installed'));
  });
  window.addEventListener('offline', () => toast(t('pwa.offline')));
}

init();
