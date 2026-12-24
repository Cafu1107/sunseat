// Form: mola, kayıtlı ve hazır rotalar, araba ve renk seçimi, adres arama.
import { CARS, carById, COLORS, colorById, BODY_KEYS, setCustom, drivesOnLeft } from '../cars.js';
import { t, getLang } from '../i18n.js';
import { silhouetteSVG, escapeHtml } from '../render.js';
import { searchPlaces } from '../route.js';
import { $, store, reduceMotion, state, breakText, toast, award } from './core.js';
import { map, placeText, placeMarkers, setPoint, recentPlaces, picking, startPick, finishPick, locateMe } from './map.js';
import { setMode } from './mode.js';
import { refreshResults, run } from './trip.js';

// ---------- Mola ----------
const STOP_MINUTES = [15, 30, 45, 60, 90, 120];
export function showStop(on) {
  $('stopField').hidden = !on;
  $('stopAdd').hidden = on;
}
// Molayı kurar ya da (null ile) kaldırır. İşaretleri ve hesabı çağıran günceller.
export function setStop(place, minutes) {
  state.stop = place ? { ...place } : null;
  $('stop').value = place ? placeText(place) : '';
  if (STOP_MINUTES.includes(minutes)) state.stopMin = minutes;
  $('stopMin').value = String(state.stopMin);
  showStop(!!place);
}
export function removeStop() {
  if (picking === 'stop') finishPick(false);
  setStop(null);
  placeMarkers();
  if (state.sim && state.from && state.to) run();
  $('stopAdd').focus();
}
export function renderStopMinutes() {
  $('stopMin').innerHTML = STOP_MINUTES.map((m) => `<option value="${m}">${breakText(m)}</option>`).join('');
  $('stopMin').value = String(state.stopMin);
}

// ---------- Form: hazır rotalar, arabalar ----------
// Kayıtlı rotalar (bu tarayıcıda).
function savedRoutes() {
  try { return JSON.parse(store.get('sunseat.saved') || '[]'); } catch (e) { return []; }
}
export function saveCurrentRoute() {
  if (!state.from || !state.to) return;
  const slim = (p) => ({ name: p.name, cc: p.cc || '', lat: p.lat, lng: p.lng });
  const stopName = (s) => (s ? s.name : '');
  const list = savedRoutes().filter((s) => !(s.from.name === state.from.name && s.to.name === state.to.name
    && stopName(s.stop) === stopName(state.stop) && s.time === $('time').value));
  list.unshift({
    from: slim(state.from),
    to: slim(state.to),
    ...(state.stop ? { stop: slim(state.stop), stopMin: state.stopMin } : {}),
    time: $('time').value, carId: state.carId,
  });
  store.set('sunseat.saved', JSON.stringify(list.slice(0, 8)));
  renderPresets();
  toast(t('saved.toast'));
}

export function renderPresets() {
  const box = $('presets');
  box.innerHTML = '';
  savedRoutes().forEach((s, idx) => {
    const wrap = document.createElement('span');
    wrap.className = 'chip chip-saved';
    const go = document.createElement('button');
    go.type = 'button';
    const names = [s.from, s.stop, s.to].filter(Boolean).map((p) => escapeHtml(p.name.split(',')[0]));
    go.innerHTML = `<i class="ph-fill ph-star"></i> ${names.join(' → ')} <small>${escapeHtml(s.time || '')}</small>`;
    go.addEventListener('click', () => {
      state.from = { ...s.from }; state.to = { ...s.to };
      $('from').value = s.from.name; $('to').value = s.to.name;
      setStop(s.stop || null, s.stopMin);
      if (s.time) $('time').value = s.time;
      if (s.carId && s.carId !== state.carId) { state.carId = carById(s.carId).id; renderCars(); }
      if (state.mode !== 'trip') setMode('trip');
      placeMarkers();
      run();
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'chip-x';
    del.setAttribute('aria-label', t('saved.remove'));
    del.innerHTML = '<i class="ph ph-x"></i>';
    del.addEventListener('click', () => {
      const list = savedRoutes();
      list.splice(idx, 1);
      store.set('sunseat.saved', JSON.stringify(list));
      renderPresets();
      toast(t('saved.removed'));
    });
    wrap.append(go, del);
    box.appendChild(wrap);
  });
  t('presets').forEach((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = p.label;
    b.addEventListener('click', () => {
      state.from = { ...p.from, cc: 'TR' };
      state.to = { ...p.to, cc: 'TR' };
      $('from').value = p.from.name;
      $('to').value = p.to.name;
      setStop(null);
      placeMarkers();
      run();
    });
    box.appendChild(b);
  });
}

export function renderCars() {
  const rail = $('carRail');
  rail.innerHTML = '';
  CARS.forEach((c) => {
    const lab = document.createElement('label');
    lab.className = 'car-card';
    lab.innerHTML = `<input type="radio" name="car" value="${c.id}" ${c.id === state.carId ? 'checked' : ''}>
      ${silhouetteSVG(c)}<b>${c.name}</b><small>${c.tag[getLang()]}</small>
      ${c.legend ? `<span class="badge">${getLang() === 'tr' ? 'EFSANE' : 'LEGEND'}</span>` : ''}`;
    lab.querySelector('input').addEventListener('change', () => selectCar(c.id));
    rail.appendChild(lab);
  });
  // Kendi araban
  const cu = carById('custom');
  const lab = document.createElement('label');
  lab.className = 'car-card is-custom';
  lab.innerHTML = `<input type="radio" name="car" value="custom" ${state.carId === 'custom' ? 'checked' : ''}>
    ${silhouetteSVG(cu)}<b>${t('custom.name')}</b><small>${cu.tag[getLang()]}</small><i class="ph ph-wrench cs-plus"></i>`;
  lab.querySelector('input').addEventListener('change', () => selectCar('custom'));
  rail.appendChild(lab);
  const sel = rail.querySelector('input:checked');
  // Sadece rayı yatay kaydır; scrollIntoView paneli dikeyde de kaydırıyordu.
  if (sel) requestAnimationFrame(() => { rail.scrollLeft = sel.closest('.car-card').offsetLeft - rail.offsetLeft - 2; });
  updateCarUI();
}

function updateCarUI() {
  const car = carById(state.carId);
  $('carNote').textContent = car.note[getLang()];
  const sw = $('roofSwitch');
  if (car.roof === 'pano' || car.roof === 'soft') {
    sw.hidden = false;
    $('roofLabel').textContent = t(car.roof === 'pano' ? 'roof.pano' : 'roof.soft');
    $('roofOpen').checked = state.roofOpen;
  } else sw.hidden = true;
  $('shadesSwitch').hidden = car.seats <= 2;
  if (!$('goBtn').classList.contains('loading')) $('goLabel').textContent = goLabelText();
  $('builder').hidden = state.carId !== 'custom';
  if (state.carId === 'custom') renderBuilder();
}

export function goLabelText() {
  if (state.mode === 'park') return t('form.parkGo');
  return t(carById(state.carId).ac ? 'form.go' : 'form.goChoke');
}

// Direksiyon tarafı: kullanıcı elle seçmediyse çıkış noktasının ülkesine göre ayarlanır.
function setWheelSide(rhd) {
  state.rhd = rhd;
  $('rhd').checked = rhd;
}
export function autoWheelSide() {
  if (store.get('sunseat.rhd') != null || !state.from || !state.from.cc) return;
  const rhd = drivesOnLeft(state.from.cc);
  if (rhd === state.rhd) return;
  setWheelSide(rhd);
  if (rhd) toast(t('rhd.auto'));
}

function selectCar(id) {
  state.carId = id;
  store.set('sunseat.car', id);
  updateCarUI();
  if (id === 'sahin') award('sahin');
  refreshResults();
}

// ---------- Kendi arabanı tarif et ----------
function renderBuilder() {
  const c = state.custom;
  const seg = (box, items, cur, onPick, disabled = () => false) => {
    box.innerHTML = '';
    items.forEach(([val, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(val) === String(cur) ? 'true' : 'false');
      b.textContent = label;
      b.disabled = disabled(val);
      b.addEventListener('click', () => onPick(val));
      box.appendChild(b);
    });
  };
  const bodies = BODY_KEYS.filter((k) => k !== 'retro');
  seg($('bBody'), bodies.map((k) => [k, t('body.' + k)]), c.body, (v) => updateCustom({ body: v, seats: v === 'roadster' ? 2 : c.seats === 2 ? 5 : c.seats, roof: v === 'roadster' ? 'soft' : c.roof }));
  seg($('bRoof'), [['metal', t('roofType.metal')], ['pano', t('roofType.pano')], ['glass', t('roofType.glass')], ['soft', t('roofType.soft')]], c.roof, (v) => updateCustom({ roof: v }));
  seg($('bSeats'), [[2, '2'], [5, '5'], [7, '7']], c.body === 'roadster' ? 2 : c.seats, (v) => updateCustom({ seats: v }), (v) => c.body === 'roadster' && v !== 2);
  $('bPrivacy').checked = !!c.privacy;
  $('bAc').checked = c.ac !== false;
}

export function updateCustom(patch) {
  state.custom = { ...state.custom, ...patch };
  store.set('sunseat.custom', JSON.stringify(state.custom));
  setCustom(state.custom);
  award('engineer');
  // Siluet ve not güncellensin.
  const card = document.querySelector('.car-card.is-custom');
  if (card) {
    const svg = card.querySelector('svg');
    const tmp = document.createElement('div');
    tmp.innerHTML = silhouetteSVG(carById('custom'));
    svg.replaceWith(tmp.firstElementChild);
  }
  updateCarUI();
  refreshResults();
}

// ---------- Renk ----------
export function renderSwatches() {
  const box = $('swatches');
  box.innerHTML = '';
  COLORS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', c.id === state.colorId ? 'true' : 'false');
    b.setAttribute('aria-label', c.name[getLang()]);
    b.title = c.name[getLang()];
    b.style.setProperty('--c', c.hex);
    b.addEventListener('click', () => {
      state.colorId = c.id;
      store.set('sunseat.color', c.id);
      box.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-checked', x === b ? 'true' : 'false'));
      $('colorOut').textContent = c.name[getLang()];
      award('painter');
      refreshResults();
    });
    box.appendChild(b);
  });
  $('colorOut').textContent = colorById(state.colorId).name[getLang()];
}

// ---------- Otomatik tamamlama ----------
const KIND_ICON = {
  city: 'ph-buildings', village: 'ph-house-line', area: 'ph-map-trifold', region: 'ph-globe-hemisphere-east',
  street: 'ph-road-horizon', house: 'ph-house', poi: 'ph-map-pin', recent: 'ph-clock-counter-clockwise',
  coord: 'ph-crosshair', gps: 'ph-navigation-arrow', map: 'ph-crosshair-simple',
};
const KIND_ZOOM = { city: 12, region: 8, area: 14, village: 14, street: 16, house: 18, poi: 17, recent: 16, coord: 17 };
const COORD_RE = /^\s*(-?\d{1,2}(?:[.]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.]\d+)?)\s*$/;

// Haritanın baktığı yere hafif öncelik ver (yakınlaştırılmışsa).
function searchBias() {
  if (!map || map.getZoom() < 9) return null;
  const c = map.getCenter();
  return { lat: c.lat, lng: c.lng, zoom: map.getZoom() };
}

export function setupAutocomplete(which) {
  const input = $(which), list = $(which + 'Suggest');
  let timer, ctrl, rows = [], active = -1;

  const close = () => { list.innerHTML = ''; rows = []; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const choose = (i) => {
    const r = rows.filter((x) => x.act)[i];
    if (!r) return;
    close();
    r.act();
  };
  // rows: { head } | { info } | { icon, name, detail, act }
  const paint = () => {
    list.innerHTML = '';
    let k = 0;
    rows.forEach((r) => {
      const li = document.createElement('li');
      if (r.sep) { li.className = 's-sep'; li.setAttribute('role', 'presentation'); }
      else if (r.head) { li.className = 's-head'; li.textContent = r.head; li.setAttribute('role', 'presentation'); }
      else if (r.info) { li.className = 's-info'; li.textContent = r.info; li.setAttribute('role', 'presentation'); }
      else {
        const idx = k++;
        li.id = `${which}-opt-${idx}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', idx === active ? 'true' : 'false');
        if (r.action) li.classList.add('s-action');
        li.innerHTML = `<i class="ph ${KIND_ICON[r.icon] || 'ph-map-pin'}"></i><b>${escapeHtml(r.name)}</b>${r.detail ? `<small>${escapeHtml(r.detail)}</small>` : ''}`;
        li.addEventListener('mousedown', (ev) => { ev.preventDefault(); choose(idx); });
      }
      list.appendChild(li);
    });
    input.setAttribute('aria-expanded', rows.length ? 'true' : 'false');
    if (active >= 0) input.setAttribute('aria-activedescendant', `${which}-opt-${active}`);
    else input.removeAttribute('aria-activedescendant');
    const sel = list.querySelector('[aria-selected="true"]');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  };
  const placeRow = (p, icon) => ({
    icon, name: p.name, detail: p.detail,
    act: () => setPoint(which, p, { zoom: KIND_ZOOM[p.kind || icon] || 15 }),
  });
  const actionRows = () => {
    const out = [];
    if (which === 'from') out.push({ icon: 'gps', name: t('ac.gps'), action: true, act: () => locateMe(which, document.querySelector(`[data-gps="${which}"]`)) });
    out.push({ icon: 'map', name: t('ac.map'), action: true, act: () => startPick(which) });
    return out;
  };
  // Boş kutuya odaklanınca: konumum, haritadan seç, son kullanılanlar.
  const showStart = () => {
    const recent = recentPlaces();
    rows = [...actionRows()];
    if (recent.length) rows.push({ head: t('ac.recent') }, ...recent.map((p) => placeRow(p, 'recent')));
    active = -1;
    paint();
  };

  input.addEventListener('focus', () => { if (!input.value.trim()) showStart(); });
  input.addEventListener('input', () => {
    state[which] = null;
    clearTimeout(timer);
    if (ctrl) ctrl.abort();
    const q = input.value.trim();
    if (!q) { showStart(); return; }
    const m = q.match(COORD_RE);
    if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) {
      rows = [{ icon: 'coord', name: `${(+m[1]).toFixed(5)}, ${(+m[2]).toFixed(5)}`, detail: t('ac.coord'), act: () => setPoint(which, { lat: +m[1], lng: +m[2] }, { zoom: 17 }) }];
      active = 0;
      paint();
      return;
    }
    if (q.length < 2) { close(); return; }
    rows = [{ info: t('ac.loading') }];
    active = -1;
    paint();
    timer = setTimeout(async () => {
      ctrl = new AbortController();
      try {
        const items = await searchPlaces(q, getLang(), ctrl.signal, searchBias());
        rows = items.length ? items.map((p) => placeRow(p, p.kind)) : [{ info: t('ac.none') }];
        rows.push({ sep: true }, ...actionRows());
        active = items.length ? 0 : -1;
        paint();
      } catch (e) { if (e.name !== 'AbortError') { rows = [{ info: t('err.net') }]; paint(); } }
    }, 250);
  });
  input.addEventListener('keydown', (e) => {
    const n = rows.filter((x) => x.act).length;
    if (!n) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % n; paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + n) % n; paint(); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
}

export async function resolvePlace(which) {
  if (state[which]) return state[which];
  const q = $(which).value.trim();
  if (!q) return null;
  const m = q.match(COORD_RE);
  if (m) { await setPoint(which, { lat: +m[1], lng: +m[2] }, { fly: false, rerun: false }); return state[which]; }
  const res = await searchPlaces(q, getLang(), undefined, searchBias());
  if (!res.length) throw Object.assign(new Error('nf'), { code: 'notFound', q });
  const p = res[0];
  state[which] = { name: p.name, detail: p.detail, cc: p.cc, lat: p.lat, lng: p.lng };
  $(which).value = placeText(state[which]);
  placeMarkers();
  return state[which];
}

export function setLoading(on, key) {
  $('mapLoading').hidden = !on;
  if (key) $('loadingText').textContent = t(key);
  const btn = $('goBtn');
  if (on) {
    btn.classList.add('loading');
    $('goLabel').textContent = t('form.going');
  } else {
    btn.classList.remove('loading', 'turning', 'choke');
    $('goLabel').textContent = goLabelText();
  }
}

export function crank() {
  const btn = $('goBtn');
  const car = carById(state.carId);
  btn.classList.remove('turning', 'choke');
  void btn.offsetWidth;
  if (!car.ac && !reduceMotion()) {
    btn.classList.add('choke');
    setTimeout(() => btn.classList.add('turning'), 700);
  } else btn.classList.add('turning');
}

export function swapEnds() {
  [state.from, state.to] = [state.to, state.from];
  [$('from').value, $('to').value] = [$('to').value, $('from').value];
  placeMarkers();
}
