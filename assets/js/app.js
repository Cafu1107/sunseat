import { carById } from './cars.js';
import { renderBadges } from './features.js';
import { t, setLang, getLang, applyI18n } from './i18n.js';
import { refreshHeatBase } from './render.js';
import { $, store, reduceMotion, state, sound, pad, toast, isDark, award } from './ui/core.js';
import { renderFamilyResult } from './ui/family.js';
import {
  showStop, removeStop, renderStopMinutes, saveCurrentRoute, renderPresets, renderCars, updateCustom, renderSwatches,
  setupAutocomplete, swapEnds,
} from './ui/form.js';
import { updateHash, readHash, shareCard, copyLink } from './ui/link.js';
import { map, setTiles, initMap, placeMarkers, picking, startPick, finishPick, locateMe, paintRoute } from './ui/map.js';
import { setMode, applyModeTexts } from './ui/mode.js';
import { runPark, showPark } from './ui/parking.js';
import { renderAll, drawStrips, setScrub, togglePlay, stopPlay, paintSound, renderFact } from './ui/results.js';
import { renderReturn, openReturn } from './ui/return.js';
import { refreshResults, run } from './ui/trip.js';

function applyTheme() {
  $('themeToggle').classList.toggle('is-dark', isDark());
  refreshHeatBase();
  if (map) setTiles();
  if (state.sim) { drawStrips(); paintRoute(); setScrub(state.idx); renderFamilyResult(); }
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
