// ===================== Vær =====================
// Samme app brukes på to sider. Flisens egen tilstand (qanvas.setup.state) bestemmer hva den viser:
//   { mode: 'overview' } – alle aktive værstasjoner side om side, høydepunkter og sammenligning
//   { mode: 'station' }  – én stasjon i detalj (stasjonen velges øverst og huskes i oppsett som setting:selected)
// Stasjoner, enheter og «Oppdater hvert» leses fra tabellen oppsett (se Oppsett-siden).
const root = document.getElementById('app');
const ui = { cfg: null, wx: new Map(), tile: null, started: false, busy: '', error: '', lastTry: 0, compare: 'temp', hover: null };
const PALETTE = ['#40c8f4', '#ffb547', '#7c8cff', '#5ed9c1', '#ff7894', '#c5e9ff', '#e7d36f', '#b48cff', '#64e0d2', '#ff9f68', '#8fd8ff', '#a8e6a1'];

addEventListener('message', e => {
  const t = e.data?.type;
  if ((t === 'qanvas.init' || t === 'qanvas.update') && e.data.payload) onPayload(e.data.payload);
});
addEventListener('qanvas-theme', e => { applyTheme(e.detail?.theme || e.detail || null); render(); });
addEventListener('resize', () => drawCharts());

function onPayload(payload) {
  ingestPayload(payload);
  const colors = payload.theme?.colors;
  if (Array.isArray(colors) && colors.length >= 4) PALETTE.splice(0, colors.length, ...colors);
  load();
  if (!ui.started) start(); else render();
}
function load() {
  ui.cfg = readConfig();
  useUnits(ui.cfg.settings);
  ui.wx = weatherFor(ui.cfg);
}
async function start() {
  ui.started = true;
  let saved = null;
  try { saved = await qanvas.setup.state.get(); } catch { saved = null; }
  ui.tile = saved && saved.mode === 'station' ? { mode: 'station' } : saved && saved.mode === 'overview' ? { mode: 'overview' } :
    /forecast|varsel|detalj|station|stasjon/i.test(String(Q.context.pageName || '')) ? { mode: 'station' } : { mode: 'overview' };
  render();
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('pointermove', onHover);
  root.addEventListener('pointerleave', () => { if (ui.hover) { ui.hover = null; drawCharts(); } });
  maybeRefresh();
  setInterval(() => { maybeRefresh(); renderStatus(); }, 30000);
}

// ---------- Oppdatering ----------
function ageSeconds() {
  const s = Q.sources[SRC.forecast], t = Date.parse(s?.lastRefreshUtc || '') / 1000;
  const ref = isFinite(t) ? t : dataTime(ui.wx);
  return isFinite(ref) ? Date.now() / 1000 - ref : Infinity;
}
function maybeRefresh(force = false) {
  if (!ui.cfg || !ui.cfg.active.length || ui.busy) return;
  const every = ui.cfg.settings.refreshMinutes, stale = every > 0 && ageSeconds() > every * 60, moved = !coordsCurrent(ui.cfg) || ui.wx.size < ui.cfg.active.length;
  if (!force && !(stale || moved)) return;
  if (!force && Date.now() - ui.lastTry < 5 * 60000) return;   // prøv ikke igjen hvert halve minutt når nettet er nede
  refresh();
}
async function refresh() {
  ui.lastTry = Date.now(); ui.error = '';
  try {
    await fetchWeather(ui.cfg, label => { ui.busy = label; renderStatus(); });
  } catch (e) { ui.error = errText(e); }
  ui.busy = '';
  load(); render();
}

// ---------- Hendelser ----------
async function onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (act === 'refresh') { ui.lastTry = 0; refresh(); }
  else if (act === 'goto') qanvas.setup.goToPage(v).catch(() => {});
  else if (act === 'open') { await selectStation(v); qanvas.setup.goToPage('page-forecast').catch(() => { ui.tile = { mode: 'station' }; render(); }); }
  else if (act === 'station') { await selectStation(v); render(); }
  else if (act === 'compare') { ui.compare = v; render(); }
}
function onChange(e) {
  if (e.target.id === 'stationPick') selectStation(e.target.value).then(render);
}
async function selectStation(id) {
  try { await upsertRows(SRC.config, [settingRow('selected', id)]); } catch { /* bare i minnet */ }
  load();
}
const cap = s => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
const selected = () => ui.cfg.active.find(s => s.id === ui.cfg.settings.selected) || ui.cfg.home || ui.cfg.active[0];

// ---------- Visning ----------
function render() {
  if (!ui.cfg || !ui.tile) return;   // flisens tilstand er ikke lest ennå (start() venter på den)
  document.title = ui.tile?.mode === 'station' ? L('Værvarsel', 'Forecast') : L('Væroversikt', 'Weather overview');
  if (!ui.cfg.active.length) {
    root.innerHTML = `<div class='empty big'><div>${wxIcon(2, true, 72)}</div><h2>${L('Ingen værstasjoner ennå', 'No weather stations yet')}</h2><p>${L('Legg til steder du vil følge på Oppsett-siden.', 'Add the places you want to follow on the Setup page.')}</p><button class='primary' data-act='goto' data-v='page-setup'>${L('Gå til Oppsett', 'Go to Setup')}</button></div>`;
    return;
  }
  const scroll = root.querySelector('.scroll')?.scrollTop || 0;
  root.innerHTML = ui.tile.mode === 'station' ? stationView() : overview();
  const sc = root.querySelector('.scroll'); if (sc) sc.scrollTop = scroll;
  renderStatus();
  drawCharts();
}
function header(title, extra = '') {
  return `<header class='top'><div class='title'><h1>${title}</h1><div id='status' class='status'></div></div>${extra}` +
    `<div class='controls'><button class='ghost' data-act='goto' data-v='${ui.tile.mode === 'station' ? 'page-overview' : 'page-forecast'}'>${ui.tile.mode === 'station' ? L('Oversikt', 'Overview') : L('Værvarsel', 'Forecast')} →</button>` +
    `<button class='ghost' data-act='goto' data-v='page-setup' title='${L('Værstasjoner, språk og enheter', 'Stations, language and units')}'>⚙ ${L('Oppsett', 'Setup')}</button>` +
    `<button class='primary' data-act='refresh' id='refreshBtn'>${L('Oppdater', 'Update')}</button></div></header>`;
}
function renderStatus() {
  const el = document.getElementById('status');
  if (!el || !ui.cfg) return;
  const t = dataTime(ui.wx), btn = document.getElementById('refreshBtn');
  if (btn) btn.disabled = !!ui.busy;
  const every = ui.cfg.settings.refreshMinutes;
  el.innerHTML = ui.busy ? `<span class='spin'></span>${L('Henter', 'Fetching')} ${esc(ui.busy)} …` :
    `<span class='dot ${ageSeconds() < Math.max(every, 30) * 60 * 2 ? 'live' : ''}'></span>${isFinite(t) ? L('Oppdatert ', 'Updated ') + esc(fmtAgo(t)) : L('Ingen værdata ennå', 'No weather data yet')}` +
    `<span class='sep'>·</span>${every > 0 ? L(`oppdateres hvert ${every}. minutt`, `updates every ${every} min`) : L('oppdateres bare når du ber om det', 'updates only on request')}` +
    (ui.error ? `<span class='err' title='${esc(ui.error)}'>⚠ ${esc(ui.error)}</span>` : '');
}

// ----- Oversikt -----
function overview() {
  const list = ui.cfg.active.map((s, i) => ({ s, f: ui.wx.get(s.id), color: PALETTE[i % PALETTE.length] }));
  const cards = list.map(({ s, f, color }) => stationCard(s, f, color)).join('');
  return `<div class='scroll'>${header(L('Væroversikt', 'Weather overview'))}<section class='highlights'>${highlights(list)}</section>` +
    `<section class='cards'>${cards}</section>` +
    `<section class='panel compare'><div class='panel-head'><h3>${L('Sammenlign stasjonene – neste 48 timer', 'Compare stations – next 48 hours')}</h3><div class='seg'>` +
    [['temp', L('Temperatur', 'Temperature')], ['wind', L('Vind', 'Wind')], ['precip', L('Nedbør', 'Precipitation')]].map(([k, l]) => `<button class='${ui.compare === k ? 'on' : ''}' data-act='compare' data-v='${k}'>${l}</button>`).join('') +
    `</div></div><div class='legend'>${list.map(x => `<span><i style='background:${x.color}'></i>${esc(x.s.name)}</span>`).join('')}</div><div class='chart' id='compareChart'></div><div class='readout' id='compareReadout'></div></section>` +
    `<section class='panel week'><div class='panel-head'><h3>${L('Uka som kommer – høyeste temperatur og nedbør per dag', 'The week ahead – highest temperature and precipitation per day')}</h3></div>${weekTable(list)}</section>` +
    `<footer>${credit()}</footer></div>`;
}
function stationCard(s, f, color) {
  if (!f) return `<article class='card' data-act='open' data-v='${esc(s.id)}'><div class='card-top'><div><h3>${esc(s.name)}</h3><small>${esc(s.region)}</small></div></div><p class='muted'>${L('Venter på værdata …', 'Waiting for weather data …')}</p></article>`;
  const n = f.now, h = f.hourly, d = f.daily, end = f.hi + 24;
  const rain24 = h.precip.slice(f.hi, end).reduce((a, b) => a + (b || 0), 0);
  return `<article class='card' style='--c:${color}' data-act='open' data-v='${esc(s.id)}' title='${L('Åpne værvarselet', 'Open the forecast')}'>` +
    `<div class='card-top'><div><h3>${esc(s.name)}</h3><small>${esc(s.region)}${s.region ? ' · ' : ''}${L('kl.', '')} ${fmtClock(Date.now() / 1000, f.off)}</small></div>${wxIcon(n.code, n.day, 46)}</div>` +
    `<div class='card-now'><b class='t ${n.temp < 0 ? 'cold' : ''}'>${fmtTemp(n.temp)}</b><div><span>${esc(wxText(n.code))}</span><small>${L('Føles som', 'Feels like')} ${fmtTemp(n.feels)} · ${L('i dag', 'today')} ${fmtTemp(d.min[f.di])} / ${fmtTemp(d.max[f.di])}</small></div></div>` +
    `<div class='spark' data-spark='${esc(s.id)}'></div>` +
    `<div class='card-foot'><span>${windArrow(n.dir, 13)} ${fmtWind(n.wind)} <small>(${fmtWind(n.gust, false)})</small></span><span>💧 ${fmtPrecip(rain24)} <small>${L('neste 24 t', 'next 24 h')}</small></span></div></article>`;
}
function highlights(list) {
  const ok = list.filter(x => x.f);
  if (!ok.length) return '';
  const best = (fn, hi = true) => ok.reduce((a, x) => { const v = fn(x.f); return !isFinite(v) ? a : !a || (hi ? v > a.v : v < a.v) ? { x, v } : a; }, null);
  const rain = x => x.hourly.precip.slice(x.hi, x.hi + 24).reduce((a, b) => a + (b || 0), 0);
  const items = [
    ['🌡', L('Varmest nå', 'Warmest now'), best(f => f.now.temp), v => fmtTemp(v)],
    ['❄', L('Kaldest nå', 'Coldest now'), best(f => f.now.temp, false), v => fmtTemp(v)],
    ['🌬', L('Sterkest vindkast', 'Strongest gusts'), best(f => f.now.gust), v => fmtWind(v)],
    ['☔', L('Mest nedbør', 'Most rain'), best(rain), v => fmtPrecip(v)],
    ['☀', L('Lengst dag', 'Longest day'), best(f => f.daily.daylight[f.di]), v => v > 0 ? fmtDuration(v) : L('mørketid', 'polar night')]
  ];
  return items.map(([ic, label, b, fmt]) => b ? `<div class='hl' data-act='open' data-v='${esc(b.x.s.id)}'><span class='ic'>${ic}</span><div><small>${label}</small><b>${esc(b.x.s.name)}</b></div><em>${fmt(b.v)}</em></div>` : '').join('');
}
function weekTable(list) {
  const ok = list.filter(x => x.f);
  if (!ok.length) return '';
  const f0 = ok[0].f, days = [...Array(7).keys()].map(i => f0.di + i).filter(i => i < f0.daily.time.length);
  const all = ok.flatMap(x => days.map(i => x.f.daily.max[i])).filter(isFinite), lo = Math.min(...all), hi = Math.max(...all);
  const head = `<tr><th></th>${days.map((i, k) => `<th>${k === 0 ? L('I dag', 'Today') : k === 1 ? L('I morgen', 'Tomorrow') : esc(cap(fmtDay(f0.daily.time[i], f0.off, { weekday: 'short', day: 'numeric' })))}</th>`).join('')}</tr>`;
  const rows = ok.map(x => `<tr data-act='open' data-v='${esc(x.s.id)}'><th><i style='background:${x.color}'></i>${esc(x.s.name)}</th>${days.map(i => {
    const t = x.f.daily.max[i], p = x.f.daily.precip[i], k = hi > lo ? (t - lo) / (hi - lo) : .5;
    return `<td style='--k:${k.toFixed(2)}'>${wxIcon(x.f.daily.code[i], true, 22)}<b>${fmtTemp(t)}</b><small>${p >= 0.1 ? fmtPrecip(p) : '&nbsp;'}</small></td>`;
  }).join('')}</tr>`).join('');
  return `<table class='wk'>${head}${rows}</table>`;
}

// ----- Én stasjon -----
function stationView() {
  const s = selected(), f = s && ui.wx.get(s.id);
  const picker = `<nav class='chips'>${ui.cfg.active.map(x => `<button class='${x.id === s?.id ? 'on' : ''}' data-act='station' data-v='${esc(x.id)}'>${esc(x.name)}</button>`).join('')}</nav>`;
  if (!f) return `<div class='scroll'>${header(L('Værvarsel', 'Forecast'), picker)}<div class='empty'>${L('Venter på værdata for ', 'Waiting for weather data for ')}${esc(s?.name || '')} …</div></div>`;
  const n = f.now, d = f.daily, i = f.di;
  return `<div class='scroll'>${header(L('Værvarsel', 'Forecast'), picker)}<div class='stage'>` +
    `<div class='leftcol'><section class='hero'><div class='hero-top'><div><h2>${esc(s.name)}</h2><small>${esc([s.region, s.country].filter(Boolean).join(', '))}${isFinite(f.elevation) ? ` · ${nf(0).format(f.elevation)} ${L('moh.', 'm a.s.l.')}` : ''}</small></div><small class='clock'>${L('Lokal tid', 'Local time')} ${fmtClock(Date.now() / 1000, f.off)}</small></div>` +
    `<div class='hero-now'>${wxIcon(n.code, n.day, 92)}<div><b class='t'>${fmtTemp(n.temp)}</b><span>${esc(wxText(n.code))}</span></div></div>` +
    `<div class='hero-sub'><span>${L('Føles som', 'Feels like')} <b>${fmtTemp(n.feels)}</b></span><span>${L('Høy', 'High')} <b>${fmtTemp(d.max[i])}</b></span><span>${L('Lav', 'Low')} <b>${fmtTemp(d.min[i])}</b></span></div>` +
    `<p class='summary'>${summary(f).map(esc).join(' ')}</p></section>` +
    `<section class='panel days'><h3>${L('7 dager', '7 days')}</h3>${dayList(f)}</section></div>` +
    `<div class='rightcol'><section class='tiles'>${tiles(f)}</section>` +
    `<section class='panel hourly'><div class='panel-head'><h3>${L('Neste 48 timer', 'Next 48 hours')}</h3><div class='readout' id='hourReadout'></div></div><div class='chart' id='hourChart'></div></section></div>` +
    `</div><footer>${credit()}</footer></div>`;
}
function credit() {
  return L('Værdata fra <b>Open-Meteo.com</b> (CC BY 4.0), basert på blant annet MET Norway og ECMWF. Varsler kan avvike fra faktisk vær – sjekk offisielle farevarsler ved behov.',
    'Weather data from <b>Open-Meteo.com</b> (CC BY 4.0), based on MET Norway, ECMWF and other national weather services. Forecasts can differ from actual weather – check official warnings when it matters.');
}
// Kort tekst om hva som skjer de neste timene.
function summary(f) {
  const h = f.hourly, out = [], from = f.hi, to = Math.min(h.time.length, from + 12), off = f.off;
  const wet = k => (h.precip[k] || 0) >= 0.2 || (h.prob[k] || 0) >= 70 && (h.precip[k] || 0) > 0;
  const snowy = k => [56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(h.code[k]);
  if (wet(from)) {
    let k = from; while (k < to && wet(k)) k++;
    out.push(k < to ? L(`Nedbøren gir seg trolig rundt kl. ${fmtHour(h.time[k], off)}.`, `The precipitation should ease around ${fmtClock(h.time[k], off)}.`) : L('Det ser ut til å fortsette med nedbør resten av dagen.', 'Precipitation looks set to continue for the rest of the day.'));
  } else {
    let k = from; while (k < to && !wet(k)) k++;
    out.push(k < to ? (snowy(k) ? L(`Snø ventes fra rundt kl. ${fmtHour(h.time[k], off)}.`, `Snow is expected from around ${fmtClock(h.time[k], off)}.`) : L(`Nedbør ventes fra rundt kl. ${fmtHour(h.time[k], off)}.`, `Rain is expected from around ${fmtClock(h.time[k], off)}.`)) : L('Oppholdsvær de neste 12 timene.', 'Dry for the next 12 hours.'));
  }
  const gust = Math.max(...h.gust.slice(from, to).filter(isFinite));
  if (gust >= 15) out.push(L(`Vindkast opp mot ${fmtWind(gust)} – ${windName(gust).toLowerCase()} i kastene.`, `Gusts up to ${fmtWind(gust)} – ${windName(gust).toLowerCase()} in the gusts.`));
  const temps = h.temp.slice(from, from + 24).filter(isFinite);
  if (f.now.temp > 0.5 && Math.min(...temps) < -0.5) out.push(L('Temperaturen faller under null – fare for glatte veier.', 'The temperature drops below freezing – watch out for icy roads.'));
  const d = f.daily, t0 = d.max[f.di], t1 = d.max[f.di + 1];
  const diff = Math.round(Math.abs(t1 - t0) * (U.temp === 'f' ? 1.8 : 1)) + '°';
  if (isFinite(t0) && isFinite(t1) && Math.abs(t1 - t0) >= 2) out.push(t1 > t0 ? L(`I morgen blir det ${diff} varmere.`, `Tomorrow will be ${diff} warmer.`) : L(`I morgen blir det ${diff} kaldere.`, `Tomorrow will be ${diff} colder.`));
  return out.slice(0, 3);
}
function dayList(f) {
  const d = f.daily, idx = [...Array(7).keys()].map(k => f.di + k).filter(i => i < d.time.length);
  const lo = Math.min(...idx.map(i => d.min[i]).filter(isFinite)), hi = Math.max(...idx.map(i => d.max[i]).filter(isFinite)), span = Math.max(1, hi - lo);
  return `<ol class='daylist'>${idx.map((i, k) => {
    const a = (d.min[i] - lo) / span * 100, b = (d.max[i] - lo) / span * 100;
    const name = k === 0 ? L('I dag', 'Today') : k === 1 ? L('I morgen', 'Tomorrow') : cap(fmtDay(d.time[i], f.off, { weekday: 'long' }));
    return `<li><span class='dn'>${esc(name)}</span>${wxIcon(d.code[i], true, 26)}<span class='pp ${d.prob[i] >= 50 ? 'wet' : ''}'>${d.precip[i] >= 0.1 ? fmtPrecip(d.precip[i]) : ''}</span>` +
      `<span class='lo'>${fmtTemp(d.min[i])}</span><span class='range'><i style='left:${a.toFixed(1)}%;width:${Math.max(4, b - a).toFixed(1)}%;--a:${tempColor(d.min[i])};--b:${tempColor(d.max[i])}'></i></span><span class='hi'>${fmtTemp(d.max[i])}</span>` +
      `<span class='wd' title='${esc(windName(d.wind[i]))}'>${windArrow(d.dir[i], 12)}${fmtWind(d.wind[i], false)}</span></li>`;
  }).join('')}</ol><small class='muted'>${L('Vind: høyeste middelvind', 'Wind: highest mean wind')} (${esc(windUnitLabel())})</small>`;
}
// Farge fra kaldt (blått) til varmt (oransje/rødt) for temperaturen i °C.
function tempColor(c) {
  const stops = [[-20, [120, 140, 255]], [-5, [90, 190, 255]], [5, [94, 217, 193]], [15, [240, 210, 100]], [25, [255, 150, 80]], [35, [255, 90, 90]]];
  if (!isFinite(c)) return '#888';
  let k = stops.findIndex(s => c < s[0]);
  if (k <= 0) return `rgb(${stops[k === 0 ? 0 : stops.length - 1][1].join(',')})`;
  const [t0, c0] = stops[k - 1], [t1, c1] = stops[k], q = (c - t0) / (t1 - t0);
  return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * q)).join(',')})`;
}
function tiles(f) {
  const n = f.now, h = f.hourly, d = f.daily, i = f.di, k = f.hi;
  // Vind
  const wind = `<div class='tile'><h4>${L('Vind', 'Wind')}</h4><div class='wind'>${compassSvg(n.dir, n.wind)}<div><b>${fmtWind(n.wind)}</b><small>${L('Kast', 'Gusts')} ${fmtWind(n.gust)}</small><small>${esc(windName(n.wind))}${isFinite(n.dir) ? L(' fra ', ' from the ') + fromWord(n.dir) : ''}</small></div></div></div>`;
  // Lufttrykk med trend siste 3 timer
  const p3 = h.pressure[k - 3], dp = isFinite(p3) ? n.pressure - p3 : NaN;
  const trend = !isFinite(dp) ? '' : dp >= 1 ? [dp >= 3 ? '⇈' : '↑', L('Stigende – gjerne bedre vær på vei', 'Rising – often better weather ahead')] : dp <= -1 ? [dp <= -3 ? '⇊' : '↓', dp <= -3 ? L('Faller raskt – uvær kan være på vei', 'Falling fast – unsettled weather may be coming') : L('Fallende – ofte mer ustabilt vær', 'Falling – often more unsettled')] : ['→', L('Stabilt', 'Steady')];
  const pressure = `<div class='tile'><h4>${L('Lufttrykk', 'Pressure')}</h4><b>${nf(0).format(n.pressure)} <small>hPa</small></b><small>${trend ? `<span class='trend'>${trend[0]} ${dp > 0 ? '+' : ''}${nf(1, 1).format(dp)} hPa ${L('siste 3 t', 'last 3 h')}</span><br>${trend[1]}` : ''}</small><div class='mini' data-mini='pressure'></div></div>`;
  // Fuktighet
  const dew = dewPoint(n.temp, n.rh);
  const humid = `<div class='tile'><h4>${L('Fuktighet og skyer', 'Humidity and clouds')}</h4><b>${nf(0).format(n.rh)} %</b><small>${L('Duggpunkt', 'Dew point')} ${fmtTemp1(dew)}</small><small>${L('Skydekke', 'Cloud cover')} ${nf(0).format(n.cloud)} %</small><div class='bar'><i style='width:${clamp(n.cloud, 0, 100)}%'></i></div></div>`;
  // UV
  const uvNow = h.uv[k], uvMax = d.uv[i], band = uvBand(uvMax);
  const uv = `<div class='tile'><h4>${L('UV-indeks', 'UV index')}</h4><b>${isFinite(uvNow) ? nf(0).format(uvNow) : '–'} <small>${L('nå', 'now')}</small></b><small>${L('Maks i dag', 'Max today')} ${isFinite(uvMax) ? nf(1, 1).format(uvMax) : '–'} · <span class='${band.cls}'>${esc(band.text)}</span></small>` +
    `<div class='uvscale'><i style='left:${clamp((uvMax || 0) / 11 * 100, 0, 100)}%'></i></div><small>${uvMax >= 3 ? L('Bruk solbeskyttelse midt på dagen.', 'Use sun protection around midday.') : L('Ingen solbeskyttelse nødvendig.', 'No sun protection needed.')}</small></div>`;
  // Sol
  const len = d.daylight[i], prev = d.daylight[i - 1], diff = isFinite(prev) ? len - prev : NaN;
  const polar = len < 60, midnight = len > 86340;
  const sun = `<div class='tile sun'><h4>${L('Sol', 'Sun')}</h4>${polar ? `<b>${L('Mørketid', 'Polar night')}</b><small>${L('Solen kommer ikke over horisonten i dag.', 'The sun stays below the horizon today.')}</small>` : midnight ? `<b>${L('Midnattssol', 'Midnight sun')}</b><small>${L('Solen går ikke ned i dag.', 'The sun does not set today.')}</small>` :
    `<div class='sunarc' data-sun='1'></div><div class='sunrow'><span>↑ ${fmtClock(d.sunrise[i], f.off)}</span><span>↓ ${fmtClock(d.sunset[i], f.off)}</span></div><small>${L('Dagslengde', 'Daylight')} ${fmtDuration(len)}${isFinite(diff) && Math.abs(diff) >= 30 ? ` · <span class='${diff > 0 ? 'up' : 'down'}'>${diff > 0 ? '+' : '−'}${Math.round(Math.abs(diff) / 60)} min</span> ${L('fra i går', 'vs yesterday')}` : ''}</small>`}</div>`;
  // Luft
  const a = f.air, aq = a && isFinite(a.aqi) ? aqiBand(a.aqi) : null;
  const POLLEN = { birch: L('Bjørk', 'Birch'), grass: L('Gress', 'Grass'), alder: L('Or', 'Alder'), mugwort: L('Burot', 'Mugwort') };
  const pollen = a ? a.pollen.filter(([, v]) => v >= 1).map(([k2, v]) => `${POLLEN[k2]} ${v < 10 ? L('lite', 'low') : v < 50 ? L('moderat', 'moderate') : v < 200 ? L('mye', 'high') : L('svært mye', 'very high')}`) : [];
  const air = `<div class='tile'><h4>${L('Luftkvalitet', 'Air quality')}</h4>${aq ? `<b class='${aq.cls}'>${esc(aq.text)}</b><small>${L('Europeisk indeks', 'European index')} ${nf(0).format(a.aqi)} · PM2,5 ${nf(1, 1).format(a.pm25)} · PM10 ${nf(1, 1).format(a.pm10)}</small><small>${pollen.length ? L('Pollen: ', 'Pollen: ') + esc(pollen.join(', ')) : L('Ingen pollen i lufta nå.', 'No pollen in the air right now.')}</small>` : `<b>–</b><small>${L('Ingen data om luftkvalitet for dette stedet.', 'No air quality data for this place.')}</small>`}</div>`;
  return wind + pressure + humid + uv + sun + air;
}
function compassSvg(dir, ms) {
  const marks = [['N', 0], [LANG === 'no' ? 'Ø' : 'E', 90], ['S', 180], [LANG === 'no' ? 'V' : 'W', 270]].map(([t, a]) => { const r = 25, x = 32 + Math.sin(a * Math.PI / 180) * r, y = 32 - Math.cos(a * Math.PI / 180) * r; return `<text x='${x}' y='${y + 3.5}'>${t}</text>`; }).join('');
  const ticks = [...Array(16).keys()].map(k => { const a = k * 22.5 * Math.PI / 180, r1 = k % 4 ? 19 : 17; return `<line x1='${32 + Math.sin(a) * r1}' y1='${32 - Math.cos(a) * r1}' x2='${32 + Math.sin(a) * 21}' y2='${32 - Math.cos(a) * 21}'/>`; }).join('');
  const arrow = isFinite(dir) ? `<g transform='rotate(${dir + 180} 32 32)'><path class='needle' d='M32 14l6 18h-12z'/><line class='tail' x1='32' y1='32' x2='32' y2='48'/></g>` : '';
  return `<svg class='compass' viewBox='0 0 64 64' width='76' height='76' aria-hidden='true'><circle cx='32' cy='32' r='30'/>${ticks}${marks}${arrow}<circle class='hub' cx='32' cy='32' r='2.5'/></svg>`;
}

// ---------- Grafer (SVG tegnet etter faktisk bredde) ----------
function drawCharts() {
  if (!ui.cfg) return;
  if (ui.tile?.mode === 'station') {
    const s = selected(), f = s && ui.wx.get(s.id);
    if (!f) return;
    const host = document.getElementById('hourChart');
    if (host) host.innerHTML = hourChart(f, host.clientWidth || 700);
    const p = root.querySelector("[data-mini='pressure']");
    if (p) p.innerHTML = miniLine(f.hourly.pressure.slice(Math.max(0, f.hi - 24), f.hi + 25), p.clientWidth || 150, 30, Math.min(24, f.hi));
    const sun = root.querySelector('[data-sun]');
    if (sun) sun.innerHTML = sunArc(f, sun.clientWidth || 160);
  } else {
    for (const el of root.querySelectorAll('[data-spark]')) {
      const f = ui.wx.get(el.dataset.spark);
      if (f) el.innerHTML = spark(f, el.clientWidth || 220);
    }
    const host = document.getElementById('compareChart');
    if (host) host.innerHTML = compareChart(host.clientWidth || 900);
  }
}
const polyline = pts => pts.filter(p => isFinite(p[1])).map((p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
function spark(f, w) {
  const hh = 42, h = f.hourly, from = f.hi, to = Math.min(h.time.length, from + 25), t = h.temp.slice(from, to), p = h.precip.slice(from, to);
  const lo = Math.min(...t), hi = Math.max(...t), sp = Math.max(1, hi - lo), x = k => k / (t.length - 1) * (w - 2) + 1, y = v => 4 + (1 - (v - lo) / sp) * (hh - 18);
  const bars = p.map((v, k) => v > 0 ? `<rect class='pbar' x='${x(k) - 1.5}' y='${hh - Math.min(12, v * 4)}' width='3' height='${Math.min(12, v * 4)}'/>` : '').join('');
  return `<svg width='${w}' height='${hh}' viewBox='0 0 ${w} ${hh}' aria-hidden='true'>${bars}<path class='sline' d='${polyline(t.map((v, k) => [x(k), y(v)]))}'/><text class='slbl' x='${w - 2}' y='${hh - 15}' text-anchor='end'>${L('24 t', '24 h')}</text></svg>`;
}
function miniLine(v, w, hh, mark) {
  const ok = v.filter(isFinite);
  if (ok.length < 2) return '';
  const lo = Math.min(...ok), hi = Math.max(...ok), sp = Math.max(1, hi - lo), x = k => k / (v.length - 1) * (w - 2) + 1, y = a => 3 + (1 - (a - lo) / sp) * (hh - 6);
  return `<svg width='${w}' height='${hh}' viewBox='0 0 ${w} ${hh}' aria-hidden='true'><line class='now' x1='${x(mark)}' x2='${x(mark)}' y1='0' y2='${hh}'/><path class='mline past' d='${polyline(v.slice(0, mark + 1).map((a, k) => [x(k), y(a)]))}'/><path class='mline' d='${polyline(v.map((a, k) => [x(k), y(a)]).slice(mark))}'/></svg>`;
}
function sunArc(f, w) {
  const d = f.daily, i = f.di, rise = d.sunrise[i], set = d.sunset[i], now = Date.now() / 1000;
  const ref = now > d.time[i] + 86400 || now < d.time[i] ? f.now.time : now;
  const q = clamp((ref - rise) / (set - rise), 0, 1), hh = 46, r = Math.min(w / 2 - 8, hh - 8), cx = w / 2, cy = hh - 2;
  const px = cx - Math.cos(q * Math.PI) * r, py = cy - Math.sin(q * Math.PI) * r, up = ref > rise && ref < set;
  return `<svg width='${w}' height='${hh}' viewBox='0 0 ${w} ${hh}' aria-hidden='true'><line class='hz' x1='4' x2='${w - 4}' y1='${cy}' y2='${cy}'/><path class='arc' d='M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}'/>` +
    `<path class='arc done' d='M${cx - r} ${cy}A${r} ${r} 0 0 1 ${px.toFixed(1)} ${py.toFixed(1)}'/>${up ? `<circle class='sundot' cx='${px.toFixed(1)}' cy='${py.toFixed(1)}' r='5'/>` : ''}</svg>`;
}
// Timesgraf: temperatur (linje), nedbør (søyler), natt (skygge), ikon og vind hver 3. time.
function hourChart(f, w) {
  const h = f.hourly, from = f.hi, to = Math.min(h.time.length, from + 49), n = to - from;
  if (n < 2) return '';
  const H = 250, top = 40, bottom = 196, pl = 34, pr = 34, x = k => pl + k / (n - 1) * (w - pl - pr);
  const temps = h.temp.slice(from, to).map(tempV), lo = Math.floor(Math.min(...temps) - 1), hi = Math.ceil(Math.max(...temps) + 1), y = v => top + (1 - (v - lo) / (hi - lo)) * (bottom - top - 40);
  const pmax = Math.max(4, ...h.precip.slice(from, to)), py = v => v / pmax * 46;
  let night = '', grid = '', labels = '', winds = '', bars = '';
  for (let k = 0; k < n; k++) {
    const i = from + k, cx = x(k), step = (w - pl - pr) / (n - 1);
    if (h.day[i] === 0) night += `<rect class='night' x='${(cx - step / 2).toFixed(1)}' y='${top - 6}' width='${(step + .5).toFixed(1)}' height='${bottom - top + 6}'/>`;
    const hour = +fmtHour(h.time[i], 0 + f.off).replace(/\D/g, '');
    if (hour === 0 && k > 0) grid += `<line class='midnight' x1='${cx}' x2='${cx}' y1='${top - 6}' y2='${bottom + 30}'/><text class='dayl' x='${cx + 4}' y='${top - 10}'>${esc(fmtDay(h.time[i], f.off, { weekday: 'long' }))}</text>`;
    if (h.precip[i] > 0) bars += `<rect class='pbar' x='${(cx - step * .35).toFixed(1)}' y='${(bottom - py(h.precip[i])).toFixed(1)}' width='${(step * .7).toFixed(1)}' height='${py(h.precip[i]).toFixed(1)}' opacity='${(0.45 + (h.prob[i] || 0) / 200).toFixed(2)}'/>`;
    if (k % 3 === 0) {
      labels += `<text class='hl' x='${cx}' y='${bottom + 14}' text-anchor='middle'>${esc(fmtHour(h.time[i], f.off))}</text><text class='tl' x='${cx}' y='${(y(temps[k]) - 9).toFixed(1)}' text-anchor='middle'>${fmtTemp(h.temp[i])}</text>`;
      winds += `<g transform='translate(${(cx - 6).toFixed(1)} ${bottom + 21})'>${isFinite(h.dir[i]) ? `<path class='wa' transform='rotate(${h.dir[i] + 180} 6 6)' d='M6 0l3.5 10-3.5-2.2-3.5 2.2z'/>` : ''}</g><text class='wl' x='${cx}' y='${bottom + 46}' text-anchor='middle'>${fmtWind(h.wind[i], false)}</text>`;
    }
  }
  const pts = temps.map((v, k) => [x(k), y(v)]), line = polyline(pts);
  const area = `${line}L${x(n - 1)} ${bottom}L${x(0)} ${bottom}Z`;
  const zero = U.temp === 'c' && lo < 0 && hi > 0 ? `<line class='zero' x1='${pl}' x2='${w - pr}' y1='${y(0)}' y2='${y(0)}'/>` : '';
  const hv = ui.hover?.chart === 'hour' ? clamp(Math.round((ui.hover.x - pl) / (w - pl - pr) * (n - 1)), 0, n - 1) : -1;
  const cursor = hv >= 0 ? `<line class='cursor' x1='${x(hv)}' x2='${x(hv)}' y1='${top - 6}' y2='${bottom}'/><circle class='cdot' cx='${x(hv)}' cy='${y(temps[hv])}' r='4'/>` : '';
  const ro = document.getElementById('hourReadout');
  if (ro) {
    const i = from + (hv >= 0 ? hv : 0);
    ro.innerHTML = `<b>${hv >= 0 ? esc(fmtDay(h.time[i], f.off, { weekday: 'short' })) + ' ' + fmtClock(h.time[i], f.off) : L('Nå', 'Now')}</b> ${fmtTemp(h.temp[i])} · ${esc(wxText(h.code[i]))} · 💧 ${fmtPrecip(h.precip[i] || 0)} (${nf(0).format(h.prob[i] || 0)} %) · ${windArrow(h.dir[i], 11)} ${fmtWind(h.wind[i])} (${L('kast', 'gusts')} ${fmtWind(h.gust[i], false)})`;
  }
  return `<svg width='${w}' height='${H}' viewBox='0 0 ${w} ${H}' data-chart='hour' role='img' aria-label='${L('Temperatur og nedbør neste 48 timer', 'Temperature and precipitation for the next 48 hours')}'>` +
    `<defs><linearGradient id='tg' x1='0' x2='0' y1='0' y2='1'><stop offset='0' stop-color='var(--accent)' stop-opacity='.35'/><stop offset='1' stop-color='var(--accent)' stop-opacity='0'/></linearGradient></defs>` +
    `${night}${grid}${zero}<path d='${area}' fill='url(#tg)'/>${bars}<path class='tline' d='${line}'/>${labels}${cursor}${winds}</svg>` + iconStrip(f, from, to, x, w);
}
// Ikonene legges som egen SVG-stripe over grafen, slik at de ikke overlapper temperaturtallene.
function iconStrip(f, from, to, x, w) {
  const h = f.hourly; let g = '';
  for (let k = 0; k < to - from; k += 3) g += `<g transform='translate(${(x(k) - 12).toFixed(1)} 0)'>${wxIcon(h.code[from + k], h.day[from + k] !== 0, 24)}</g>`;
  return `<svg class='istrip' width='${w}' height='26' viewBox='0 0 ${w} 26' aria-hidden='true'>${g}</svg>`;
}
// Sammenligning: én linje (eller søyler for nedbør) per stasjon for de neste 48 timene.
function compareChart(w) {
  const list = ui.cfg.active.map((s, i) => ({ s, f: ui.wx.get(s.id), color: PALETTE[i % PALETTE.length] })).filter(x => x.f);
  if (!list.length) return '';
  const base = list[0].f, t0 = base.hourly.time[base.hi], hours = 49, H = 230, top = 12, bottom = H - 26, pl = 40, pr = 12, x = k => pl + k / (hours - 1) * (w - pl - pr);
  const val = (f, k) => { const i = f.hourly.time.indexOf(t0 + k * 3600); if (i < 0) return NaN; const h = f.hourly; return ui.compare === 'wind' ? windV(h.wind[i]) : ui.compare === 'precip' ? precipV(h.precip[i] || 0) : tempV(h.temp[i]); };
  const all = list.flatMap(x2 => [...Array(hours).keys()].map(k => val(x2.f, k))).filter(isFinite);
  let lo = ui.compare === 'temp' ? Math.floor(Math.min(...all) - 1) : 0, hi = Math.ceil(Math.max(...all, ui.compare === 'precip' ? 1 : 2) + (ui.compare === 'temp' ? 1 : 0));
  if (hi - lo < 4) hi = lo + 4;
  const y = v => top + (1 - (v - lo) / (hi - lo)) * (bottom - top);
  const steps = 4, gl = [...Array(steps + 1).keys()].map(k => lo + (hi - lo) * k / steps);
  let grid = gl.map(v => `<line class='g' x1='${pl}' x2='${w - pr}' y1='${y(v).toFixed(1)}' y2='${y(v).toFixed(1)}'/><text class='al' x='${pl - 6}' y='${(y(v) + 3.5).toFixed(1)}' text-anchor='end'>${nf(ui.compare === 'precip' && hi < 5 ? 1 : 0, 1).format(v)}${ui.compare === 'temp' ? '°' : ''}</text>`).join('');
  for (let k = 0; k < hours; k++) {
    const t = t0 + k * 3600, hr = +fmtHour(t, base.off).replace(/\D/g, '');
    if (k % 6 === 0) grid += `<text class='al' x='${x(k)}' y='${H - 8}' text-anchor='middle'>${esc(fmtHour(t, base.off))}</text>`;
    if (hr === 0 && k) grid += `<line class='midnight' x1='${x(k)}' x2='${x(k)}' y1='${top}' y2='${bottom}'/><text class='dayl' x='${x(k) + 4}' y='${top + 10}'>${esc(fmtDay(t, base.off, { weekday: 'long' }))}</text>`;
  }
  let marks = '';
  if (ui.compare === 'precip') {
    const bw = (w - pl - pr) / hours / list.length * .9;
    list.forEach((it, j) => { for (let k = 0; k < hours; k++) { const v = val(it.f, k); if (v > 0) marks += `<rect x='${(x(k) - (w - pl - pr) / hours / 2 + j * bw).toFixed(1)}' y='${y(v).toFixed(1)}' width='${Math.max(1, bw).toFixed(1)}' height='${(bottom - y(v)).toFixed(1)}' fill='${it.color}' opacity='.85'/>`; } });
  } else list.forEach(it => { marks += `<path d='${polyline([...Array(hours).keys()].map(k => [x(k), y(val(it.f, k))]))}' fill='none' stroke='${it.color}' stroke-width='2.2' stroke-linejoin='round'/>`; });
  const unit = ui.compare === 'wind' ? windUnitLabel() : ui.compare === 'precip' ? (U.precip === 'in' ? 'in' : 'mm') : (U.temp === 'f' ? '°F' : '°C');
  const hv = ui.hover?.chart === 'compare' ? clamp(Math.round((ui.hover.x - pl) / (w - pl - pr) * (hours - 1)), 0, hours - 1) : -1;
  const ro = document.getElementById('compareReadout');
  if (ro) ro.innerHTML = hv < 0 ? `<span class='muted'>${L('Hold musepekeren over grafen for å se verdiene.', 'Hover over the chart to see the values.')} (${esc(unit)})</span>` :
    `<b>${esc(fmtDay(t0 + hv * 3600, base.off, { weekday: 'short' }))} ${fmtClock(t0 + hv * 3600, base.off)}</b> ` + list.map(it => `<span><i style='background:${it.color}'></i>${esc(it.s.name)} ${isFinite(val(it.f, hv)) ? nf(ui.compare === 'temp' || ui.compare === 'wind' ? 0 : 1, 1).format(val(it.f, hv)) : '–'}</span>`).join(' ');
  const cursor = hv >= 0 ? `<line class='cursor' x1='${x(hv)}' x2='${x(hv)}' y1='${top}' y2='${bottom}'/>` : '';
  return `<svg width='${w}' height='${H}' viewBox='0 0 ${w} ${H}' data-chart='compare' role='img' aria-label='${L('Sammenligning av stasjonene', 'Station comparison')}'>${grid}${marks}${cursor}</svg>`;
}
function onHover(e) {
  const svg = e.target.closest?.('svg[data-chart]');
  if (!svg) { if (ui.hover) { ui.hover = null; drawCharts(); } return; }
  const r = svg.getBoundingClientRect();
  ui.hover = { chart: svg.dataset.chart, x: e.clientX - r.left };
  drawCharts();
}

parent.postMessage({ type: 'qanvas.ready' }, '*');
