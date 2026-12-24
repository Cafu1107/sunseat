// Ortak zemin: durum, tarayıcı kaydı, biçimlendirme, bildirim. Arayüz modüllerinin hepsi buradan alır.
import { unlock } from '../badges.js';
import { carById, colorById, setCustom, CUSTOM_DEFAULT } from '../cars.js';
import { renderBadges } from '../features.js';
import { t, locale } from '../i18n.js';
import { createSound } from '../sound.js';

export const $ = (id) => document.getElementById(id);
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* gizli sekme */ } },
};
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const SITE = 'cankaragoz11.github.io/sunseat';

function loadCustom() {
  try { return { ...CUSTOM_DEFAULT, ...JSON.parse(store.get('sunseat.custom') || '{}') }; } catch (e) { return { ...CUSTOM_DEFAULT }; }
}

export const state = {
  mode: 'trip',
  from: null,
  to: null,
  stop: null, stopMin: 30, stopPark: null,
  custom: setCustom(loadCustom()) && loadCustom(),
  carId: carById(store.get('sunseat.car') || 'egea').id,
  colorId: colorById(store.get('sunseat.color') || 'silver').id,
  tint: 0,
  roofOpen: true,
  shades: false,
  rhd: store.get('sunseat.rhd') === '1',
  parkHours: 3,
  park: null,
  rawRoutes: [], routes: [], routeIdx: 0, altDoses: null, breakMin: 0,
  route: null, routeKey: '', samples: null,
  weather: null, weatherKey: '',
  depart: null,
  sim: null, scan: null,
  mySeat: Number(store.get('sunseat.seat')) || 0,
  idx: 0,
  family: null,
  ret: { on: false, value: '', touched: false, key: '', wxKey: '' },
  factIdx: Math.floor(Math.random() * 7),
  playing: false,
  runToken: 0, // yeni hesap başlayınca eskisi kendini iptal eder
};
export const sound = createSound({ on: store.get('sunseat.sound') === '1' });

// ---------- Biçimlendirme ----------
export const fmtTime = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
export const fmtDate = (ms) => new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'long', weekday: 'short' });
export function fmtDur(sec) {
  const m = Math.round(sec / 60);
  const h = Math.floor(m / 60), mm = m % 60;
  return h ? `${h} ${t('dur.h')} ${mm} ${t('dur.m')}` : `${mm} ${t('dur.m')}`;
}
export const breakText = (m) => (m < 60 ? `${m} ${t('dur.m')}` : m % 60 ? fmtDur(m * 60) : `${m / 60} ${t('dur.h')}`);
export const fmtKm = (m) => (m >= 100000 ? Math.round(m / 1000) : (m / 1000).toFixed(1)) + ' km';
export const pad = (n) => String(n).padStart(2, '0');
export const seatName = (i, mid = false) => {
  const s = t('seat.' + state.sim.seatKeys[i]);
  return mid ? s.toLocaleLowerCase(locale()) : s;
};
export const simOpts = () => ({ tint: state.tint, roofOpen: state.roofOpen, rhd: state.rhd, shades: state.shades });
export const compass = (deg) => t('compass')[Math.round(deg / 45) % 8];

// ---------- Toast ----------
let toastTimer;
export function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// ---------- Tema ----------
export function isDark() {
  const th = document.documentElement.dataset.theme;
  return th ? th === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}

// ---------- Rozetler ----------
export function award(id) {
  if (!unlock(id)) return;
  const [name] = t('badge.' + id);
  setTimeout(() => { toast(t('badges.toast', { name })); sound.badge(); }, 400);
  renderBadges(id);
}

// ---------- Hesap ----------
export function showError(msg) { const el = $('formError'); el.textContent = msg; el.hidden = false; }
export function hideError() { $('formError').hidden = true; }

// ---------- Dönüş yolculuğu ----------
export const inputValue = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
