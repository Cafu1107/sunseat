// Harita: işaretler, haritadan yer seçme, rota çizimi.
import { colorById } from '../cars.js';
import { t, getLang } from '../i18n.js';
import { heat } from '../render.js';
import { atTime, reversePlace } from '../route.js';
import { $, store, reduceMotion, state, seatName, toast, isDark } from './core.js';
import { showStop, autoWheelSide } from './form.js';
import { setScrub, stopPlay } from './results.js';
import { run, selectRoute } from './trip.js';

export let map, tileLayer, casing, heatLayer, carMarker;
export const markers = { from: null, to: null, stop: null };
// OSM karoları. Koyu mod, karo katmanına CSS filtresiyle yapılır (rota katmanı etkilenmez).
export function setTiles() {
  $('map').classList.toggle('map-dark', isDark());
  if (tileLayer) return;
  tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
}

// ---------- Harita ----------
export function initMap() {
  map = L.map('map', { zoomControl: true, scrollWheelZoom: false, worldCopyJump: true }).setView([40.2, 31.5], 6);
  setTiles();
  map.on('focus', () => map.scrollWheelZoom.enable());
  map.on('blur', () => map.scrollWheelZoom.disable());
  map.on('click', onMapClick);
}

// Üç nokta: çıkış, varış ve isteğe bağlı mola.
const POINTS = {
  from: { mark: 'A', cls: 'a', title: 'pick.titleFrom', set: 'pick.setFrom' },
  to: { mark: 'B', cls: 'b', title: 'pick.titleTo', set: 'pick.setTo' },
  stop: { mark: '<i class="ph-fill ph-coffee"></i>', cls: 'm', title: 'pick.titleStop', set: 'pick.setStop' },
};
const pinHtml = (which) => `<span class="mk-pin mk-${POINTS[which].cls}">${POINTS[which].mark}</span>`;
const pinIcon = (which) => L.divIcon({ className: '', html: pinHtml(which), iconSize: [30, 30], iconAnchor: [3, 30] });

export const placeText = (p) => (p.detail ? `${p.name}, ${p.detail.split(',')[0]}` : p.name);

// focus: bu noktaya yakınlaş (rota yokken). zoom: yakınlaşma seviyesi.
export function placeMarkers(focus, zoom = 15) {
  const upd = (which) => {
    const p = state[which], marker = markers[which];
    if (!p) { if (marker) map.removeLayer(marker); return null; }
    if (marker) { marker.setLatLng([p.lat, p.lng]); return marker; }
    const m = L.marker([p.lat, p.lng], { icon: pinIcon(which), draggable: true, keyboard: false, zIndexOffset: 500 }).addTo(map);
    m.on('dragend', () => {
      const ll = m.getLatLng();
      setPoint(which, { lat: ll.lat, lng: ll.lng }, { fly: false });
    });
    return m;
  };
  markers.from = upd('from');
  if (state.mode !== 'park') { markers.to = upd('to'); markers.stop = upd('stop'); }
  if (state.sim) return;
  if (state.from && state.to && !focus) {
    map.fitBounds([[state.from.lat, state.from.lng], [state.to.lat, state.to.lng]], { padding: [60, 60], maxZoom: 13 });
  } else if (focus && state[focus]) {
    const p = state[focus];
    map.flyTo([p.lat, p.lng], zoom, { duration: reduceMotion() ? 0 : 0.8 });
  }
}

// Bir noktayı A ya da B yapar. İsim yoksa adresini sonradan bulur.
let dragTipShown = false;
export async function setPoint(which, place, { fly = true, zoom = 15, remember = true, rerun = true } = {}) {
  const p = { name: place.name || `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`, detail: place.detail || '', cc: place.cc || '', lat: place.lat, lng: place.lng };
  state[which] = p;
  $(which).value = placeText(p);
  placeMarkers(fly ? which : null, zoom);
  if (!dragTipShown && !state.sim) {
    dragTipShown = true;
    setTimeout(() => toast(t('pick.dragTip')), 900);
  }
  if (!place.name) {
    const r = await reversePlace(p.lat, p.lng, getLang());
    if (state[which] !== p) return;
    p.name = r.name; p.detail = r.detail; p.cc = r.cc || '';
    $(which).value = placeText(p);
  }
  if (which === 'from') autoWheelSide();
  if (remember) rememberPlace(p);
  if (rerun && (state.mode === 'park' ? state.park : state.sim && state.from && state.to)) run();
}

// Son kullanılan yerler (sadece bu tarayıcıda).
export function recentPlaces() {
  try { return JSON.parse(store.get('sunseat.recent') || '[]').slice(0, 5); } catch (e) { return []; }
}
function rememberPlace(p) {
  if (!p.name || /^-?\d+\.\d+, -?\d+\.\d+$/.test(p.name)) return;
  const list = recentPlaces().filter((x) => Math.abs(x.lat - p.lat) > 1e-4 || Math.abs(x.lng - p.lng) > 1e-4);
  list.unshift({ name: p.name, detail: p.detail || '', cc: p.cc || '', lat: p.lat, lng: p.lng });
  store.set('sunseat.recent', JSON.stringify(list.slice(0, 5)));
}

// Haritaya dokununca: "Buradan çık / Buraya git".
function onMapClick(e) {
  if (picking) return;
  const { lat, lng } = e.latlng;
  const div = document.createElement('div');
  div.className = 'pick-pop';
  // Mola, ancak iki uç belliyse anlamlı.
  const choices = state.mode !== 'park' && state.from && state.to ? ['from', 'stop', 'to'] : ['from', 'to'];
  div.innerHTML = `<small>${lat.toFixed(5)}, ${lng.toFixed(5)}</small>`
    + choices.map((w) => `<button type="button" data-w="${w}">${pinHtml(w)}${t(POINTS[w].set)}</button>`).join('');
  const pop = L.popup({ closeButton: false, className: 'sun-pop', offset: [0, -2], autoPanPadding: [20, 20] })
    .setLatLng(e.latlng).setContent(div).openOn(map);
  div.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    map.closePopup(pop);
    if (b.dataset.w === 'stop') showStop(true);
    setPoint(b.dataset.w, { lat, lng }, { fly: false });
  }));
}

// ---------- Haritadan tam nokta seçme ----------
export let picking = null, pickTimer, pickSeq = 0, pickResolved = null;
export function startPick(which) {
  if (picking) finishPick(false);
  stopPlay();
  picking = which;
  map.closePopup();
  const own = state[which], other = state[which === 'from' ? 'to' : 'from'];
  if (own) map.setView([own.lat, own.lng], Math.max(map.getZoom(), 16));
  else if (which === 'stop' && state.sim) map.setView(atTime(state.route, state.route.duration / 2).pos, Math.max(map.getZoom(), 11));
  else if (other && !state.sim) map.setView([other.lat, other.lng], Math.max(map.getZoom(), 12));
  else if (map.getZoom() < 11) map.setZoom(11);
  const marker = markers[which];
  if (marker) marker.setOpacity(0);

  const pin = $('pickerPin');
  pin.classList.toggle('is-b', which === 'to');
  pin.classList.toggle('is-m', which === 'stop');
  pin.querySelector('b').innerHTML = POINTS[which].mark;
  $('pickerTitle').textContent = t(POINTS[which].title);
  $('picker').hidden = false;
  document.querySelector('.map-wrap').classList.add('is-picking');
  document.querySelectorAll(`[data-pick="${which}"]`).forEach((b) => b.classList.add('active'));
  setTimeout(() => map.invalidateSize(), 50);
  map.on('movestart', onPickMoveStart);
  map.on('moveend', onPickMoveEnd);
  onPickMoveEnd();
  const wrap = document.querySelector('.map-wrap');
  const r = wrap.getBoundingClientRect();
  if (r.top < 60 || r.bottom > window.innerHeight) wrap.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
  $('pickerOk').focus({ preventScroll: true });
}
function onPickMoveStart() { $('picker').classList.add('lifting'); }
function onPickMoveEnd() {
  $('picker').classList.remove('lifting');
  const c = map.getCenter();
  $('pickerCoord').textContent = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
  $('pickerAddr').textContent = t('pick.looking');
  pickResolved = null;
  clearTimeout(pickTimer);
  const seq = ++pickSeq;
  pickTimer = setTimeout(async () => {
    const r = await reversePlace(c.lat, c.lng, getLang());
    if (seq !== pickSeq) return;
    pickResolved = { ...r, lat: c.lat, lng: c.lng };
    $('pickerAddr').textContent = placeText(r);
  }, 350);
}
export function finishPick(ok) {
  if (!picking) return;
  const which = picking;
  picking = null;
  clearTimeout(pickTimer);
  map.off('movestart', onPickMoveStart);
  map.off('moveend', onPickMoveEnd);
  $('picker').hidden = true;
  document.querySelector('.map-wrap').classList.remove('is-picking');
  document.querySelectorAll('[data-pick]').forEach((b) => b.classList.remove('active'));
  setTimeout(() => map.invalidateSize(), 50);
  const marker = markers[which];
  if (marker) marker.setOpacity(1);
  if (!ok) return;
  const c = map.getCenter();
  const same = pickResolved && Math.abs(pickResolved.lat - c.lat) < 1e-7 && Math.abs(pickResolved.lng - c.lng) < 1e-7;
  setPoint(which, same ? pickResolved : { lat: c.lat, lng: c.lng }, { fly: false });
}

// ---------- Konumum ----------
export function locateMe(which, btn) {
  if (!navigator.geolocation) { toast(t('gps.unsupported')); return; }
  if (btn) btn.classList.add('busy');
  navigator.geolocation.getCurrentPosition((pos) => {
    if (btn) btn.classList.remove('busy');
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    setPoint(which, { lat, lng }, { zoom: 16 });
    toast(t('gps.ok', { acc: Math.round(accuracy) }));
  }, (err) => {
    if (btn) btn.classList.remove('busy');
    toast(t(err.code === 1 ? 'gps.denied' : 'gps.fail'));
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
}

function carIcon() {
  return L.divIcon({
    className: '',
    iconSize: [64, 64], iconAnchor: [32, 32],
    html: `<div class="car-marker"><div class="cm-sun"><i></i></div><div class="cm-car">
      <svg viewBox="0 0 24 38"><rect x="2" y="1" width="20" height="36" rx="7" fill="#15181b" stroke="#fff" stroke-width="2"/>
      <rect x="5" y="8" width="14" height="6" rx="2" fill="#f5b800"/><rect x="5" y="27" width="14" height="4" rx="1.5" fill="#9aa3ab"/></svg></div></div>`,
  });
}

// Seçili olmayan güzergahlar: ince, kesik çizgi. Tıklayınca o güzergaha geçilir.
export let altLayer;
function drawAltLines() {
  if (altLayer) map.removeLayer(altLayer);
  altLayer = L.layerGroup();
  state.routes.forEach((r, i) => {
    if (i === state.routeIdx) return;
    const line = L.polyline(r.route.coords, { color: isDark() ? '#9aa3ab' : '#5f6870', weight: 5, opacity: 0.55, dashArray: '2 9', lineCap: 'round' });
    line.on('click', () => selectRoute(i));
    line.on('mouseover', () => line.setStyle({ opacity: 0.95 }));
    line.on('mouseout', () => line.setStyle({ opacity: 0.55 }));
    line.altIndex = i;
    altLayer.addLayer(line);
  });
  altLayer.addTo(map);
}
export function highlightAlt(i, on) {
  if (!altLayer) return;
  altLayer.eachLayer((l) => { if (l.altIndex === i) l.setStyle({ opacity: on ? 0.95 : 0.55, weight: on ? 7 : 5 }); });
}

export function drawRouteOnMap(fit) {
  drawAltLines();
  if (casing) map.removeLayer(casing);
  casing = L.polyline(state.route.coords, { color: isDark() ? '#000' : '#2b3035', weight: 11, opacity: 0.85, interactive: false }).addTo(map);
  paintRoute();
  if (!carMarker) carMarker = L.marker(state.route.coords[0], { icon: carIcon(), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
  Object.values(markers).forEach((m) => m && m.setZIndexOffset(500));
  if (fit) {
    const b = casing.getBounds();
    if (altLayer) altLayer.eachLayer((l) => b.extend(l.getBounds()));
    map.fitBounds(b, { padding: [40, 40] });
  }
}

export function paintRoute() {
  if (!state.sim || !casing) return;
  casing.setStyle({ color: isDark() ? '#000' : '#2b3035' });
  if (heatLayer) map.removeLayer(heatLayer);
  heatLayer = L.layerGroup();
  const pts = state.sim.points;
  for (let i = 0; i < pts.length - 1; i++) {
    if (pts[i].parked) continue;
    const seg = L.polyline([[pts[i].lat, pts[i].lng], [pts[i + 1].lat, pts[i + 1].lng]], {
      color: heat(pts[i].seats[state.mySeat] || 0), weight: 6, opacity: 1, lineCap: 'round',
    });
    seg.on('mouseover click', () => { stopPlay(); setScrub(i); });
    heatLayer.addLayer(seg);
  }
  heatLayer.addTo(map);
  $('legendSeat').textContent = seatName(state.mySeat);
  $('mapLegend').hidden = false;
}

// ---------- Park modu ----------
let parkMarker;

// Araba işaretini seçili renge boya; açık renklerde koyu kenar.
export function paintMarker(el) {
  const c = colorById(state.colorId);
  const r = el.querySelector('.cm-car rect');
  r.setAttribute('fill', c.hex);
  r.setAttribute('stroke', c.abs < 0.5 ? '#15181b' : '#fff');
}

export function setParkMarker(at, heading) {
  if (!parkMarker) {
    parkMarker = L.marker([at.lat, at.lng], { icon: carIcon(), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
  } else parkMarker.setLatLng([at.lat, at.lng]);
  const el = parkMarker.getElement();
  if (!el) return;
  el.querySelector('.cm-car').style.transform = `rotate(${heading}deg)`;
  paintMarker(el);
  el.querySelector('.cm-sun').style.display = 'none';
}

export function clearParkMarker() {
  if (parkMarker) map.removeLayer(parkMarker);
  parkMarker = null;
}
