// Park modu: tek nokta, hangi yöne bakmalı?
import { carById, colorById } from '../cars.js';
import { renderPark } from '../features.js';
import { t } from '../i18n.js';
import { parkScan } from '../park.js';
import { fetchWeather } from '../weather.js';
import { $, reduceMotion, state, simOpts, award, showError, hideError } from './core.js';
import { autoWheelSide, resolvePlace, setLoading, crank } from './form.js';
import { updateHash } from './link.js';
import { map, setParkMarker } from './map.js';
import { stopPlay } from './results.js';

export async function runPark({ quiet = false } = {}) {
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

export function showPark(animate) {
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
