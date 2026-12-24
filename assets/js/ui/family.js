// Aile modu: kim nereye otursun?
import { carById } from '../cars.js';
import { t } from '../i18n.js';
import { familyCarSVG, escapeHtml } from '../render.js';
import { seatFamily } from '../sim.js';
import { $, state, seatName, award } from './core.js';
import { seatStats } from './results.js';

// ---------- Aile modu ----------
function defaultFamily() {
  const names = t('family.defaults');
  const prefs = ['any', 'shade', 'sun', 'shade', 'any', 'sun', 'any'];
  return names.map((n, i) => ({ name: n, pref: prefs[i] }));
}

export function renderFamily() {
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

export function renderFamilyResult() {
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
