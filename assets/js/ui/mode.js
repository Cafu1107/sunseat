// Yolculuk / Park geçişi.
import { t } from '../i18n.js';
import { $, state, hideError } from './core.js';
import { goLabelText } from './form.js';
import { updateHash } from './link.js';
import { map, casing, heatLayer, carMarker, markers, finishPick, altLayer, clearParkMarker } from './map.js';
import { runPark } from './parking.js';
import { drawStrips, stopPlay } from './results.js';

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

export function applyModeTexts() {
  const park = state.mode === 'park';
  $('fromLabel').textContent = t(park ? 'form.parkFrom' : 'form.from');
  $('timeLabel').textContent = t(park ? 'form.parkTime' : 'form.time');
  $('goLabel').textContent = goLabelText();
  const eh = document.querySelector('#empty h2'), ep = document.querySelector('#empty p');
  eh.textContent = t(park ? 'empty.parkTitle' : 'empty.title');
  ep.textContent = t(park ? 'empty.parkBody' : 'empty.body');
  $('parkHoursOut').textContent = t('park.hoursOut', { h: state.parkHours });
}
