// Sonuç ekranı: hüküm, koltuk şeritleri, zaman kaydırıcısı ve küçük kartlar.
import { carById, colorById } from '../cars.js';
import { renderCabin, moveCabinMarker, renderTan, renderSeason, renderBadges, dirName } from '../features.js';
import { t, getLang } from '../i18n.js';
import { buildCarView, drawStrip, escapeHtml, skyAt } from '../render.js';
import { findGlare, findTwilight, armIndex, sweatLiters, departureScan, sunSide, compareTrips } from '../sim.js';
import { $, store, reduceMotion, state, sound, fmtTime, fmtDur, breakText, fmtKm, pad, seatName, simOpts, compass, award } from './core.js';
import { renderFamily } from './family.js';
import { updateHash } from './link.js';
import { carMarker, highlightAlt, paintRoute, paintMarker } from './map.js';
import { renderReturn } from './return.js';
import { run, computeAlts, selectRoute } from './trip.js';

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

// ---------- Sonuçlar ----------
let carView;
export function renderAll(animate) {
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
  else park = t(pct >= 99 ? 'stop.parkNone' : 'stop.park', { dir: escapeHtml(dirName(best.heading)), pct });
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

export function drawStrips() {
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
export function togglePlay() {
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

export function paintSound() {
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

function renderSweat() {
  const car = carById(state.carId);
  const show = !car.ac || (car.roof === 'soft' && state.roofOpen);
  $('sweatCard').hidden = !show;
  if (!show) return;
  const { liters, temp } = sweatLiters(state.sim.points, state.route.drive);
  countUp($('sweatL'), liters, 1);
  $('sweatText').textContent = `${t(car.ac ? 'sweat.mx5' : 'sweat.sahin')} ${temp == null ? t('sweat.noTemp') : t('sweat.temp', { t: Math.round(temp) })}`;
}

export function renderFact() {
  const facts = t('facts');
  $('factText').textContent = facts[state.factIdx % facts.length];
}
