// Dönüş yolculuğu kartı.
import { run } from '../app.js';
import { carById } from '../cars.js';
import { t, getLang } from '../i18n.js';
import { heat, heatInk, escapeHtml } from '../render.js';
import { fetchRoutes, sampleRoute } from '../route.js';
import { simulate, findGlare, compareTrips } from '../sim.js';
import { fetchWeather } from '../weather.js';
import { $, state, fmtTime, fmtDate, seatName, simOpts, inputValue } from './core.js';
import { setStop, swapEnds } from './form.js';

// Varsayılan dönüş: aynı gün 18:00; yetişmiyorsa ertesi gün, gidişle aynı saatte.
function defaultReturn() {
  const arrive = state.depart + state.route.duration * 1000;
  const evening = new Date(state.depart).setHours(18, 0, 0, 0);
  if (evening >= arrive + 36e5) return evening;
  const next = new Date(state.depart);
  do next.setDate(next.getDate() + 1); while (next.getTime() < arrive + 36e5);
  return next.getTime();
}

export function renderReturn() {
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
export function openReturn() {
  const [date, time] = state.ret.value.split('T');
  state.ret = { on: false, value: '', touched: false, key: '', wxKey: '' };
  retToken++;
  $('date').value = date;
  $('time').value = time;
  setStop(null); // karttaki dönüş molasız hesaplanmıştı
  swapEnds();
  run();
}
