// Rota (OSRM, yedek olarak Valhalla), adres arama (Photon) ve rota üzerinde örnekleme.
const RAD = Math.PI / 180;

export function haversine(a, b) {
  const R = 6371e3;
  const dLat = (b[0] - a[0]) * RAD, dLng = (b[1] - a[1]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function bearing(a, b) {
  const p1 = a[0] * RAD, p2 = b[0] * RAD, dl = (b[1] - a[1]) * RAD;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) / RAD) + 360) % 360;
}

const OSRM_TIMEOUT = 10000;

// İsteği hem kullanıcının iptaline hem de zaman aşımına bağlar.
function withTimeout(signal, ms) {
  if (!AbortSignal.timeout || !AbortSignal.any) return signal; // eski tarayıcılar: zaman aşımı yok
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

// En fazla 3 güzergah döner (ilki önerilen). OSRM'in demo sunucusu meşgulse, hata verirse ya da
// 10 sn'de cevap vermezse FOSSGIS'in Valhalla sunucusu denenir. "Rota yok" cevabı kesin sayılır.
// via: yoldaki mola yeri. Mola varken tek güzergah gelir (servisler ara noktayla alternatif vermiyor).
export async function fetchRoutes(from, to, { via = null, signal } = {}) {
  const points = via ? [from, via, to] : [from, to];
  try {
    return await fetchOsrm(points, withTimeout(signal, OSRM_TIMEOUT));
  } catch (e) {
    if (signal && signal.aborted) throw e;
    if (e.code === 'noroute') throw e;
    try {
      return await fetchValhalla(points, signal);
    } catch (e2) {
      if (signal && signal.aborted) throw e2;
      throw e.code ? e : Object.assign(new Error('route'), { code: 'route' });
    }
  }
}

async function fetchOsrm(points, signal) {
  const url = `https://router.project-osrm.org/route/v1/driving/${points.map((p) => `${p.lng},${p.lat}`).join(';')}` +
    `?overview=full&geometries=geojson&annotations=duration,distance&steps=false${points.length > 2 ? '' : '&alternatives=2'}`;
  const res = await fetch(url, { signal });
  if (res.status === 429) throw Object.assign(new Error('busy'), { code: 'busy' });
  if (!res.ok) throw Object.assign(new Error('route'), { code: 'route' });
  const j = await res.json();
  if (j.code !== 'Ok' || !j.routes || !j.routes.length) throw Object.assign(new Error('noroute'), { code: 'noroute' });
  return j.routes.slice(0, 3).map((r) => {
    const coords = r.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
    const legs = r.legs || [];
    const all = (k) => legs.flatMap((l) => (l.annotation && l.annotation[k]) || []);
    const durs = all('duration');
    const route = prepare(coords, durs, all('distance'), r.duration);
    if (points.length > 2) {
      route.stopIdx = durs.length === coords.length - 1 ? legs[0].annotation.duration.length : nearestIndex(coords, points[1]);
    }
    return route;
  });
}

function nearestIndex(coords, p) {
  let best = 0, bd = Infinity;
  coords.forEach((c, i) => {
    const d = haversine(c, [p.lat, p.lng]);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

async function fetchValhalla(points, signal) {
  const body = {
    locations: points.map((p) => ({ lat: p.lat, lon: p.lng })),
    costing: 'auto', units: 'kilometers', language: 'en-US',
  };
  if (points.length === 2) body.alternates = 2;
  const url = 'https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(JSON.stringify(body));
  const res = await fetch(url, { signal });
  if (res.status === 429) throw Object.assign(new Error('busy'), { code: 'busy' });
  if (res.status === 400) throw Object.assign(new Error('noroute'), { code: 'noroute' });
  if (!res.ok) throw Object.assign(new Error('route'), { code: 'route' });
  const j = await res.json();
  if (!j.trip) throw Object.assign(new Error('noroute'), { code: 'noroute' });
  return [j, ...(j.alternates || [])].slice(0, 3).map((r) => valhallaRoute(r.trip));
}

// Valhalla'nın polyline6 biçimindeki şeklini [lat, lng] dizisine çevirir.
export function decodePolyline(str, precision = 6) {
  const factor = 10 ** precision;
  const out = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => {
    let result = 0, shift = 0, b;
    do {
      b = str.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < str.length) {
    lat += next();
    lng += next();
    out.push([lat / factor, lng / factor]);
  }
  return out;
}

// Valhalla her manevra için süre verir; süreyi manevranın parçalarına uzunluğa göre dağıtıyoruz.
export function valhallaRoute(trip) {
  const coords = [], durs = [], ends = [];
  for (const leg of trip.legs) {
    const shape = decodePolyline(leg.shape);
    const legDurs = new Array(Math.max(0, shape.length - 1)).fill(0);
    for (const m of leg.maneuvers || []) {
      const a = m.begin_shape_index, b = m.end_shape_index;
      let len = 0;
      for (let k = a; k < b; k++) len += haversine(shape[k], shape[k + 1]);
      for (let k = a; k < b; k++) legDurs[k] = len ? m.time * haversine(shape[k], shape[k + 1]) / len : m.time / (b - a);
    }
    coords.push(...(coords.length ? shape.slice(1) : shape));
    durs.push(...legDurs);
    ends.push(coords.length - 1);
  }
  const route = prepare(coords, durs, null, trip.summary.time);
  if (ends.length > 1) route.stopIdx = ends[0];
  return route;
}

function prepare(coords, durs, dists, totalDur) {
  const n = coords.length;
  const cumT = new Float64Array(n), cumD = new Float64Array(n);
  const durOk = durs && durs.length === n - 1;
  const distOk = dists && dists.length === n - 1;
  for (let i = 1; i < n; i++) cumD[i] = cumD[i - 1] + (distOk ? dists[i - 1] : haversine(coords[i - 1], coords[i]));
  for (let i = 1; i < n; i++) {
    cumT[i] = durOk ? cumT[i - 1] + durs[i - 1] : (cumD[n - 1] ? cumD[i] / cumD[n - 1] * totalDur : 0);
  }
  // duration: kapıdan kapıya (molayla), drive: sadece direksiyon başında geçen süre.
  return { coords, cumT, cumD, duration: cumT[n - 1], drive: cumT[n - 1], distance: cumD[n - 1] };
}

// Mola noktasını ikiye katlar: araba orada `minutes` dakika durur, sonraki her şey o kadar kayar.
export function addBreak(route, minutes) {
  const k = route.stopIdx;
  if (k == null || !minutes) return route;
  const sec = minutes * 60;
  const dup = (arr) => [...Array.from(arr).slice(0, k + 1), ...Array.from(arr).slice(k)];
  const start = route.cumT[k];
  return {
    ...route,
    coords: dup(route.coords),
    cumT: Float64Array.from(dup(route.cumT), (v, i) => (i > k ? v + sec : v)),
    cumD: Float64Array.from(dup(route.cumD)),
    duration: route.duration + sec,
    stop: { start, end: start + sec, dist: route.cumD[k], lat: route.coords[k][0], lng: route.coords[k][1] },
  };
}

function locate(arr, v) {
  let lo = 0, hi = arr.length - 1;
  if (v <= arr[0]) return [0, 0];
  if (v >= arr[hi]) return [hi - 1 < 0 ? 0 : hi - 1, 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= v) lo = mid; else hi = mid;
  }
  const span = arr[hi] - arr[lo];
  return [lo, span > 0 ? (v - arr[lo]) / span : 0];
}

function lerpCoord(route, i, f) {
  const a = route.coords[i], b = route.coords[Math.min(i + 1, route.coords.length - 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

export function atDistance(route, d) {
  const [i, f] = locate(route.cumD, d);
  return lerpCoord(route, i, f);
}

export function atTime(route, t) {
  const [i, f] = locate(route.cumT, t);
  const pos = lerpCoord(route, i, f);
  const dist = route.cumD[i] + (route.cumD[Math.min(i + 1, route.cumD.length - 1)] - route.cumD[i]) * f;
  return { pos, dist };
}

// Rotayı zamana göre eşit aralıklarla örnekler. En fazla ~400 nokta. Molada `parked: true`.
export function sampleRoute(route) {
  const step = Math.max(20, Math.min(120, route.duration / 380));
  const out = [];
  const pushAt = (t) => {
    const { pos, dist } = atTime(route, t);
    const a = atDistance(route, Math.max(0, dist - 150));
    const b = atDistance(route, Math.min(route.distance, dist + 150));
    const heading = (a[0] === b[0] && a[1] === b[1]) ? (out.length ? out[out.length - 1].heading : 0) : bearing(a, b);
    const s = { t, lat: pos[0], lng: pos[1], dist, heading };
    if (stop && t >= stop.start && t < stop.end) s.parked = true;
    out.push(s);
  };
  const { stop } = route;
  const times = [];
  for (let t = 0; t < route.duration; t += step) times.push(t);
  // Molanın başı ve sonu tam zamanında örneklensin.
  if (stop) times.push(...[stop.start, stop.end].filter((t) => t < route.duration && !times.includes(t)));
  times.sort((a, b) => a - b).forEach(pushAt);
  pushAt(route.duration);
  return out;
}

// ---------- Adres arama ----------
// Sonuç türü: listede ikon seçmek ve sıralamak için.
function placeKind(p) {
  const k = p.osm_key, v = p.osm_value;
  if (k === 'place') {
    if (v === 'city' || v === 'town') return 'city';
    if (['village', 'hamlet', 'isolated_dwelling', 'farm'].includes(v)) return 'village';
    if (['country', 'state', 'province', 'region'].includes(v)) return 'region';
    return 'area';
  }
  if (k === 'boundary') return 'area';
  if (k === 'highway' && p.type === 'street') return 'street';
  if (!p.name && p.housenumber) return 'house';
  return 'poi';
}

function placeLabel(p) {
  const streetNo = p.street ? p.street + (p.housenumber ? ` No:${p.housenumber}` : '') : null;
  const main = p.name || streetNo || p.district || p.city || p.county || p.state || '';
  const ctx = [p.name ? streetNo : null, p.district, p.locality, p.city, p.county, p.state]
    .filter((x) => x && x !== main && !main.includes(x));
  const uniq = [...new Set(ctx)].slice(0, 3);
  return { name: main, detail: uniq.join(', ') };
}

function toPlace(f) {
  const p = f.properties || {};
  const l = placeLabel(p);
  return { name: l.name, detail: l.detail, kind: placeKind(p), cc: p.countrycode || '', lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
}

// Photon köyleri bazen ilçe merkezinden önce getiriyor ("Sapanca" -> Diyarbakır'daki köy).
// Şehir/ilçe sonuçlarını biraz öne alıp aynı yerin tekrarlarını ayıklıyoruz.
export async function searchPlaces(q, lang, signal, bias) {
  let url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=12` + (lang === 'en' ? '&lang=en' : '&lang=default');
  if (bias) url += `&lat=${bias.lat.toFixed(4)}&lon=${bias.lng.toFixed(4)}&zoom=${Math.round(bias.zoom)}&location_bias_scale=0.25`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('geo');
  const j = await res.json();
  const boost = { city: 3.5, region: 1, area: 0.5 };
  const seen = new Set();
  return (j.features || [])
    .map((f, i) => ({ ...toPlace(f), score: i - (boost[placeKind(f.properties || {})] || 0) }))
    .filter((p) => p.name)
    .sort((a, b) => a.score - b.score)
    .filter((p) => {
      const key = `${p.kind === 'street' ? 'st' : p.kind}|${p.name}|${p.detail.split(',').slice(0, 2).join(',')}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 7);
}

export async function reversePlace(lat, lng, lang) {
  try {
    const url = `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1` + (lang === 'en' ? '&lang=en' : '&lang=default');
    const res = await fetch(url);
    const j = await res.json();
    const f = j.features && j.features[0];
    if (f) {
      const p = toPlace(f);
      if (p.name) return { name: p.name, detail: p.detail, cc: p.cc };
    }
  } catch (e) { /* koordinatla devam */ }
  return { name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, detail: '' };
}
