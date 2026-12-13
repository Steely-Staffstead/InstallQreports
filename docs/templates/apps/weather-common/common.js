// ===================== Felles for værmalen (bygges inn foran hver app) =====================
// Datakilder:
//   main     – værvarsel fra Open-Meteo for alle aktive værstasjoner (parameterne wxLatitudes og wxLongitudes)
//   air      – luftkvalitet og pollen fra Open-Meteo for de samme koordinatene
//   geo      – stedssøk (Open-Meteo geocoding, parameterne placeSearch og placeLanguage)
//   oppsett  – innebygd tabell med værstasjoner og innstillinger
// Open-Meteo svarer med én rad per koordinat når det er flere koordinater i spørringen. Med bare én stasjon sendes
// koordinatet to ganger, slik at svaret alltid er en liste (ellers ville Qanvas lese tidsseriene som rader).
const SRC = { forecast: 'main', air: 'air', geo: 'geo', config: 'oppsett' };
const PARAM = { lat: 'wxLatitudes', lon: 'wxLongitudes', search: 'placeSearch', searchLang: 'placeLanguage' };
const MAX_STATIONS = 12;
const DEFAULTS = { language: 'en', tempUnit: 'c', windUnit: 'ms', precipUnit: 'mm', refreshMinutes: 30, home: '', selected: '' };

// ---------- Språk ----------
let LANG = 'en';
const LANGS = [['en', 'English'], ['no', 'Norsk']];
const L = (no, en) => LANG === 'no' ? no : (en ?? no);
const tx = v => v && typeof v === 'object' && !Array.isArray(v) ? (LANG === 'no' ? v.no : v.en ?? v.no) : v;
const LOC = () => LANG === 'no' ? 'nb-NO' : 'en-GB';
function setLang(lang) {
  const next = lang === 'no' ? 'no' : 'en', changed = next !== LANG;
  LANG = next;
  document.documentElement.lang = LANG === 'no' ? 'nb' : 'en';
  return changed;
}

// ---------- Ferdige stasjoner (hurtigvalg i Oppsett) ----------
// [id, navn, breddegrad, lengdegrad, land, fylke/region, tidssone]
const PLACES = [
  ['alesund', 'Ålesund', 62.4722, 6.1549, 'NO', { no: 'Møre og Romsdal', en: 'Møre og Romsdal' }, 'Europe/Oslo'],
  ['oslo', 'Oslo', 59.9139, 10.7522, 'NO', { no: 'Oslo', en: 'Oslo' }, 'Europe/Oslo'],
  ['bergen', 'Bergen', 60.3913, 5.3221, 'NO', { no: 'Vestland', en: 'Vestland' }, 'Europe/Oslo'],
  ['trondheim', 'Trondheim', 63.4305, 10.3951, 'NO', { no: 'Trøndelag', en: 'Trøndelag' }, 'Europe/Oslo'],
  ['tromso', 'Tromsø', 69.6496, 18.956, 'NO', { no: 'Troms', en: 'Troms' }, 'Europe/Oslo'],
  ['stavanger', 'Stavanger', 58.97, 5.7331, 'NO', { no: 'Rogaland', en: 'Rogaland' }, 'Europe/Oslo'],
  ['kristiansand', 'Kristiansand', 58.1467, 7.9956, 'NO', { no: 'Agder', en: 'Agder' }, 'Europe/Oslo'],
  ['bodo', 'Bodø', 67.28, 14.4049, 'NO', { no: 'Nordland', en: 'Nordland' }, 'Europe/Oslo'],
  ['lillehammer', 'Lillehammer', 61.1153, 10.4662, 'NO', { no: 'Innlandet', en: 'Innlandet' }, 'Europe/Oslo'],
  ['finse', 'Finse', 60.6017, 7.5036, 'NO', { no: 'Vestland (fjellet)', en: 'Vestland (mountains)' }, 'Europe/Oslo'],
  ['longyearbyen', 'Longyearbyen', 78.2232, 15.6267, 'SJ', { no: 'Svalbard', en: 'Svalbard' }, 'Arctic/Longyearbyen'],
  ['stockholm', 'Stockholm', 59.3293, 18.0686, 'SE', { no: 'Sverige', en: 'Sweden' }, 'Europe/Stockholm'],
  ['copenhagen', { no: 'København', en: 'Copenhagen' }, 55.6761, 12.5683, 'DK', { no: 'Danmark', en: 'Denmark' }, 'Europe/Copenhagen'],
  ['london', 'London', 51.5074, -0.1278, 'GB', { no: 'Storbritannia', en: 'United Kingdom' }, 'Europe/London'],
  ['alicante', 'Alicante', 38.3452, -0.481, 'ES', { no: 'Spania', en: 'Spain' }, 'Europe/Madrid']
];
const DEFAULT_PLACES = ['alesund', 'oslo', 'bergen', 'trondheim', 'tromso', 'stavanger'];

// ---------- Værkoder (WMO) ----------
// kode: [ikon, norsk, engelsk]
const WMO = {
  0: ['clear', 'Klarvær', 'Clear sky'], 1: ['mostly', 'Lettskyet', 'Mainly clear'], 2: ['partly', 'Delvis skyet', 'Partly cloudy'], 3: ['cloud', 'Overskyet', 'Overcast'],
  45: ['fog', 'Tåke', 'Fog'], 48: ['fog', 'Rimtåke', 'Freezing fog'],
  51: ['drizzle', 'Lett yr', 'Light drizzle'], 53: ['drizzle', 'Yr', 'Drizzle'], 55: ['drizzle', 'Tett yr', 'Dense drizzle'],
  56: ['sleet', 'Underkjølt yr', 'Freezing drizzle'], 57: ['sleet', 'Tett underkjølt yr', 'Dense freezing drizzle'],
  61: ['rain', 'Lett regn', 'Light rain'], 63: ['rain', 'Regn', 'Rain'], 65: ['heavyrain', 'Kraftig regn', 'Heavy rain'],
  66: ['sleet', 'Underkjølt regn', 'Freezing rain'], 67: ['sleet', 'Kraftig underkjølt regn', 'Heavy freezing rain'],
  71: ['snow', 'Lett snø', 'Light snow'], 73: ['snow', 'Snø', 'Snow'], 75: ['snow', 'Kraftig snøfall', 'Heavy snow'], 77: ['snow', 'Snøkorn', 'Snow grains'],
  80: ['showers', 'Lette regnbyger', 'Light showers'], 81: ['showers', 'Regnbyger', 'Rain showers'], 82: ['heavyrain', 'Kraftige regnbyger', 'Violent showers'],
  85: ['snowshowers', 'Snøbyger', 'Snow showers'], 86: ['snowshowers', 'Kraftige snøbyger', 'Heavy snow showers'],
  95: ['thunder', 'Torden', 'Thunderstorm'], 96: ['thunder', 'Torden med hagl', 'Thunderstorm with hail'], 99: ['thunder', 'Kraftig torden med hagl', 'Severe thunderstorm with hail']
};
const wmo = code => WMO[Math.round(num(code))] || ['cloud', 'Ukjent', 'Unknown'];
const wxText = code => { const w = wmo(code); return L(w[1], w[2]); };

// ---------- Hjelpere ----------
const Q = { sources: {}, overlay: {}, waiters: [], theme: {}, context: {} };
const $ = s => document.querySelector(s);
const nf = (d = 0, max = d) => new Intl.NumberFormat(LOC(), { minimumFractionDigits: d, maximumFractionDigits: max });
const num = v => { if (v == null || v === '') return NaN; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : NaN; };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || newId();
const errText = e => e?.message || String(e);
const truthy = v => v === true || v === 1 || /^(true|1|ja|yes)$/i.test(String(v ?? ''));
function parseJson(v, fallback = {}) { try { return typeof v === 'string' ? JSON.parse(v || 'null') ?? fallback : (v ?? fallback); } catch { return fallback; } }
function rowsOf(src) {
  if (!src) return [];
  const cols = src.schema?.columns || src.columns || [];
  return (src.rows || []).map(r => Array.isArray(r) ? Object.fromEntries(cols.map((c, i) => [c, r[i]])) : r);
}
const stamp = id => { const s = Q.sources[id]; return s ? `${s.lastRefreshUtc || ''}|${s.revision ?? ''}|${s.rows?.length ?? 0}` : ''; };
function waitFor(test, ms) {
  return new Promise(resolve => {
    if (test()) return resolve(true);
    const w = { test, done: ok => { clearTimeout(w.timer); Q.waiters = Q.waiters.filter(x => x !== w); resolve(ok); } };
    w.timer = setTimeout(() => w.done(false), ms);
    Q.waiters.push(w);
  });
}

// ---------- Tema ----------
function applyTheme(theme) {
  const r = theme?.roles || theme?.colors || theme || {};
  Q.theme = r;
  const css = getComputedStyle(document.documentElement);
  const kebab = k => k.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
  const pick = key => { const v = r[key] ?? r[kebab(key)]; if (typeof v === 'string' && v.trim()) return v.trim(); return (css.getPropertyValue('--qanvas-' + kebab(key)) || css.getPropertyValue('--qanvas-' + key)).trim(); };
  const st = document.documentElement.style, set = (k, key, fb) => st.setProperty(k, pick(key) || fb);
  set('--text', 'text', '#182230'); set('--surface', 'surface', '#ffffff'); set('--grid', 'grid', '#dce3ec');
  set('--accent', 'accent', '#2f7fd8'); set('--on-accent', 'onAccent', '#ffffff'); set('--up', 'positive', '#16844a'); set('--down', 'negative', '#c43d4b');
  st.setProperty('--panel', 'color-mix(in srgb, var(--text) 6%, var(--surface))');
  st.setProperty('--panel2', 'color-mix(in srgb, var(--text) 11%, var(--surface))');
  st.setProperty('--muted', 'color-mix(in srgb, var(--text) 60%, var(--surface))');
}

// ---------- Innkommende data ----------
function ingestPayload(payload) {
  applyTheme(payload.theme);
  Q.context = payload.context || Q.context || {};
  const list = Array.isArray(payload.sources) && payload.sources.length ? payload.sources : [payload];
  for (const s of list) Q.sources[s.sourceId || s.id || 'main'] = s;
  settleOverlay();
  WX.key = '';
  for (const w of [...Q.waiters]) if (w.test()) w.done(true);
}

// ---------- Tabellen oppsett (med lokale endringer som vises med en gang) ----------
function tableKey(id) { const s = Q.sources[id]; return s ? `${s.revision ?? ''}|${s.rows?.length ?? 0}|${s.lastRefreshUtc ?? ''}` : ''; }
function settleOverlay() {
  for (const [table, map] of Object.entries(Q.overlay)) {
    const key = tableKey(table);
    for (const [id, e] of map) if (e.settled && e.key !== key) map.delete(id);
  }
}
function tableRows(table) {
  const base = rowsOf(Q.sources[table]), ov = Q.overlay[table];
  if (!ov || !ov.size) return base;
  const map = new Map(base.map(r => [String(r.id), r]));
  for (const [id, e] of ov) { if (e.row === null) map.delete(id); else map.set(id, { ...(map.get(id) || {}), ...e.row }); }
  return [...map.values()];
}
async function upsertRows(table, rows) {
  if (!rows.length) return;
  const map = Q.overlay[table] ||= new Map(), key = tableKey(table), entries = rows.map(r => { const e = { row: r, settled: false, key }; map.set(String(r.id), e); return e; });
  try { await qanvas.tables.upsert(table, rows, { key: 'id' }); }
  finally { entries.forEach(e => { e.settled = true; }); settleOverlay(); }
}
async function deleteRows(table, ids) {
  if (!ids.length) return;
  const map = Q.overlay[table] ||= new Map(), key = tableKey(table), entries = ids.map(id => { const e = { row: null, settled: false, key }; map.set(String(id), e); return e; });
  try { await qanvas.tables.delete(table, ids.map(id => ({ id }))); }
  finally { entries.forEach(e => { e.settled = true; }); settleOverlay(); }
}

// Kolonner: id, type, name, latitude, longitude, value, sort, active
//   type 'setting' – id setting:<navn>, value = verdi
//   type 'station' – id station:<id>, name = stedsnavn, latitude/longitude, value = JSON {country, region, tz, elevation}
const settingRow = (key, value) => ({ id: 'setting:' + key, type: 'setting', name: key, latitude: null, longitude: null, value: String(value ?? ''), sort: 0, active: true });
const stationRow = s => ({ id: 'station:' + s.id, type: 'station', name: s.name, latitude: +(+s.lat).toFixed(4), longitude: +(+s.lon).toFixed(4), sort: s.sort || 0, active: s.active !== false,
  value: JSON.stringify({ country: s.country || '', region: s.region || '', tz: s.tz || '', elevation: isFinite(s.elevation) ? s.elevation : null }) });
function placeStation(id, sort = 0) {
  const p = PLACES.find(x => x[0] === id);
  return p ? { id: p[0], name: tx(p[1]), lat: p[2], lon: p[3], country: p[4], region: tx(p[5]), tz: p[6], sort, active: true } : null;
}
function readConfig() {
  const settings = { ...DEFAULTS }, stations = [];
  for (const r of tableRows(SRC.config)) {
    const type = String(r.type || '');
    if (type === 'setting') {
      const key = String(r.id || '').replace(/^setting:/, '');
      settings[key] = typeof DEFAULTS[key] === 'number' ? (isFinite(num(r.value)) ? num(r.value) : DEFAULTS[key]) : String(r.value ?? '');
    } else if (type === 'station') {
      const meta = parseJson(r.value), lat = num(r.latitude), lon = num(r.longitude);
      if (!isFinite(lat) || !isFinite(lon)) continue;
      stations.push({ id: String(r.id).replace(/^station:/, ''), rowId: r.id, name: String(r.name || L('Sted', 'Place')), lat, lon, sort: num(r.sort) || 0,
        active: r.active == null || r.active === '' ? true : truthy(r.active), country: meta.country || '', region: meta.region || '', tz: meta.tz || '', elevation: num(meta.elevation) });
    }
  }
  setLang(settings.language);
  stations.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, LOC()));
  const active = stations.filter(s => s.active).slice(0, MAX_STATIONS);
  const home = active.find(s => s.id === settings.home) || active[0] || null;
  return { settings, stations, active, home };
}
// Når språket byttes: stasjonsnavn fra hurtigvalgene som fortsatt har standardnavnet på det andre språket, skrives om.
function relabelRows(lang) {
  const pick = (v, l) => v && typeof v === 'object' ? (l === 'no' ? v.no : v.en) : v, other = lang === 'no' ? 'en' : 'no', out = [];
  for (const r of tableRows(SRC.config)) {
    if (r.type !== 'station') continue;
    const p = PLACES.find(x => 'station:' + x[0] === r.id);
    if (!p) continue;
    const meta = parseJson(r.value);
    const name = r.name === pick(p[1], other) ? pick(p[1], lang) : r.name, region = meta.region === pick(p[5], other) ? pick(p[5], lang) : meta.region;
    if (name !== r.name || region !== meta.region) out.push({ ...r, name, value: JSON.stringify({ ...meta, region }) });
  }
  return out;
}

// ---------- Enheter ----------
const UNITS = {
  temp: [['c', '°C'], ['f', '°F']],
  wind: [['ms', 'm/s'], ['kmh', 'km/h'], ['kn', { no: 'knop', en: 'knots' }], ['mph', 'mph'], ['bft', { no: 'Beaufort', en: 'Beaufort' }]],
  precip: [['mm', 'mm'], ['in', { no: 'tommer', en: 'inches' }]]
};
const U = { temp: 'c', wind: 'ms', precip: 'mm' };
function useUnits(settings) { U.temp = settings.tempUnit === 'f' ? 'f' : 'c'; U.wind = UNITS.wind.some(u => u[0] === settings.windUnit) ? settings.windUnit : 'ms'; U.precip = settings.precipUnit === 'in' ? 'in' : 'mm'; }
const tempV = c => U.temp === 'f' ? c * 9 / 5 + 32 : c;
const fmtTemp = (c, unit = false) => isFinite(c) ? nf(0).format(Math.round(tempV(c)) || 0).replace('-', '−') + '°' + (unit ? (U.temp === 'f' ? 'F' : 'C') : '') : '–';
const fmtTemp1 = c => isFinite(c) ? nf(1, 1).format(tempV(c)).replace('-', '−') + '°' : '–';
const BFT = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
const BFT_NAME = [['Stille', 'Calm'], ['Flau vind', 'Light air'], ['Svak vind', 'Light breeze'], ['Lett bris', 'Gentle breeze'], ['Laber bris', 'Moderate breeze'], ['Frisk bris', 'Fresh breeze'], ['Liten kuling', 'Strong breeze'], ['Stiv kuling', 'Near gale'], ['Sterk kuling', 'Gale'], ['Liten storm', 'Strong gale'], ['Full storm', 'Storm'], ['Sterk storm', 'Violent storm'], ['Orkan', 'Hurricane']];
const beaufort = ms => { let b = 0; while (b < BFT.length && ms >= BFT[b]) b++; return b; };
const windName = ms => isFinite(ms) ? L(...BFT_NAME[beaufort(ms)]) : '';
const windUnitLabel = () => tx(UNITS.wind.find(u => u[0] === U.wind)?.[1] || 'm/s');
function windV(ms) { return U.wind === 'kmh' ? ms * 3.6 : U.wind === 'kn' ? ms * 1.943844 : U.wind === 'mph' ? ms * 2.236936 : U.wind === 'bft' ? beaufort(ms) : ms; }
const fmtWind = (ms, unit = true) => !isFinite(ms) ? '–' : U.wind === 'bft' ? (unit ? L('styrke ', 'force ') : '') + beaufort(ms) : nf(0).format(Math.round(windV(ms))) + (unit ? ' ' + windUnitLabel() : '');
const precipV = mm => U.precip === 'in' ? mm / 25.4 : mm;
const fmtPrecip = (mm, unit = true) => !isFinite(mm) ? '–' : (U.precip === 'in' ? nf(2, 2).format(mm / 25.4) + (unit ? ' in' : '') : nf(mm >= 10 || mm === 0 ? 0 : 1, 1).format(mm) + (unit ? ' mm' : ''));
const DIRS = { no: ['N', 'NNØ', 'NØ', 'ØNØ', 'Ø', 'ØSØ', 'SØ', 'SSØ', 'S', 'SSV', 'SV', 'VSV', 'V', 'VNV', 'NV', 'NNV'], en: ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'] };
const DIR_WORD = { no: ['nord', 'nordøst', 'øst', 'sørøst', 'sør', 'sørvest', 'vest', 'nordvest'], en: ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'] };
const compass = deg => isFinite(deg) ? DIRS[LANG][Math.round(((deg % 360) + 360) % 360 / 22.5) % 16] : '';
const fromWord = deg => isFinite(deg) ? DIR_WORD[LANG][Math.round(((deg % 360) + 360) % 360 / 45) % 8] : '';
function dewPoint(t, rh) { if (!isFinite(t) || !(rh > 0)) return NaN; const a = 17.62, b = 243.12, g = Math.log(rh / 100) + a * t / (b + t); return b * g / (a - g); }
const UV_BANDS = [[3, 'Lav', 'Low', 'uv-low'], [6, 'Moderat', 'Moderate', 'uv-mod'], [8, 'Høy', 'High', 'uv-high'], [11, 'Svært høy', 'Very high', 'uv-vhigh'], [99, 'Ekstrem', 'Extreme', 'uv-ext']];
const uvBand = uv => { const b = UV_BANDS.find(x => (uv || 0) < x[0]) || UV_BANDS[4]; return { text: L(b[1], b[2]), cls: b[3] }; };
const AQI_BANDS = [[20, 'God', 'Good', 'aq-1'], [40, 'Grei', 'Fair', 'aq-2'], [60, 'Moderat', 'Moderate', 'aq-3'], [80, 'Dårlig', 'Poor', 'aq-4'], [100, 'Svært dårlig', 'Very poor', 'aq-5'], [1e9, 'Ekstremt dårlig', 'Extremely poor', 'aq-6']];
const aqiBand = v => { const b = AQI_BANDS.find(x => v <= x[0]) || AQI_BANDS[5]; return { text: L(b[1], b[2]), cls: b[3] }; };

// ---------- Tid (alle tider fra Open-Meteo er Unix-sekunder; vises i stasjonens lokale tid) ----------
const local = (t, off) => new Date((t + (off || 0)) * 1000);
const fmtClock = (t, off) => isFinite(t) ? local(t, off).toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) : '–';
const fmtHour = (t, off) => isFinite(t) ? local(t, off).toLocaleTimeString(LOC(), { hour: '2-digit', timeZone: 'UTC' }).replace(/\D+$/, '') : '';
const fmtDay = (t, off, opts = { weekday: 'short' }) => isFinite(t) ? local(t, off).toLocaleDateString(LOC(), { ...opts, timeZone: 'UTC' }) : '';
const fmtDuration = sec => { if (!isFinite(sec)) return '–'; const m = Math.round(sec / 60), h = Math.floor(m / 60); return `${h} ${L('t', 'h')} ${m % 60} min`; };
function fmtAgo(t) {
  if (!isFinite(t)) return '';
  const m = Math.round((Date.now() / 1000 - t) / 60);
  if (m < 1) return L('akkurat nå', 'just now');
  if (m < 60) return L(`for ${m} min siden`, `${m} min ago`);
  const h = Math.round(m / 60);
  if (h < 48) return L(`for ${h} t siden`, `${h} h ago`);
  return new Date(t * 1000).toLocaleString(LOC(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// ---------- Værdata ----------
// Leser radene fra kilden main (og air) og knytter dem til stasjonene. Har parameterne nøyaktig de koordinatene
// stasjonene har, følger radene stasjonsrekkefølgen. Ellers brukes nærmeste rad (innen ca. 30 km).
const WX = { key: '', byStation: new Map() };
const series = (r, key) => { const v = r?.[key]; if (Array.isArray(v)) return v.map(num); const a = parseJson(v, []); return Array.isArray(a) ? a.map(num) : []; };
const coordList = stations => { const s = stations.length === 1 ? [stations[0], stations[0]] : stations; return { lat: s.map(x => (+x.lat).toFixed(4)).join(','), lon: s.map(x => (+x.lon).toFixed(4)).join(',') }; };
function paramValue(name) { try { return String(qanvas.parameters.get(name) ?? ''); } catch { return ''; } }
const coordsCurrent = cfg => { const c = coordList(cfg.active); return paramValue(PARAM.lat) === c.lat && paramValue(PARAM.lon) === c.lon; };
function parseForecast(r) {
  const off = num(r.utc_offset_seconds) || 0, H = k => series(r, 'hourly.' + k), D = k => series(r, 'daily.' + k);
  const f = {
    lat: num(r.latitude), lon: num(r.longitude), off, tz: r.timezone || '', elevation: num(r.elevation),
    now: { time: num(r['current.time']), temp: num(r['current.temperature_2m']), feels: num(r['current.apparent_temperature']), rh: num(r['current.relative_humidity_2m']),
      code: num(r['current.weather_code']), day: num(r['current.is_day']) !== 0, wind: num(r['current.wind_speed_10m']), dir: num(r['current.wind_direction_10m']),
      gust: num(r['current.wind_gusts_10m']), pressure: num(r['current.pressure_msl']), cloud: num(r['current.cloud_cover']), precip: num(r['current.precipitation']) },
    hourly: { time: H('time'), temp: H('temperature_2m'), precip: H('precipitation'), prob: H('precipitation_probability'), code: H('weather_code'), wind: H('wind_speed_10m'),
      gust: H('wind_gusts_10m'), dir: H('wind_direction_10m'), pressure: H('pressure_msl'), uv: H('uv_index'), feels: H('apparent_temperature'), day: H('is_day') },
    daily: { time: D('time'), code: D('weather_code'), max: D('temperature_2m_max'), min: D('temperature_2m_min'), precip: D('precipitation_sum'), prob: D('precipitation_probability_max'),
      wind: D('wind_speed_10m_max'), gust: D('wind_gusts_10m_max'), dir: D('wind_direction_10m_dominant'), sunrise: D('sunrise'), sunset: D('sunset'), daylight: D('daylight_duration'), uv: D('uv_index_max'), sun: D('sunshine_duration') }
  };
  if (!f.hourly.time.length || !isFinite(f.now.time)) return null;
  const ref = f.now.time;
  f.hi = Math.max(0, f.hourly.time.findLastIndex(t => t <= ref));
  f.di = Math.max(0, f.daily.time.findLastIndex(t => t <= ref));
  return f;
}
function parseAir(r) {
  return { time: num(r['current.time']), aqi: num(r['current.european_aqi']), pm25: num(r['current.pm2_5']), pm10: num(r['current.pm10']), no2: num(r['current.nitrogen_dioxide']), o3: num(r['current.ozone']),
    pollen: [['birch', num(r['current.birch_pollen'])], ['grass', num(r['current.grass_pollen'])], ['alder', num(r['current.alder_pollen'])], ['mugwort', num(r['current.mugwort_pollen'])]] };
}
function weatherFor(cfg) {
  const key = `${tableKey(SRC.forecast)}|${tableKey(SRC.air)}|${cfg.active.map(s => s.id + s.lat + s.lon).join(';')}|${paramValue(PARAM.lat)}`;
  if (WX.key === key) return WX.byStation;
  const fRows = rowsOf(Q.sources[SRC.forecast]).filter(r => isFinite(num(r.latitude))), aRows = rowsOf(Q.sources[SRC.air]).filter(r => isFinite(num(r.latitude)));
  const inOrder = coordsCurrent(cfg), out = new Map();
  const pick = (rows, s, i) => {
    if (inOrder && rows[i]) return rows[i];
    let best = null, bd = 0.3;
    for (const r of rows) { const d = Math.hypot(num(r.latitude) - s.lat, (num(r.longitude) - s.lon) * Math.cos(s.lat * Math.PI / 180)); if (d < bd) { bd = d; best = r; } }
    return best;
  };
  cfg.active.forEach((s, i) => {
    const fr = pick(fRows, s, i), ar = pick(aRows, s, i);
    const f = fr ? parseForecast(fr) : null;
    if (f) { f.air = ar ? parseAir(ar) : null; out.set(s.id, f); }
  });
  WX.byStation = out; WX.key = key;
  return out;
}
// Tidspunktet dataene gjelder (Open-Meteo sin «nå»), som Unix-sekunder.
function dataTime(map) { let t = NaN; for (const f of map.values()) if (!isFinite(t) || f.now.time > t) t = f.now.time; return t; }

// Hent værdata på nytt for de aktive stasjonene: sett koordinatene, oppdater main og deretter air.
let fetchChain = Promise.resolve();
function fetchWeather(cfg, onStep) {
  const job = fetchChain.then(() => runFetch(cfg, onStep));
  fetchChain = job.catch(() => {});
  return job;
}
async function runFetch(cfg, onStep) {
  if (!cfg.active.length) return;
  const c = coordList(cfg.active);
  await qanvas.parameters.setMany({ [PARAM.lat]: c.lat, [PARAM.lon]: c.lon });
  for (const [id, label] of [[SRC.forecast, L('værvarsel', 'forecast')], [SRC.air, L('luftkvalitet', 'air quality')]]) {
    onStep?.(label);
    const before = stamp(id);
    await qanvas.sources.refresh(id);
    if (!await waitFor(() => stamp(id) !== before, 45000)) throw new Error(L('Fikk ikke svar fra Open-Meteo. Viser sist lagrede værdata.', 'No answer from Open-Meteo. Showing the last saved weather data.'));
  }
  WX.key = '';
}

// ---------- Ikoner (enkle SVG-ikoner tegnet her, ingen eksterne bilder) ----------
function wxIcon(code, isDay = true, size = 40) {
  const kind = wmo(code)[0];
  const sun = (cx, cy, r) => `<g class='i-sun'><circle cx='${cx}' cy='${cy}' r='${r}'/>${[0, 45, 90, 135, 180, 225, 270, 315].map(a => { const s = Math.sin(a * Math.PI / 180), c = Math.cos(a * Math.PI / 180); return `<line x1='${cx + c * (r + 3)}' y1='${cy + s * (r + 3)}' x2='${cx + c * (r + 6.5)}' y2='${cy + s * (r + 6.5)}'/>`; }).join('')}</g>`;
  const moon = (cx, cy, r) => `<path class='i-moon' d='M${cx + r * 0.35} ${cy - r} a${r} ${r} 0 1 0 ${r * 0.65} ${r * 1.55} a${r * 0.8} ${r * 0.8} 0 0 1 -${r * 0.65} -${r * 1.55}z'/>`;
  const orb = (cx, cy, r) => isDay ? sun(cx, cy, r) : moon(cx, cy, r);
  const cloud = (dx = 0, dy = 0, cls = 'i-cloud') => `<path class='${cls}' transform='translate(${dx} ${dy})' d='M13 33h22a7 7 0 0 0 .6-14 10 10 0 0 0-19.2 2.2A6 6 0 0 0 13 33z'/>`;
  const drops = (n, cls = 'i-rain') => [[17, 37], [24, 38], [31, 37]].slice(0, n).map(([x, y]) => `<line class='${cls}' x1='${x}' y1='${y}' x2='${x - 2}' y2='${y + 5}'/>`).join('');
  const flakes = () => [[17, 39], [24, 41], [31, 39]].map(([x, y]) => `<circle class='i-snow' cx='${x}' cy='${y}' r='1.7'/>`).join('');
  let body = '';
  if (kind === 'clear') body = orb(24, 24, isDay ? 8 : 10);
  else if (kind === 'mostly') body = orb(19, 18, isDay ? 7 : 8) + `<path class='i-cloud' d='M22 36h16a5 5 0 0 0 .4-10 7 7 0 0 0-13.5 1.6A4.3 4.3 0 0 0 22 36z'/>`;
  else if (kind === 'partly') body = orb(17, 16, isDay ? 6.5 : 7.5) + cloud(0, 1);
  else if (kind === 'cloud') body = cloud(-3, -5, 'i-cloud back') + cloud(2, 1);
  else if (kind === 'fog') body = cloud(0, -6) + [33, 38, 43].map((y, i) => `<line class='i-fog' x1='${10 + i * 2}' y1='${y}' x2='${38 - i * 2}' y2='${y}'/>`).join('');
  else if (kind === 'drizzle') body = cloud(0, -4) + drops(2, 'i-rain thin');
  else if (kind === 'rain' || kind === 'showers') body = (kind === 'showers' ? orb(15, 13, 5.5) : '') + cloud(0, -4) + drops(3);
  else if (kind === 'heavyrain') body = cloud(0, -4, 'i-cloud dark') + drops(3) + `<line class='i-rain' x1='20' y1='43' x2='18' y2='47'/><line class='i-rain' x1='28' y1='43' x2='26' y2='47'/>`;
  else if (kind === 'sleet') body = cloud(0, -4) + `<line class='i-rain' x1='17' y1='37' x2='15' y2='42'/><circle class='i-snow' cx='24' cy='40' r='1.7'/><line class='i-rain' x1='31' y1='37' x2='29' y2='42'/>`;
  else if (kind === 'snow' || kind === 'snowshowers') body = (kind === 'snowshowers' ? orb(15, 13, 5.5) : '') + cloud(0, -4) + flakes();
  else if (kind === 'thunder') body = cloud(0, -4, 'i-cloud dark') + `<path class='i-bolt' d='M25 30l-6 9h5l-3 8 8-11h-5l3-6z'/>`;
  return `<svg class='wxi' width='${size}' height='${size}' viewBox='0 0 48 48' aria-label='${esc(wxText(code))}' role='img'>${body}</svg>`;
}
// Vindpil: viser hvor vinden blåser MOT (pilen peker med vinden), roteres etter retningen den kommer fra.
const windArrow = (deg, size = 16) => isFinite(deg) ? `<svg class='warrow' width='${size}' height='${size}' viewBox='0 0 20 20' style='transform:rotate(${Math.round(deg + 180)}deg)' aria-hidden='true'><path d='M10 2l5 14-5-3-5 3z'/></svg>` : '';
