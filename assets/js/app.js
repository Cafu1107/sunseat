import { carById, colorById } from './cars.js';
import { renderCabin, moveCabinMarker, renderTan, renderSeason, renderBadges, renderPark, dirName } from './features.js';
import { t, setLang, getLang, applyI18n } from './i18n.js';
import { parkScan } from './park.js';
import { heat, heatInk, refreshHeatBase, buildCarView, drawStrip, familyCarSVG, escapeHtml, skyAt } from './render.js';
import { fetchRoutes, sampleRoute, addBreak, haversine } from './route.js';
import { simulate, findGlare, findTwilight, armIndex, sweatLiters, departureScan, seatFamily, sunSide, compareTrips } from './sim.js';
import { fetchWeather } from './weather.js';
import {
  $, store, reduceMotion, state, sound, fmtTime, fmtDate, fmtDur, breakText, fmtKm, pad, seatName, simOpts, compass,
  toast, isDark, award, showError, hideError, inputValue,
} from './ui/core.js';
import {
  showStop, setStop, removeStop, renderStopMinutes, saveCurrentRoute, renderPresets, renderCars, goLabelText,
  autoWheelSide, updateCustom, renderSwatches, setupAutocomplete, resolvePlace, setLoading, crank, swapEnds,
} from './ui/form.js';
import { updateHash, readHash, shareCard, copyLink } from './ui/link.js';
import {
  map, casing, heatLayer, carMarker, markers, setTiles, initMap, placeMarkers, picking, startPick, finishPick,
  locateMe, altLayer, highlightAlt, drawRouteOnMap, paintRoute, paintMarker, setParkMarker, clearParkMarker,
} from './ui/map.js';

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
function computeAlts() {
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

function renderAlts() {
  const box = $('alts');
  if (!state.altDoses) { box.hidden = true; return; }
  box.hidden = false;
  let shade = 0;
  state.altDoses.forEach((d, i) => { if (d < state.altDoses[shade] - 0.5) shade = i; });
  const seat = seatName(state.mySeat);
  box.innerHTML = '';
  state.routes.forEach((r, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'alt';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', i === state.routeIdx ? 'true' : 'false');
    b.innerHTML = `<b>${escapeHtml(t('alts.route', { n: i + 1 }))}</b>
      <span>${fmtKm(r.route.distance)} · ${fmtDur(r.route.duration)}</span>
      <strong>${escapeHtml(t('alts.seat', { seat, min: Math.round(state.altDoses[i]) }))}</strong>
      ${i === shade && state.altDoses.some((d) => d > state.altDoses[shade] + 0.5) ? `<em class="alt-tag">${t('alts.shadiest')}</em>` : ''}`;
    b.addEventListener('click', () => selectRoute(i));
    b.addEventListener('mouseenter', () => highlightAlt(i, true));
    b.addEventListener('mouseleave', () => highlightAlt(i, false));
    box.appendChild(b);
  });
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

// ---------- Sonuçlar ----------
let carView;
function renderAll(animate) {
  $('empty').hidden = true;
  const res = $('results');
  res.hidden = false;
  if (animate) {
    res.classList.remove('show');
    void res.offsetWidth;
    res.classList.add('show');
    res.querySelectorAll('.reveal').forEach((el, i) => el.style.setProperty('--i', i));
  }
  const car = carById(state.carId);
  const paint = colorById(state.colorId).hex;
  carView = buildCarView($('carSvg'), car, state.sim.seatKeys.map((k) => t('seat.short.' + k)), [0, 2, 4, 6].map((i) => t('compass')[i]), paint, state.rhd);
  carView.seats.forEach((s, i) => s.g.addEventListener('click', () => selectSeat(i)));
  renderAlts();
  renderVerdict();
  renderMeta();
  renderStop();
  renderStrips();
  renderBest();
  renderGlare();
  renderReturn();
  renderArm();
  renderFamily();
  renderSweat();
  renderFact();
  renderCabin({ points: state.sim.points, car, colorId: state.colorId });
  renderMineCards();
  renderBadges();
  const sc = $('scrub');
  sc.max = String(state.sim.points.length - 1);
}

export function seatStats() {
  const { dose } = state.sim;
  const totalMin = state.route.drive / 60; // molada koltuklar boş
  let lo = 0, hi = 0;
  dose.forEach((d, i) => { if (d < dose[lo]) lo = i; if (d > dose[hi]) hi = i; });
  return { dose, totalMin, lo, hi };
}

function renderVerdict() {
  const { dose, totalMin, lo, hi } = seatStats();
  const pts = state.sim.points;
  const car = carById(state.carId);
  const daylight = pts.some((p) => p.sunAlt > 0);
  let title, sub;
  const en = getLang() === 'en';
  if (!daylight) { title = escapeHtml(t('verdict.nightTitle')); sub = t('verdict.nightSub'); }
  else if (car.roof === 'soft' && state.roofOpen) {
    title = escapeHtml(t('verdict.roofless'));
    sub = t('verdict.hot', { seat: seatName(hi, en), min: Math.round(dose[hi]) });
  } else if (dose[hi] < Math.max(3, totalMin * 0.04)) {
    title = escapeHtml(t('verdict.lowTitle'));
    sub = t('verdict.lowSub', { seat: seatName(lo, true) });
  } else if (dose[hi] - dose[lo] < Math.max(2, dose[hi] * 0.15)) {
    title = escapeHtml(t('verdict.even'));
    sub = t('verdict.hot', { seat: seatName(hi, en), min: Math.round(dose[hi]) });
  } else {
    title = t('verdict.best', { seat: escapeHtml(seatName(lo, en)) });
    sub = t('verdict.hot', { seat: seatName(hi, en), min: Math.round(dose[hi]) });
  }
  if (state.route.drive > 4 * 3600 && !state.route.stop) sub += ' ' + t('verdict.long');
  $('verdictTitle').innerHTML = title;
  $('verdictSub').textContent = sub;
  state.verdictPlain = $('verdictTitle').textContent;
}

function renderMeta() {
  const pts = state.sim.points;
  const arrive = state.depart + state.route.duration * 1000;
  const sameDay = new Date(arrive).toDateString() === new Date(state.depart).toDateString();
  const clouds = pts.filter((p) => p.cloud != null);
  const sky = clouds.length
    ? t('meta.cloudy', { n: Math.round(clouds.reduce((a, p) => a + p.cloud, 0) / clouds.length * 100) })
    : t('meta.clear');
  const rows = [
    [t('meta.distance'), fmtKm(state.route.distance)],
    [t('meta.duration'), fmtDur(state.route.drive), state.route.stop && `+ ${t('meta.break', { min: breakText(state.breakMin) })}`],
    [t('meta.arrive'), fmtTime(arrive) + (sameDay ? '' : ' +1')],
    [t('meta.weather'), sky],
  ];
  $('tripMeta').innerHTML = rows.map(([k, v, extra]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}${extra ? `<small>${escapeHtml(extra)}</small>` : ''}</dd></div>`).join('');
}

// Mola kartı: nereye bakarak park etmeli, moladan sonra yer değiştirmeye değer mi?
function renderStop() {
  const box = $('stopCard');
  const { stop } = state.route;
  box.hidden = !stop;
  if (!stop) return;
  const at = (sec) => fmtTime(state.depart + sec * 1000);
  $('stopTitle').textContent = t('stop.title', { place: state.stop.name.split(',')[0] });
  $('stopWhen').textContent = t('stop.when', { from: at(stop.start), to: at(stop.end), km: Math.round(stop.dist / 1000) });

  const { best, worst, daylight } = state.stopPark;
  const pct = worst.wheel > 0 ? Math.round((1 - best.wheel / worst.wheel) * 100) : 0;
  let park;
  if (!daylight || worst.score < 1) park = escapeHtml(t('stop.noSun'));
  else if (pct < 15) park = escapeHtml(t('stop.same'));
  else park = t('stop.park', { dir: escapeHtml(dirName(best.heading)), pct });
  $('stopPark').innerHTML = park;

  const [before, after] = state.sim.legs;
  let swap = '';
  if (after && before.length > 2) {
    const c = compareTrips(before, after);
    const seat = (i) => escapeHtml(seatName(i, getLang() === 'en'));
    swap = c.saved >= 2
      ? t('stop.switch', { a: seat(c.out), b: seat(c.back), min: Math.round(before[c.out] + after[c.back]), c: seat(c.stay), stay: Math.round(c.sum[c.stay]) })
      : escapeHtml(t('stop.stay'));
  }
  $('stopSwap').innerHTML = swap;
  $('stopSwap').parentElement.hidden = !swap;
}

function renderStrips() {
  const box = $('strips');
  box.innerHTML = '';
  const { dose } = state.sim;
  state.sim.seatKeys.forEach((k, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'strip';
    b.setAttribute('aria-pressed', i === state.mySeat ? 'true' : 'false');
    b.innerHTML = `<span class="strip-name"><i class="ph-fill ph-seat"></i>${t('seat.' + k)}</span>
      <canvas aria-hidden="true"></canvas>
      <span class="strip-dose">${Math.round(dose[i])}<small>${t('tl.minutes')}</small></span>`;
    b.addEventListener('click', () => selectSeat(i));
    box.appendChild(b);
  });
  const axis = document.createElement('div');
  axis.className = 'strip-axis';
  axis.innerHTML = '<span></span><div class="axis-track"></div><span></span>';
  box.appendChild(axis);
  const cursor = document.createElement('div');
  cursor.className = 'strip-cursor';
  cursor.id = 'stripCursor';
  box.appendChild(cursor);
  requestAnimationFrame(drawStrips);
}

function drawStrips() {
  if (!state.sim) return;
  const pts = state.sim.points;
  document.querySelectorAll('#strips .strip canvas').forEach((c, i) => drawStrip(c, pts, i));
  const track = document.querySelector('#strips .axis-track');
  if (track) {
    const total = state.route.duration * 1000;
    const stepMin = total > 6 * 36e5 ? 120 : total > 2.5 * 36e5 ? 60 : total > 70 * 6e4 ? 30 : 15;
    const start = state.depart;
    const first = Math.ceil(start / (stepMin * 6e4)) * stepMin * 6e4;
    let html = '';
    for (let ms = first; ms <= start + total; ms += stepMin * 6e4) {
      const f = (ms - start) / total;
      if (f < 0.04 || f > 0.96) continue;
      html += `<span style="left:${(f * 100).toFixed(2)}%">${fmtTime(ms)}</span>`;
    }
    track.innerHTML = html;
  }
  positionCursor();
}

function positionCursor() {
  const cur = $('stripCursor');
  const canvas = document.querySelector('#strips .strip canvas');
  if (!cur || !canvas || !state.sim) return;
  const pts = state.sim.points;
  const f = pts[state.idx].t / (pts[pts.length - 1].t || 1);
  const strips = $('strips').getBoundingClientRect();
  const cr = canvas.getBoundingClientRect();
  cur.style.left = `${cr.left - strips.left + f * cr.width}px`;
}

function selectSeat(i) {
  if (!state.sim) return;
  state.mySeat = i;
  store.set('sunseat.seat', String(i));
  document.querySelectorAll('#strips .strip').forEach((b, k) => b.setAttribute('aria-pressed', k === i ? 'true' : 'false'));
  const car = carById(state.carId);
  state.scan = departureScan({ samples: state.samples, depart: state.depart, car, opts: simOpts(), weather: state.weather, seat: i });
  computeAlts();
  renderAlts();
  renderBest();
  renderReturn();
  renderMineCards();
  paintRoute();
  setScrub(state.idx);
  updateHash();
}

// Seçili koltuğa bağlı kartlar: bronzlaşma ve mevsimler.
function renderMineCards() {
  const car = carById(state.carId);
  const opts = simOpts();
  renderTan({ points: state.sim.points, car, opts, seatIdx: state.mySeat, seatKey: state.sim.seatKeys[state.mySeat] });
  renderSeason({
    samples: state.samples, depart: state.depart, car, opts,
    seatKeys: state.sim.seatKeys, totalMin: state.route.drive / 60, mySeat: state.mySeat,
  });
}

export function setScrub(i) {
  if (!state.sim) return;
  const pts = state.sim.points;
  i = Math.max(0, Math.min(pts.length - 1, i | 0));
  state.idx = i;
  const p = pts[i];
  $('scrub').value = String(i);
  $('scrubTime').textContent = fmtTime(p.ms);
  if (carView) carView.update(p, state.mySeat, t('car.front'));

  const side = sunSide(p.rel, p.sunAlt);
  const ro = [
    [t('ro.time'), fmtTime(p.ms)],
    [t('ro.km'), `${Math.round(p.dist / 1000)} / ${Math.round(state.route.distance / 1000)} km`],
    [t('ro.heading'), p.parked ? t('ro.parked') : `${compass(p.heading)} ${Math.round(p.heading)}°`],
    [t('ro.sun'), t('side.' + side)],
    [t('ro.alt'), `${Math.round(p.sunAlt)}°`],
    [t('ro.cloud'), p.cloud == null ? '-' : `%${Math.round(p.cloud * 100)}`],
  ];
  if (getLang() === 'en' && p.cloud != null) ro[5][1] = `${Math.round(p.cloud * 100)}%`;
  $('readout').innerHTML = ro.map(([k, v]) => `<div><span>${k}</span><b>${escapeHtml(v)}</b></div>`).join('');
  positionCursor();
  moveCabinMarker(i);

  // Canlı gökyüzü
  const sky = skyAt(p.sunAlt);
  const skyEl = $('sky');
  skyEl.style.setProperty('--sky-top', sky.top);
  skyEl.style.setProperty('--sky-bottom', sky.bottom);
  skyEl.style.setProperty('--stars', sky.stars.toFixed(2));
  skyEl.classList.toggle('is-day', p.sunAlt > 4);

  if (carMarker) {
    carMarker.setLatLng([p.lat, p.lng]);
    const el = carMarker.getElement();
    if (el) {
      paintMarker(el);
      el.querySelector('.cm-car').style.transform = `rotate(${p.heading}deg)`;
      const s = el.querySelector('.cm-sun');
      s.style.transform = `rotate(${p.sunAz}deg)`;
      s.classList.toggle('night', p.sunAlt <= 0);
    }
  }
}

// Oynat: arabayı yol boyunca ~9 saniyede sürer.
let playRaf;
function togglePlay() {
  if (state.playing) { stopPlay(); return; }
  if (!state.sim) return;
  const pts = state.sim.points;
  if (state.idx >= pts.length - 1) setScrub(0);
  state.playing = true;
  $('playBtn').innerHTML = '<i class="ph-fill ph-pause"></i>';
  $('playBtn').setAttribute('aria-label', t('tl.pause'));
  const startIdx = state.idx, startT = performance.now(), dur = 9000 * (1 - startIdx / pts.length);
  const step = (now) => {
    const f = Math.min(1, (now - startT) / dur);
    setScrub(startIdx + (pts.length - 1 - startIdx) * f);
    const p = pts[state.idx];
    if (!p.parked) sound.tick(p.seats[state.mySeat]);
    if (f < 1 && state.playing) playRaf = requestAnimationFrame(step);
    else stopPlay();
  };
  playRaf = requestAnimationFrame(step);
}
export function stopPlay() {
  state.playing = false;
  cancelAnimationFrame(playRaf);
  $('playBtn').innerHTML = '<i class="ph-fill ph-play"></i>';
  $('playBtn').setAttribute('aria-label', t('tl.play'));
}

function paintSound() {
  const b = $('soundBtn');
  b.setAttribute('aria-pressed', String(sound.on));
  b.innerHTML = `<i class="ph ${sound.on ? 'ph-speaker-high' : 'ph-speaker-slash'}"></i>`;
}

function renderBest() {
  const scan = state.scan;
  const now = scan.find((s) => s.off === 0);
  let best = now;
  scan.forEach((s) => {
    if (s.dose < best.dose - 0.5 || (Math.abs(s.dose - best.dose) <= 0.5 && Math.abs(s.off) < Math.abs(best.off) && s.dose <= best.dose)) best = s;
  });
  const max = Math.max(...scan.map((s) => s.dose), 0.001);
  const chart = $('bestChart');
  chart.innerHTML = '';
  scan.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bar' + (s.off === 0 ? ' is-now' : '') + (s === best && s.off !== 0 ? ' is-best' : '');
    b.style.setProperty('--b', i);
    b.style.setProperty('--h', `${Math.max(3, s.dose / max * 100)}%`);
    b.setAttribute('aria-label', `${fmtTime(s.ms)}: ${Math.round(s.dose)} ${t('tl.minutes')}`);
    b.innerHTML = `<i style="height:${Math.max(3, s.dose / max * 100)}%"></i><span>${fmtTime(s.ms)} · ${Math.round(s.dose)}</span>`;
    b.addEventListener('click', () => {
      if (s === best && s.off !== 0) award('shade');
      const d = new Date(s.ms);
      $('date').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      $('time').value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      run();
    });
    chart.appendChild(b);
  });
  let axis = chart.nextElementSibling;
  if (!axis || !axis.classList.contains('best-axis')) {
    axis = document.createElement('div');
    axis.className = 'best-axis';
    chart.after(axis);
  }
  axis.innerHTML = `<span>${fmtTime(scan[0].ms)}</span><span>${fmtTime(now.ms)}</span><span>${fmtTime(scan[scan.length - 1].ms)}</span>`;

  const seat = seatName(state.mySeat, true);
  let html;
  if (now.dose < 1.5 && best.dose < 1.5) html = escapeHtml(t('best.none', { seat }));
  else if (best === now) html = escapeHtml(t('best.already', { seat }));
  else html = t('best.better', { time: fmtTime(best.ms), seat: escapeHtml(seat), pct: Math.round((1 - best.dose / now.dose) * 100) });
  $('bestText').innerHTML = html;
}

function renderGlare() {
  const pts = state.sim.points;
  const items = [];
  findGlare(pts).forEach((g) => items.push({
    ms: g.start,
    html: `<li><i class="ph ${g.kind === 'front' ? 'ph-sun' : 'ph-sun-dim'}"></i>
      <b>${fmtTime(g.start)} - ${fmtTime(g.end)}</b>
      <span>${escapeHtml(t('glare.' + g.kind))} ${escapeHtml(t('glare.km', { km: Math.round(g.km), min: Math.round(g.minutes) }))}</span></li>`,
  }));
  findTwilight(pts).forEach((tw) => items.push({
    ms: tw.ms,
    html: `<li class="ok"><i class="ph ph-sun-horizon"></i><b>${fmtTime(tw.ms)}</b><span>${escapeHtml(t('glare.' + tw.kind))}</span></li>`,
  }));
  items.sort((a, b) => a.ms - b.ms);
  $('glareList').innerHTML = items.length
    ? items.slice(0, 5).map((x) => x.html).join('')
    : `<li class="ok none"><i class="ph ph-eye"></i><b>${escapeHtml(t('glare.none'))}</b><span></span></li>`;
}
// Varsayılan dönüş: aynı gün 18:00; yetişmiyorsa ertesi gün, gidişle aynı saatte.
function defaultReturn() {
  const arrive = state.depart + state.route.duration * 1000;
  const evening = new Date(state.depart).setHours(18, 0, 0, 0);
  if (evening >= arrive + 36e5) return evening;
  const next = new Date(state.depart);
  do next.setDate(next.getDate() + 1); while (next.getTime() < arrive + 36e5);
  return next.getTime();
}

function renderReturn() {
  const r = state.ret;
  if (!r.touched) r.value = inputValue(defaultReturn());
  $('retDate').value = r.value.slice(0, 10);
  $('retTime').value = r.value.slice(11);
  $('retGo').hidden = r.on;
  $('retBody').hidden = !r.on;
  if (r.on) computeReturn();
}

let retToken = 0;
async function computeReturn() {
  const r = state.ret;
  const token = ++retToken;
  const fail = (key) => { $('retText').textContent = t(key); $('retTable').innerHTML = ''; $('retFoot').textContent = ''; $('retOpen').hidden = true; };
  const depart = new Date(r.value).getTime();
  if (!Number.isFinite(depart)) { fail('err.date'); return; }
  if (depart < state.depart + state.route.duration * 1000) { fail('ret.early'); return; }
  try {
    // Tek yönlü yollar yüzünden dönüş rotası ayrıca istenir; aynı uçlar için bir kez.
    if (r.key !== state.routeKey) {
      fail('ret.loading');
      const key = state.routeKey;
      const [route] = await fetchRoutes(state.to, state.from);
      if (token !== retToken) return;
      Object.assign(r, { key, route, samples: sampleRoute(route), wxKey: '' });
    }
    const end = depart + r.route.duration * 1000;
    const wxKey = `${r.key}|${r.value.slice(0, 10)}|${inputValue(end).slice(0, 10)}`;
    if (r.wxKey !== wxKey) {
      fail('ret.loading');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const weather = await fetchWeather(r.route, depart, end, ctrl.signal).catch(() => null);
      clearTimeout(timer);
      if (token !== retToken) return;
      Object.assign(r, { weather, wxKey });
    }
    const sim = simulate({ samples: r.samples, depart, car: carById(state.carId), opts: simOpts(), weather: r.weather });
    paintReturn(sim, depart, end);
  } catch (e) {
    if (token !== retToken) return;
    fail(e.code === 'busy' ? 'err.busy' : e.code === 'noroute' || e.code === 'route' ? 'err.noroute' : 'err.net');
  }
}

function paintReturn(sim, depart, end) {
  const out = state.sim.dose, back = sim.dose;
  const c = compareTrips(out, back);
  const min = (v) => Math.round(v);
  const seat = (i) => escapeHtml(seatName(i, getLang() === 'en'));
  let html;
  if (Math.max(...c.sum) < 2) html = t('ret.none');
  else if (out.length <= 2) html = t('ret.two', { a: min(c.sum[0]), b: min(c.sum[1]) });
  else if (c.saved < 2) html = t('ret.stay', { seat: seat(c.stay), min: min(c.sum[c.stay]) });
  else html = t('ret.switch', { a: seat(c.out), b: seat(c.back), min: min(out[c.out] + back[c.back]), c: seat(c.stay), stay: min(c.sum[c.stay]) });
  $('retText').innerHTML = html;

  const outMin = state.route.drive / 60, backMin = state.ret.route.duration / 60;
  const cell = (d, total) => { const v = total ? d / total : 0; return `<td style="background:${heat(v)};color:${heatInk(v)}">${min(d)}</td>`; };
  const head = [[t('ret.out'), fmtTime(state.depart)], [t('ret.back'), fmtTime(depart)], [t('ret.total'), t('tl.minutes')]];
  $('retTable').innerHTML = `<thead><tr><td></td>${head.map(([a, b]) => `<th scope="col">${escapeHtml(a)}<small>${escapeHtml(b)}</small></th>`).join('')}</tr></thead><tbody>`
    + state.sim.seatKeys.map((k, i) => `<tr class="${i === state.mySeat ? 'is-mine' : ''}"><th scope="row" class="row">${escapeHtml(t('seat.' + k))}</th>${cell(out[i], outMin)}${cell(back[i], backMin)}${cell(c.sum[i], outMin + backMin)}</tr>`).join('')
    + '</tbody>';

  const glare = findGlare(sim.points).filter((g) => g.kind === 'front').sort((a, b) => b.minutes - a.minutes)[0];
  $('retFoot').textContent = t('ret.arrive', { date: fmtDate(end), time: fmtTime(end) })
    + (state.route.stop ? ' ' + t('ret.noStop') : '')
    + (glare ? ' ' + t('ret.glare', { from: fmtTime(glare.start), to: fmtTime(glare.end) }) : '');
  $('retOpen').hidden = false;
}

// Dönüşü ana yolculuk yapar: uçları çevirir, dönüş saatini forma yazar.
function openReturn() {
  const [date, time] = state.ret.value.split('T');
  state.ret = { on: false, value: '', touched: false, key: '', wxKey: '' };
  retToken++;
  $('date').value = date;
  $('time').value = time;
  setStop(null); // karttaki dönüş molasız hesaplanmıştı
  swapEnds();
  run();
}

function countUp(el, to, decimals) {
  if (reduceMotion()) { el.textContent = to.toFixed(decimals); return; }
  const start = performance.now(), dur = 900;
  const step = (now) => {
    const f = Math.min(1, (now - start) / dur);
    const e = 1 - Math.pow(1 - f, 3);
    el.textContent = (to * e).toFixed(decimals);
    if (f < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderArm() {
  const car = carById(state.carId);
  const score = armIndex(state.sim.points, car, simOpts());
  countUp($('armScore'), score, 1);
  const lvl = score < 0.5 ? 0 : score < 2 ? 1 : score < 4.5 ? 2 : score < 7.5 ? 3 : 4;
  $('armLabel').textContent = t(lvl === 3 && state.rhd ? 'arm.l3Rhd' : 'arm.l' + lvl);
  if (score >= 7.5) award('tan');
  $('armFoot').textContent = t(car.roof === 'soft' && state.roofOpen ? 'arm.footOpen' : state.rhd ? 'arm.footRhd' : 'arm.foot');
}

// ---------- Aile modu ----------
function defaultFamily() {
  const names = t('family.defaults');
  const prefs = ['any', 'shade', 'sun', 'shade', 'any', 'sun', 'any'];
  return names.map((n, i) => ({ name: n, pref: prefs[i] }));
}

function renderFamily() {
  if (!state.family) state.family = defaultFamily();
  if (state.family.length < 7) state.family = state.family.concat(defaultFamily().slice(state.family.length));
  const car = carById(state.carId);
  const list = $('familyList');
  list.innerHTML = '';
  const icons = { sun: 'ph-sun', shade: 'ph-cloud', any: 'ph-shuffle', baby: 'ph-baby' };
  const cycle = { any: 'shade', shade: 'sun', sun: car.seats > 2 ? 'baby' : 'any', baby: 'any' };
  state.family.slice(0, car.seats).forEach((p, i) => {
    if (p.pref === 'baby' && car.seats <= 2) p.pref = 'any'; // arka koltuk yok
    const li = document.createElement('li');
    li.innerHTML = `<span class="role">${t(i === 0 ? 'family.driver' : 'family.rider')}</span>
      <input type="text" maxlength="14" value="${escapeHtml(p.name)}" aria-label="${t('family.name')} ${i + 1}">
      ${i === 0 ? '<span></span>' : `<button type="button" class="pref" data-pref="${p.pref}"><i class="ph ${icons[p.pref]}"></i><span>${t('family.pref.' + p.pref)}</span></button>`}`;
    li.querySelector('input').addEventListener('input', (e) => { p.name = e.target.value; renderFamilyResult(); award('family'); });
    const btn = li.querySelector('.pref');
    if (btn) btn.addEventListener('click', () => {
      p.pref = cycle[p.pref];
      btn.dataset.pref = p.pref;
      btn.innerHTML = `<i class="ph ${icons[p.pref]}"></i><span>${t('family.pref.' + p.pref)}</span>`;
      renderFamilyResult();
    });
    list.appendChild(li);
  });
  renderFamilyResult();
}

function renderFamilyResult() {
  if (!state.sim || !state.family) return;
  const car = carById(state.carId);
  const { dose, totalMin } = seatStats();
  const people = state.family.slice(0, car.seats).map((p) => ({ ...p, name: p.name.trim() }));
  const assign = seatFamily(people, dose);
  const avg = (i) => (totalMin ? dose[i] / totalMin : 0);
  const withV = assign.map((a, i) => (a && a.name ? { ...a, v: avg(i) } : null));
  const notes = [];
  withV.forEach((a, i) => {
    if (!a) return;
    const vars = { name: escapeHtml(a.name), seat: escapeHtml(seatName(i, true)), pct: Math.round(avg(i) * 100) };
    let key = i === 0 ? 'family.n.driver' : `family.n.${a.pref}`;
    if (i === 3 && a.pref === 'any') key = 'family.n.middle';
    notes.push(`<li>${t(key, vars)}</li>`);
  });
  $('familyResult').innerHTML = familyCarSVG(car, withV, { aria: t('family.title') }, state.rhd) + `<ul class="family-notes">${notes.join('')}</ul>`;
}

function renderSweat() {
  const car = carById(state.carId);
  const show = !car.ac || (car.roof === 'soft' && state.roofOpen);
  $('sweatCard').hidden = !show;
  if (!show) return;
  const { liters, temp } = sweatLiters(state.sim.points, state.route.drive);
  countUp($('sweatL'), liters, 1);
  $('sweatText').textContent = `${t(car.ac ? 'sweat.mx5' : 'sweat.sahin')} ${temp == null ? t('sweat.noTemp') : t('sweat.temp', { t: Math.round(temp) })}`;
}

function renderFact() {
  const facts = t('facts');
  $('factText').textContent = facts[state.factIdx % facts.length];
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
