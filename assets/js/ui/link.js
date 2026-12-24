// Paylaşım: her ayarı taşıyan bağlantı ve resim kartı.
import { carById, colorById, setCustom } from '../cars.js';
import { t } from '../i18n.js';
import { makeShareCard } from '../share.js';
import { $, SITE, state, fmtTime, fmtDate, toast } from './core.js';
import { setStop } from './form.js';
import { seatStats } from './results.js';

// ---------- Paylaşım ----------
export function updateHash() {
  const park = state.mode === 'park';
  if (!state.from || (!park && !state.to)) return;
  const enc = (p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)},${encodeURIComponent(p.name)}`;
  const h = new URLSearchParams();
  if (park) h.set('m', 'park');
  h.set('f', enc(state.from));
  if (!park && state.to) h.set('t', enc(state.to));
  if (!park && state.stop) { h.set('v', enc(state.stop)); h.set('vm', String(state.stopMin)); }
  h.set('d', `${$('date').value}T${$('time').value}`);
  h.set('c', state.carId);
  if (state.carId === 'custom') {
    const c = state.custom;
    h.set('cu', [c.body, c.roof, c.privacy ? 1 : 0, c.ac === false ? 0 : 1, c.seats].join('.'));
  }
  if (state.colorId !== 'silver') h.set('col', state.colorId);
  if (state.tint) h.set('ti', String(state.tint));
  if (!state.roofOpen) h.set('r', '0');
  if (state.rhd) h.set('sd', 'r');
  if (state.shades) h.set('gs', '1');
  if (park) h.set('h', String(state.parkHours));
  else {
    if (state.mySeat) h.set('s', String(state.mySeat));
    if (state.routeIdx) h.set('ri', String(state.routeIdx));
    if (state.ret.on) h.set('rt', state.ret.value);
  }
  history.replaceState(null, '', '#' + decodeURIComponent(h.toString()));
}

// Dönüş: 'trip' | 'park' | false (otomatik hesap yapılacak mı?)
export function readHash() {
  if (!location.hash) return false;
  const h = new URLSearchParams(location.hash.slice(1));
  const dec = (v) => {
    if (!v) return null;
    const [lat, lng, ...name] = v.split(',');
    const p = { lat: Number(lat), lng: Number(lng), name: decodeURIComponent(name.join(',')) || `${lat}, ${lng}` };
    return Number.isFinite(p.lat) && Number.isFinite(p.lng) ? p : null;
  };
  const f = dec(h.get('f')), to = dec(h.get('t'));
  const d = h.get('d');
  if (d && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(d)) { $('date').value = d.slice(0, 10); $('time').value = d.slice(11); }
  if (h.get('cu')) {
    const [body, roof, pr, ac, seats] = h.get('cu').split('.');
    state.custom = { body, roof, privacy: pr === '1', ac: ac !== '0', seats: Number(seats) || 5 };
    setCustom(state.custom);
  }
  if (h.get('c')) state.carId = carById(h.get('c')).id;
  if (h.get('col')) state.colorId = colorById(h.get('col')).id;
  if (h.get('ti')) state.tint = Math.max(0, Math.min(80, Number(h.get('ti')) || 0));
  if (h.get('r') === '0') state.roofOpen = false;
  state.rhd = h.get('sd') === 'r';
  state.shades = h.get('gs') === '1';
  if (h.get('s')) state.mySeat = Number(h.get('s')) || 0;
  if (h.get('ri')) state.pendingRouteIdx = Math.max(0, Math.min(2, Number(h.get('ri')) || 0));
  if (h.get('h')) state.parkHours = Math.max(1, Math.min(10, Number(h.get('h')) || 3));
  const rt = h.get('rt');
  if (rt && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(rt)) Object.assign(state.ret, { on: true, touched: true, value: rt });
  const park = h.get('m') === 'park';
  setStop(park ? null : dec(h.get('v')), Number(h.get('vm')));
  if (f) { state.from = f; $('from').value = f.name; }
  if (to) { state.to = to; $('to').value = to.name; }
  if (park) return f ? 'park' : false;
  return f && to ? 'trip' : false;
}

export async function shareCard() {
  if (!state.sim) return;
  const { dose, totalMin } = seatStats();
  const blob = await makeShareCard({
    question: t('share.cardTitle'),
    title: `${state.from.name.split(',')[0]} → ${state.to.name.split(',')[0]}`,
    sub: `${fmtDate(state.depart)} ${fmtTime(state.depart)}  ${carById(state.carId).name}`,
    seats: state.sim.seatKeys.map((k, i) => ({ name: t('seat.' + k), dose: dose[i], avg: totalMin ? dose[i] / totalMin : 0 })),
    minLabel: t('dur.m'),
    verdict: state.verdictPlain,
    url: SITE,
  });
  if (!blob) return;
  const file = new File([blob], 'sunseat.png', { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Sunseat', text: location.href }); return; } catch (e) { /* indirmeye düş */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'sunseat.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(t('share.saved'));
}

export async function copyLink() {
  try { await navigator.clipboard.writeText(location.href); }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = location.href; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (err) { /* yok */ }
    ta.remove();
  }
  toast(t('share.copied'));
}
