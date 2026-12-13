// ===================== Oppsett =====================
// Her velger man språk, værstasjoner (søk etter sted, hurtigvalg eller egne koordinater), enheter og hvor ofte
// været skal hentes. Alt lagres i tabellen oppsett, som værsidene leser. Siden er ment å bli liggende.
const root = document.getElementById('app');
const st = { cfg: null, started: false, tab: 'stations', search: '', searching: false, results: null, msg: null, armed: '', sync: '', syncTimer: 0, manual: { name: '', lat: '', lon: '' } };
const tabs = () => [['stations', L('Værstasjoner', 'Weather stations')], ['settings', L('Enheter og oppdatering', 'Units and updates')], ['about', L('Om dataene', 'About the data')]];

addEventListener('message', e => {
  const t = e.data?.type;
  if ((t === 'qanvas.init' || t === 'qanvas.update') && e.data.payload) onPayload(e.data.payload);
});
addEventListener('qanvas-theme', e => { applyTheme(e.detail?.theme || e.detail || null); render(); });
function onPayload(payload) {
  ingestPayload(payload);
  st.cfg = readConfig(); useUnits(st.cfg.settings);
  if (!st.started) { st.started = true; root.addEventListener('click', onClick); root.addEventListener('change', onChange); root.addEventListener('input', onInput); root.addEventListener('keydown', onKey); }
  render();
}
const reload = () => { st.cfg = readConfig(); useUnits(st.cfg.settings); render(); };
const flash = (text, ok = true) => { st.msg = { ok, text }; render(); };
async function save(rows, note, resync = false) {
  try {
    await upsertRows(SRC.config, rows);
    st.cfg = readConfig(); useUnits(st.cfg.settings);
    if (note) st.msg = { ok: true, text: note };
    if (resync) scheduleSync();
  } catch (e) { st.msg = { ok: false, text: errText(e) }; }
  render();
}
// Etter endringer i stasjonene hentes været på nytt (litt forsinket, så flere klikk gir én henting).
function scheduleSync() {
  clearTimeout(st.syncTimer);
  st.sync = 'pending';
  st.syncTimer = setTimeout(async () => {
    try {
      await fetchWeather(st.cfg, label => { st.sync = L('Henter ', 'Fetching ') + label + ' …'; render(); });
      st.sync = 'done';
    } catch (e) { st.sync = 'error:' + errText(e); }
    render();
  }, 1200);
}

// ---------- Visning ----------
function render() {
  document.title = L('Oppsett', 'Setup');
  if (!st.cfg) { root.innerHTML = `<div class='empty'>${L('Laster oppsettet …', 'Loading setup …')}</div>`; return; }
  const keep = [...root.querySelectorAll('[data-keep]')].map(el => [el.dataset.keep, el.scrollTop]);
  const active = document.activeElement, fid = active && active.id;
  const caret = fid && /^(text|search)$/.test(active.type) ? [active.selectionStart, active.selectionEnd] : null;
  const body = st.tab === 'settings' ? settingsTab() : st.tab === 'about' ? aboutTab() : stationsTab();
  const lang = `<label class='lang' title='Language / Språk'><span>🌐 Language / Språk</span><select id='set-lang'>${LANGS.map(([v, l]) => `<option value='${v}'${v === LANG ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  root.innerHTML = `<header class='top'><div class='brand'>${wxIcon(2, true, 44)}<div><h1>${L('Oppsett', 'Setup')} <span class='badge'>${L('VÆRMAL', 'WEATHER TEMPLATE')}</span></h1>` +
    `<p>${L('Velg stedene du vil følge, språk og enheter. Siden kan bli liggende – kom tilbake hit for å legge til eller fjerne værstasjoner.', 'Choose the places you want to follow, language and units. This page can stay – come back here to add or remove weather stations.')}</p></div></div>` +
    `<nav class='links'>${lang}<button class='btn' data-act='goto' data-v='page-overview'>${L('Væroversikt', 'Weather overview')} →</button><button class='btn' data-act='goto' data-v='page-forecast'>${L('Værvarsel', 'Forecast')} →</button></nav></header>` +
    `<nav class='tabs'>${tabs().map(([id, l]) => `<button class='${st.tab === id ? 'active' : ''}' data-act='tab' data-v='${id}'>${l}</button>`).join('')}${syncPill()}</nav>` +
    (st.msg ? `<div class='msg ${st.msg.ok ? 'ok' : 'err'}'>${esc(st.msg.text)}<button class='x' data-act='clearMsg' aria-label='${L('Lukk', 'Close')}'>×</button></div>` : '') +
    `<main class='body' data-keep='body'>${body}</main>`;
  for (const [k, top] of keep) { const el = root.querySelector(`[data-keep='${k}']`); if (el) el.scrollTop = top; }
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); if (caret) { try { el.setSelectionRange(caret[0], caret[1]); } catch { /* */ } } } }
}
function syncPill() {
  if (!st.sync) return '';
  if (st.sync === 'pending') return `<span class='sync'><span class='spin'></span>${L('Henter været for stasjonene …', 'Fetching weather for the stations …')}</span>`;
  if (st.sync === 'done') return `<span class='sync ok'>✓ ${L('Værdata oppdatert', 'Weather data updated')}</span>`;
  if (st.sync.startsWith('error:')) return `<span class='sync err' title='${esc(st.sync.slice(6))}'>⚠ ${L('Fikk ikke hentet været nå', 'Could not fetch the weather now')}</span>`;
  return `<span class='sync'><span class='spin'></span>${esc(st.sync)}</span>`;
}

// ----- Værstasjoner -----
function stationsTab() {
  const cfg = st.cfg, n = cfg.active.length;
  const rows = cfg.stations.map((s, i) => `<li class='${s.active ? '' : 'off'}'>` +
    `<div class='order'><button class='icon' data-act='move' data-v='${esc(s.id)}' data-d='-1' ${i ? '' : 'disabled'} title='${L('Flytt opp', 'Move up')}'>▲</button><button class='icon' data-act='move' data-v='${esc(s.id)}' data-d='1' ${i < cfg.stations.length - 1 ? '' : 'disabled'} title='${L('Flytt ned', 'Move down')}'>▼</button></div>` +
    `<div class='who'><input id='name-${esc(s.id)}' class='name' data-rename='${esc(s.id)}' value='${esc(s.name)}' aria-label='${L('Navn', 'Name')}'><small>${esc([s.region, s.country].filter(Boolean).join(', '))}${s.region || s.country ? ' · ' : ''}${nf(3, 3).format(s.lat)}, ${nf(3, 3).format(s.lon)}</small></div>` +
    `<button class='home ${cfg.home?.id === s.id ? 'on' : ''}' data-act='home' data-v='${esc(s.id)}' title='${L('Hjemsted – vises først i Værvarsel', 'Home – shown first in Forecast')}' ${s.active ? '' : 'disabled'}>★</button>` +
    `<label class='switch' title='${s.active ? L('Aktiv – vises på værsidene', 'Active – shown on the weather pages') : L('Ikke aktiv – skjult', 'Not active – hidden')}'><input type='checkbox' data-toggle='${esc(s.id)}' ${s.active ? 'checked' : ''}><i></i></label>` +
    `<button class='btn small ${st.armed === s.id ? 'danger' : 'quiet'}' data-act='remove' data-v='${esc(s.id)}'>${st.armed === s.id ? L('Fjern?', 'Remove?') : '✕'}</button></li>`).join('');
  const have = new Set(cfg.stations.map(s => s.id));
  const quick = PLACES.filter(p => !have.has(p[0])).map(p => `<button class='chip' data-act='addPlace' data-v='${p[0]}' title='${esc(tx(p[5]))}'>＋ ${esc(tx(p[1]))}</button>`).join('');
  return `<div class='split'><section class='col left' data-keep='left'>` +
    `<h3>${L('Dine værstasjoner', 'Your weather stations')} <small>${L(`${n} aktive av høyst ${MAX_STATIONS}`, `${n} active of at most ${MAX_STATIONS}`)}</small></h3>` +
    (rows ? `<ul class='stations'>${rows}</ul>` : `<p class='muted'>${L('Ingen stasjoner ennå. Søk etter et sted eller bruk hurtigvalgene til høyre.', 'No stations yet. Search for a place or use the quick picks on the right.')}</p>`) +
    `<p class='hint'>${L('★ = hjemsted, som vises først i Værvarsel. Rekkefølgen her er rekkefølgen på værsidene. Skru av en stasjon for å skjule den uten å slette den.', '★ = home, shown first in Forecast. The order here is the order on the weather pages. Switch a station off to hide it without deleting it.')}</p>` +
    `</section><section class='col right' data-keep='right'>` +
    `<h3>${L('Legg til sted', 'Add a place')}</h3><div class='searchbar'><input id='place-search' type='search' value='${esc(st.search)}' placeholder='${L('Søk etter by, tettsted eller fjell …', 'Search for a city, town or mountain …')}'><button class='btn primary' data-act='search' ${st.searching ? 'disabled' : ''}>${st.searching ? L('Søker …', 'Searching …') : L('Søk', 'Search')}</button></div>` +
    results() +
    `<h4>${L('Hurtigvalg', 'Quick picks')}</h4><div class='chips'>${quick || `<span class='muted small'>${L('Alle hurtigvalg er lagt til.', 'All quick picks have been added.')}</span>`}</div>` +
    `<details class='manual'${st.manual.open ? ' open' : ''}><summary>${L('Legg inn koordinater selv', 'Enter coordinates yourself')}</summary><div class='fields'>` +
    `<label>${L('Navn', 'Name')}<input id='m-name' data-m='name' value='${esc(st.manual.name)}' placeholder='${L('F.eks. Hytta', 'E.g. The cabin')}'></label>` +
    `<label>${L('Breddegrad', 'Latitude')}<input id='m-lat' data-m='lat' value='${esc(st.manual.lat)}' placeholder='62.472'></label>` +
    `<label>${L('Lengdegrad', 'Longitude')}<input id='m-lon' data-m='lon' value='${esc(st.manual.lon)}' placeholder='6.155'></label>` +
    `<button class='btn primary' data-act='addManual'>${L('Legg til', 'Add')}</button></div><p class='hint'>${L('Desimalgrader, nord og øst er positive. Tips: høyreklikk et sted i et kart for å kopiere koordinatene. Bruk gjerne et stedsnavn i stedet for en privat adresse.', 'Decimal degrees, north and east are positive. Tip: right-click a place in a map to copy its coordinates. Prefer a place name over a private address.')}</p></details>` +
    `</section></div>`;
}
function results() {
  if (!st.results) return '';
  if (!st.results.length) return `<p class='muted small'>${L('Fant ingen steder med det navnet. Prøv en annen stavemåte, eller legg inn koordinater selv.', 'No places found with that name. Try another spelling, or enter coordinates yourself.')}</p>`;
  return `<ul class='results'>${st.results.map((r, i) => `<li><div><b>${esc(r.name)}</b><small>${esc([r.admin1, r.country].filter(Boolean).join(', '))}${isFinite(r.elevation) && r.elevation > -1000 ? ` · ${nf(0).format(r.elevation)} ${L('moh.', 'm')}` : ''}${r.population > 0 ? ` · ${nf(0).format(r.population)} ${L('innb.', 'people')}` : ''}</small></div>` +
    `<button class='btn small' data-act='addResult' data-v='${i}'>＋ ${L('Legg til', 'Add')}</button></li>`).join('')}</ul>`;
}

// ----- Enheter og oppdatering -----
function settingsTab() {
  const s = st.cfg.settings, opt = (list, cur) => list.map(([v, l]) => `<option value='${v}'${String(v) === String(cur) ? ' selected' : ''}>${esc(tx(l))}</option>`).join('');
  const every = [[0, L('Bare når jeg ber om det', 'Only when I ask')], [15, '15 min'], [30, '30 min'], [60, L('1 time', '1 hour')], [120, L('2 timer', '2 hours')], [180, L('3 timer', '3 hours')]];
  const ex = `${fmtTemp(7.4, true)} · ${fmtWind(5.2)} · ${fmtPrecip(1.2)}`;
  return `<div class='form'>` +
    `<section class='card'><h3>${L('Enheter', 'Units')}</h3><div class='fields'>` +
    `<label>${L('Temperatur', 'Temperature')}<select id='s-temp' data-setting='tempUnit'>${opt(UNITS.temp, s.tempUnit)}</select></label>` +
    `<label>${L('Vind', 'Wind')}<select id='s-wind' data-setting='windUnit'>${opt(UNITS.wind, s.windUnit)}</select></label>` +
    `<label>${L('Nedbør', 'Precipitation')}<select id='s-precip' data-setting='precipUnit'>${opt(UNITS.precip, s.precipUnit)}</select></label></div>` +
    `<p class='hint'>${L('Eksempel', 'Example')}: <b>${esc(ex)}</b></p></section>` +
    `<section class='card'><h3>${L('Oppdatering', 'Updates')}</h3><div class='fields'>` +
    `<label>${L('Hent været hvert', 'Fetch the weather every')}<select id='s-refresh' data-setting='refreshMinutes'>${opt(every, s.refreshMinutes)}</select></label>` +
    `<label>${L('Hjemsted', 'Home')}<select id='s-home' data-setting='home'>${opt(st.cfg.active.map(x => [x.id, x.name]), st.cfg.home?.id || '')}</select></label></div>` +
    `<p class='hint'>${L('Værsidene henter nye data når de vises og dataene er eldre enn dette. Open-Meteo oppdaterer de fleste varsler hver time, så 30 minutter er nok. Uten nett vises sist lagrede værdata.', 'The weather pages fetch new data when shown and the data is older than this. Open-Meteo updates most forecasts every hour, so 30 minutes is enough. Without a connection the last saved weather data is shown.')}</p>` +
    `<button class='btn' data-act='syncNow'>↻ ${L('Hent været nå', 'Fetch the weather now')}</button></section></div>`;
}
function aboutTab() {
  return `<div class='form prose'><section class='card'><h3>${L('Hvor kommer dataene fra?', 'Where does the data come from?')}</h3>` +
    `<p>${L('Værvarsel, luftkvalitet og stedssøk kommer fra <b>Open-Meteo.com</b>, en åpen tjeneste som samler modeller fra blant annet Meteorologisk institutt (MET Norway), ECMWF og DWD. Det trengs ingen API-nøkkel. Dataene er lisensiert under CC BY 4.0 – oppgi Open-Meteo som kilde hvis du deler dem videre.', 'Forecasts, air quality and place search come from <b>Open-Meteo.com</b>, an open service that combines models from the Norwegian Meteorological Institute (MET Norway), ECMWF, DWD and others. No API key is needed. The data is licensed under CC BY 4.0 – credit Open-Meteo if you share it.')}</p>` +
    `<p>${L('Malen inneholder lagrede værdata, så den virker også første gang uten nett. Datoene i de lagrede dataene viser når de ble hentet.', 'The template contains saved weather data, so it also works the first time without a connection. The dates in the saved data show when it was fetched.')}</p></section>` +
    `<section class='card'><h3>${L('Datakildene i malen', 'The data sources in the template')}</h3><ul>` +
    `<li><b>${L('Værvarsel', 'Forecast')}</b> – ${L('nåvær, timesvarsel (48 t) og 7-dagersvarsel for alle aktive stasjoner, pluss gårsdagen for trender.', 'current weather, hourly (48 h) and 7-day forecasts for all active stations, plus yesterday for trends.')}</li>` +
    `<li><b>${L('Luftkvalitet', 'Air quality')}</b> – ${L('europeisk luftkvalitetsindeks, svevestøv og pollen (pollen bare i Europa og i sesongen).', 'European air quality index, particulate matter and pollen (pollen only in Europe and in season).')}</li>` +
    `<li><b>${L('Stedssøk', 'Place search')}</b> – ${L('brukes bare når du søker her på Oppsett.', 'only used when you search here on Setup.')}</li>` +
    `<li><b>${L('Oppsett', 'Setup')}</b> – ${L('en innebygd tabell med stasjonene og innstillingene dine.', 'an embedded table with your stations and settings.')}</li></ul></section>` +
    `<section class='card'><h3>${L('Personvern', 'Privacy')}</h3><p>${L('Bare koordinatene til stasjonene sendes til Open-Meteo. Bruk gjerne et stedsnavn eller omtrentlige koordinater i stedet for adressen til et privat hjem.', 'Only the station coordinates are sent to Open-Meteo. Prefer a place name or approximate coordinates over the address of a private home.')}</p>` +
    `<p>${L('Værvarsler kan avvike fra faktisk vær. Ved farlig vær: følg offisielle farevarsler.', 'Forecasts can differ from actual weather. In dangerous weather: follow official warnings.')}</p></section></div>`;
}

// ---------- Handlinger ----------
function nextSort() { return Math.max(0, ...st.cfg.stations.map(s => s.sort)) + 10; }
function uniqueId(base) { let id = slug(base), k = 2; while (st.cfg.stations.some(s => s.id === id)) id = `${slug(base)}-${k++}`; return id; }
async function addStation(s) {
  const dupe = st.cfg.stations.find(x => Math.abs(x.lat - s.lat) < 0.01 && Math.abs(x.lon - s.lon) < 0.01);
  if (dupe) return flash(L(`${dupe.name} ligger allerede i listen.`, `${dupe.name} is already in the list.`), false);
  const on = st.cfg.active.length < MAX_STATIONS;
  await save([stationRow({ ...s, sort: nextSort(), active: on })], on ? L(`La til ${s.name}.`, `Added ${s.name}.`) : L(`La til ${s.name}, men skrudde den av – du kan ha høyst ${MAX_STATIONS} aktive stasjoner.`, `Added ${s.name}, but switched it off – you can have at most ${MAX_STATIONS} active stations.`), on);
}
async function search() {
  const text = st.search.trim();
  if (text.length < 2) return flash(L('Skriv minst to bokstaver.', 'Type at least two letters.'), false);
  st.searching = true; st.msg = null; render();
  try {
    await qanvas.parameters.setMany({ [PARAM.search]: text, [PARAM.searchLang]: LANG === 'no' ? 'nb' : 'en' });
    const before = stamp(SRC.geo);
    await qanvas.sources.refresh(SRC.geo);
    if (!await waitFor(() => stamp(SRC.geo) !== before, 30000)) throw new Error(L('Fikk ikke svar fra stedssøket. Sjekk nettforbindelsen, eller legg inn koordinater selv.', 'No answer from the place search. Check the connection, or enter coordinates yourself.'));
    st.results = rowsOf(Q.sources[SRC.geo]).filter(r => r.name && isFinite(num(r.latitude)) && isFinite(num(r.longitude)))
      .map(r => ({ name: String(r.name), lat: num(r.latitude), lon: num(r.longitude), country: String(r.country || r.country_code || ''), cc: String(r.country_code || ''), admin1: String(r.admin1 || ''), tz: String(r.timezone || ''), elevation: num(r.elevation), population: num(r.population) }));
  } catch (e) { st.msg = { ok: false, text: errText(e) }; }
  st.searching = false; render();
}
async function onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (act !== 'remove') st.armed = '';
  if (act === 'tab') { st.tab = v; st.msg = null; render(); }
  else if (act === 'clearMsg') { st.msg = null; render(); }
  else if (act === 'goto') qanvas.setup.goToPage(v).catch(err => flash(errText(err), false));
  else if (act === 'search') search();
  else if (act === 'addResult') { const r = st.results?.[+v]; if (r) await addStation({ id: uniqueId(r.name), name: r.name, lat: r.lat, lon: r.lon, country: r.cc || r.country, region: r.admin1 || r.country, tz: r.tz, elevation: r.elevation }); }
  else if (act === 'addPlace') { const s = placeStation(v); if (s) await addStation(s); }
  else if (act === 'addManual') {
    const lat = num(st.manual.lat), lon = num(st.manual.lon), name = st.manual.name.trim() || L('Mitt sted', 'My place');
    if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) return flash(L('Breddegrad må være mellom −90 og 90, og lengdegrad mellom −180 og 180.', 'Latitude must be between −90 and 90, and longitude between −180 and 180.'), false);
    st.manual = { name: '', lat: '', lon: '', open: true };
    await addStation({ id: uniqueId(name), name, lat, lon, country: '', region: L('egne koordinater', 'own coordinates') });
  }
  else if (act === 'remove') {
    if (st.armed !== v) { st.armed = v; render(); return; }
    st.armed = '';
    const s = st.cfg.stations.find(x => x.id === v);
    try { await deleteRows(SRC.config, ['station:' + v]); reload(); flash(L(`Fjernet ${s?.name || ''}.`, `Removed ${s?.name || ''}.`)); scheduleSync(); } catch (err) { flash(errText(err), false); }
  }
  else if (act === 'home') await save([settingRow('home', v)], L('Hjemsted er endret.', 'Home has been changed.'));
  else if (act === 'move') {
    const list = [...st.cfg.stations], i = list.findIndex(s => s.id === v), j = i + Number(el.dataset.d);
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    await save(list.map((s, k) => stationRow({ ...s, sort: (k + 1) * 10 })), '', true);
  }
  else if (act === 'syncNow') scheduleSync();
}
async function onChange(e) {
  const t = e.target;
  if (t.id === 'set-lang') {
    const lang = t.value === 'no' ? 'no' : 'en';
    const rows = relabelRows(lang);
    setLang(lang);
    await save([settingRow('language', lang), ...rows], L('Språket er endret. Sidenavnene i Qanvas endres ikke.', 'The language has been changed. Page names in Qanvas are not changed.'));
  } else if (t.dataset.toggle) {
    const s = st.cfg.stations.find(x => x.id === t.dataset.toggle);
    if (!s) return;
    if (t.checked && st.cfg.active.length >= MAX_STATIONS) { t.checked = false; return flash(L(`Du kan ha høyst ${MAX_STATIONS} aktive stasjoner.`, `You can have at most ${MAX_STATIONS} active stations.`), false); }
    await save([stationRow({ ...s, active: t.checked })], '', true);
  } else if (t.dataset.rename) {
    const s = st.cfg.stations.find(x => x.id === t.dataset.rename), name = t.value.trim();
    if (s && name && name !== s.name) await save([stationRow({ ...s, name })], L('Navnet er endret.', 'The name has been changed.'));
  } else if (t.dataset.setting) {
    await save([settingRow(t.dataset.setting, t.value)], L('Lagret.', 'Saved.'));
  }
}
function onInput(e) {
  const t = e.target;
  if (t.id === 'place-search') st.search = t.value;
  else if (t.dataset.m) { st.manual[t.dataset.m] = t.value; st.manual.open = true; }
}
function onKey(e) {
  if (e.key === 'Enter' && e.target.id === 'place-search') { e.preventDefault(); search(); }
  else if (e.key === 'Enter' && e.target.dataset.rename) e.target.blur();
}

parent.postMessage({ type: 'qanvas.ready' }, '*');
