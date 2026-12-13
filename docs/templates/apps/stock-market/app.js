// ===================== Kurser =====================
// Samme app brukes på Oversikt (flere børser) og på én side per børs.
// Flisens egen tilstand (qanvas.setup.state) bestemmer hva den viser:
//   { mode: 'overview', markets: ['oslo', 'usa'] }  – felles oversikt (tom liste = alle aktive børser)
//   { mode: 'market', market: 'oslo' }              – én børs
// Børser, symboler og «Oppdater hver» leses fra tabellen oppsett (se Oppsett-siden).
const ui = {
  cfg: null, tile: null, filter: 'all', search: '', sort: 'change', selected: '', view: '', menu: false, pickMarkets: false, removeArmed: false,
  refreshing: false, progress: '', error: '', missing: [], lastRefresh: null, nextAt: 0, started: false,
  ta: { period: '1y', overlays: { sma20: false, sma50: true, sma200: true, bb: true }, error: '', added: null }
};

addEventListener('message', e => {
  const t = e.data?.type;
  if ((t === 'qanvas.init' || t === 'qanvas.update') && e.data.payload) onPayload(e.data.payload);
});
addEventListener('qanvas-theme', e => { applyTheme(e.detail?.theme || e.detail || null); render(); });

function onPayload(payload) {
  ingestPayload(payload);
  ui.cfg = readConfig();
  if (!ui.started) start();
  render();
}

async function start() {
  ui.started = true;
  bind();
  let saved = null;
  try { saved = await qanvas.setup.state.get(); } catch { saved = null; }
  ui.tile = normalizeTile(saved);
  render();
  refresh(true);
  setInterval(tick, 1000);
}

function normalizeTile(s) {
  if (s && s.mode === 'market' && s.market) return { mode: 'market', market: String(s.market) };
  if (s && s.mode === 'overview') return { mode: 'overview', markets: Array.isArray(s.markets) ? s.markets.map(String) : [] };
  // Ingen lagret tilstand: en side som heter det samme som en børs viser den børsen, ellers felles oversikt.
  const page = String(Q.context.pageName || '').trim().toLowerCase();
  const m = ui.cfg?.markets.find(x => x.name.toLowerCase() === page);
  return m ? { mode: 'market', market: m.id } : { mode: 'overview', markets: [] };
}
async function saveTile() {
  try { await qanvas.setup.state.set(ui.tile); } catch (e) { /* bare i minnet, f.eks. i eksportert nettside */ }
}

// ---------- Hva vises ----------
const isOverview = () => ui.tile?.mode !== 'market';
const pageMarket = () => ui.tile?.mode === 'market' ? marketById(ui.cfg, ui.tile.market) : null;
function shownMarkets() {
  if (!ui.cfg || !ui.tile) return [];
  if (!isOverview()) { const m = pageMarket(); return m && m.active ? [m] : []; }
  const act = activeMarkets(ui.cfg), pick = ui.tile.markets || [];
  const chosen = pick.length ? act.filter(m => pick.includes(m.id)) : act;
  return chosen.length ? chosen : act;
}
function visibleMarkets() {
  const ms = shownMarkets();
  return isOverview() && ui.filter !== 'all' ? ms.filter(m => m.id === ui.filter) : ms;
}
function rowsFor(markets) {
  const out = [];
  for (const m of markets) for (const s of m.symbols) {
    if (!s.active) continue;
    const q = Q.quotes.get(s.symbol);
    out.push({ ...(q || { symbol: s.symbol, price: NaN, pct: NaN, series: [] }), symbol: s.symbol, ticker: tickerOf(s.symbol), name: s.name || q?.longName || s.symbol, role: s.role, market: m, missing: !q });
  }
  return out;
}
const isIndexKpi = r => r.role === 'kpi' && (r.type === 'INDEX' || r.symbol.startsWith('^') || r.missing);
const listRows = () => rowsFor(visibleMarkets()).filter(r => !isIndexKpi(r));
const findRow = symbol => rowsFor(shownMarkets()).find(r => r.symbol === symbol);

// ---------- Oppdatering ----------
const intervalMs = () => Math.max(0, ui.cfg?.settings.refreshMinutes || 0) * 60000;
function tick() {
  if (ui.refreshing || !ui.cfg) return renderStatus();
  const ms = intervalMs();
  if (ms && Date.now() >= ui.nextAt && shownMarkets().some(m => marketOpen(m))) refresh(false);
  renderStatus();
}
async function refresh(all) {
  if (ui.refreshing || !ui.cfg) return;
  const markets = shownMarkets().filter(m => all || marketOpen(m));
  ui.nextAt = Date.now() + (intervalMs() || 3600000);
  if (!markets.length) { renderStatus(); return; }
  const symbols = markets.flatMap(m => m.symbols.filter(s => s.active).map(s => s.symbol));
  const fx = markets.some(m => m.currency !== 'NOK') ? fxSymbolsFor(ui.cfg, symbols) : [];
  ui.refreshing = true; ui.error = ''; ui.progress = L('Henter kurser …', 'Fetching prices …'); renderStatus();
  try {
    const { missing } = await fetchQuotes([...symbols, ...fx], (done, total) => { ui.progress = total > 1 ? L(`Henter kurser … ${done} av ${total}`, `Fetching prices … ${done} of ${total}`) : L('Henter kurser …', 'Fetching prices …'); renderStatus(); render(); });
    ui.missing = missing.filter(s => symbols.includes(s) && !Q.quotes.has(s));
    ui.lastRefresh = new Date();
  } catch (e) {
    ui.error = errText(e);
  }
  ui.refreshing = false; ui.progress = '';
  ui.nextAt = Date.now() + (intervalMs() || 3600000);
  render();
}

// ---------- Hendelser ----------
function bind() {
  $('#interval').onchange = async e => {
    const v = +e.target.value;
    ui.cfg.settings.refreshMinutes = v; ui.nextAt = Date.now() + (v * 60000 || 3600000); renderStatus();
    try { await upsertRows(SRC.config, [settingRow('refreshMinutes', v)]); } catch (err) { ui.error = errText(err); renderStatus(); }
  };
  $('#refreshNow').onclick = () => refresh(true);
  $('#search').oninput = e => { ui.search = e.target.value.trim().toLowerCase(); renderList(); };
  document.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { ui.sort = b.dataset.sort; renderList(); });
  $('#list').onclick = e => { const row = e.target.closest('[data-symbol]'); if (row) select(row.dataset.symbol); };
  $('#list').onkeydown = e => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const items = [...document.querySelectorAll('#list [data-symbol]')], i = items.findIndex(x => x.dataset.symbol === ui.selected);
    const next = items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) { select(next.dataset.symbol); document.querySelector(`#list [data-symbol="${CSS.escape(next.dataset.symbol)}"]`)?.focus(); }
  };
  document.addEventListener('click', onAction);
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.pickMarket != null) { el.checked ? addOverviewMarket(el.value) : removeOverviewMarket(el.value); }
    if (el.id === 'pageMarket' && el.value) { ui.tile = { mode: 'market', market: el.value }; ui.menu = false; ui.selected = ''; saveTile(); render(); refresh(true); }
  });
  let t = 0;
  addEventListener('resize', () => { clearTimeout(t); t = setTimeout(renderDetail, 120); });
}
function select(symbol) { ui.selected = symbol; renderList(); renderDetail(); }

async function onAction(e) {
  const el = e.target.closest('[data-act]');
  if (!el) { if (ui.menu && !e.target.closest('.menu')) { ui.menu = false; renderTop(); } return; }
  const act = el.dataset.act, v = el.dataset.v;
  if (act === 'filter') { ui.filter = v; ui.search = ''; $('#search').value = ''; ui.selected = ''; closeTa(false); render(); }
  else if (act === 'kpi') { if (isOverview() && el.dataset.market && ui.filter === 'all') { ui.filter = el.dataset.market; ui.selected = ''; render(); } else if (v) select(v); }
  else if (act === 'pickMarkets') { ui.pickMarkets = !ui.pickMarkets; renderChips(); }
  else if (act === 'menu') { ui.menu = !ui.menu; ui.removeArmed = false; renderTop(); }
  else if (act === 'goto') await goPage(v, el.dataset.name);
  else if (act === 'removePage') {
    if (!ui.removeArmed) { ui.removeArmed = true; render(); return; }
    try { await qanvas.setup.removeOwnPage(); } catch (err) { ui.removeArmed = false; ui.error = errText(err); render(); }
  }
  else if (act === 'addPreset') addPreset(v);
  else if (act === 'ta') openTa();
  else if (act === 'taBack') closeTa();
  else if (act === 'taPeriod') { ui.ta.period = v; renderDetail(); }
  else if (act === 'taOverlay') { ui.ta.overlays[v] = !ui.ta.overlays[v]; renderDetail(); }
}
// Sidenavn er på engelsk og kan endres av brukeren, så vi prøver side-id først (page-setup, page-overview,
// page-<børs-id>) og deretter navnet. Først når begge feiler, vises en feilmelding.
async function goPage(id, name) {
  const tries = [id, name].filter((x, i, a) => x && a.indexOf(x) === i);
  let last = null;
  for (const t of tries) {
    try { await qanvas.setup.goToPage(t); return; } catch (err) { last = err; }
  }
  const shown = name || id;
  ui.error = id === 'page-setup' ? errText(last) : L(`Fant ingen side som heter «${shown}». Dupliser en børsside og gi den dette navnet, eller velg felles oversikt.`, `No page called "${shown}" was found. Duplicate a market page and give it this name, or choose the shared overview.`);
  renderStatus();
}
const gotoSetup = (label, cls = '') => `<button type="button"${cls ? ` class="${cls}"` : ''} data-act="goto" data-v="page-setup" data-name="${esc(L('Oppsett', 'Setup'))}">${label}</button>`;
const gotoOverview = (label, cls = '') => `<button type="button"${cls ? ` class="${cls}"` : ''} data-act="goto" data-v="page-overview" data-name="${esc(L('Oversikt', 'Overview'))}">${label}</button>`;
async function addOverviewMarket(id) {
  const act = activeMarkets(ui.cfg).map(m => m.id), cur = ui.tile.markets?.length ? ui.tile.markets : act;
  ui.tile.markets = act.filter(x => x === id || cur.includes(x));
  if (ui.tile.markets.length === act.length) ui.tile.markets = [];
  await saveTile(); render(); refresh(true);
}
async function removeOverviewMarket(id) {
  const act = activeMarkets(ui.cfg).map(m => m.id), cur = ui.tile.markets?.length ? ui.tile.markets : act;
  const next = cur.filter(x => x !== id);
  if (!next.length) { ui.error = L('Minst én børs må være med i oversikten.', 'At least one market must be included in the overview.'); render(); return; }
  ui.tile.markets = next;
  if (ui.filter === id) ui.filter = 'all';
  await saveTile(); render();
}
async function addPreset(id) {
  const existing = marketById(ui.cfg, id);
  try {
    if (existing) await upsertRows(SRC.config, [marketRow({ ...existing, active: true })]);
    else await upsertRows(SRC.config, presetRows(id, (ui.cfg.markets.length + 1) * 10));
    ui.cfg = readConfig(); render(); refresh(true);
  } catch (e) { ui.error = errText(e); render(); }
}

// ---------- Visning ----------
function render() {
  if (!ui.cfg || !ui.tile) return;
  renderStatic(); renderTop(); renderBanner(); renderChips();
  const empty = emptyState();
  $('#main').classList.toggle('hidden', !!empty);
  $('#index').classList.toggle('hidden', !!empty);
  if (empty) { $('#index').innerHTML = ''; renderEmpty(empty); renderStatus(); return; }
  $('#app').querySelector('.center')?.remove();
  if (!ui.selected || !findRow(ui.selected)) ui.selected = listRows().find(r => !r.missing)?.symbol || listRows()[0]?.symbol || '';
  renderIndex(); renderStatus(); renderList(); renderDetail();
}

// Faste tekster i index.html settes på nytt ved hver visning, siden språket kan byttes mens appen kjører.
function renderStatic() {
  const set = (sel, f) => { const el = $(sel); if (el) f(el); };
  set('#intervalLabel', el => { el.textContent = L('Oppdater hver', 'Update every'); });
  set('#refreshNow', el => { el.textContent = L('Oppdater nå', 'Update now'); });
  set('#chips', el => el.setAttribute('aria-label', L('Børser', 'Markets')));
  set('#search', el => { el.placeholder = L('Søk etter navn eller ticker', 'Search by name or ticker'); el.setAttribute('aria-label', L('Søk', 'Search')); });
  set('.sorts', el => el.setAttribute('aria-label', L('Sorter', 'Sort')));
  const sorts = { change: L('Endring', 'Change'), turnover: L('Omsetning', 'Turnover'), name: L('Navn', 'Name') };
  document.querySelectorAll('[data-sort]').forEach(b => { if (sorts[b.dataset.sort]) b.textContent = sorts[b.dataset.sort]; });
  set('#list', el => el.setAttribute('aria-label', L('Kurser', 'Quotes')));
  set('#footer', el => { el.textContent = L('Kurser fra Yahoo Finance via et uoffisielt API. De kan være forsinket (ofte ca. 15 minutter) og kan ha feil. Dette er ikke investeringsråd – sjekk kursen hos megleren før du handler. Klokkeslett vises i norsk tid.', 'Prices from Yahoo Finance via an unofficial API. They may be delayed (often about 15 minutes) and may contain errors. This is not investment advice – check the price with your broker before trading. Times are shown in Norwegian time.'); });
}

function renderTop() {
  const m = pageMarket(), title = isOverview() ? L('Kursoversikt', 'Market overview') : (m?.name || L('Kurser', 'Quotes'));
  document.title = title;
  $('#title').textContent = title;
  const sel = $('#interval'), cur = ui.cfg.settings.refreshMinutes;
  const choices = REFRESH_CHOICES.includes(cur) ? REFRESH_CHOICES : [...REFRESH_CHOICES, cur].sort((a, b) => a - b);
  const html = choices.map(v => `<option value="${v}"${v === cur ? ' selected' : ''}>${v ? v + ' min' : L('Av', 'Off')}</option>`).join('');
  if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
  sel.value = String(cur);
  const markets = ui.cfg.markets;
  $('#pagePicker').innerHTML = `<span class="menu-wrap"><button type="button" class="btn" data-act="menu" aria-expanded="${ui.menu}" title="${esc(L('Valg for denne siden', 'Options for this page'))}">⋯</button>${ui.menu ? `<div class="menu">
      ${isOverview() ? '' : `<label>${L('Børs på denne siden', 'Market on this page')}<select id="pageMarket">${markets.map(x => `<option value="${esc(x.id)}"${x.id === ui.tile.market ? ' selected' : ''}>${esc(x.name)}${x.active ? '' : L(' (ikke aktiv)', ' (not active)')}</option>`).join('')}</select></label>`}
      ${gotoSetup(L('Gå til Oppsett', 'Go to Setup'))}
      ${isOverview() ? '' : gotoOverview(L('Gå til Oversikt', 'Go to Overview'))}
      <button type="button" class="danger" data-act="removePage">${ui.removeArmed ? L('Klikk igjen for å fjerne siden', 'Click again to remove the page') : L('Fjern denne siden', 'Remove this page')}</button>
    </div>` : ''}</span>`;
}

function renderBanner() {
  let html = '';
  const m = pageMarket();
  if (!isOverview() && m?.active && ui.cfg.settings.viewMode === 'overview') {
    html = `<div class="banner"><span class="grow">${L(`Du har valgt <b>felles oversikt</b> i Oppsett, så denne siden for ${esc(m.name)} trengs ikke. Du kan beholde den eller fjerne den.`, `You have chosen <b>shared overview</b> in Setup, so this page for ${esc(m.name)} is not needed. You can keep it or remove it.`)}</span>` +
      `${gotoOverview(L('Gå til oversikten', 'Go to the overview'), 'btn')}<button type="button" class="btn danger" data-act="removePage">${ui.removeArmed ? L('Klikk igjen for å fjerne', 'Click again to remove') : L('Fjern denne siden', 'Remove this page')}</button></div>`;
  }
  if (ui.missing.length) {
    const list = ui.missing.slice(0, 8).map(s => `<b>${esc(s)}</b>`).join(', '), more = ui.missing.length - 8;
    html += `<div class="banner warn"><span class="grow">${L(`Fikk ingen kurs for ${list}${more > 0 ? ` og ${more} til` : ''}. Sjekk kodene på Oppsett-siden.`, `No price received for ${list}${more > 0 ? ` and ${more} more` : ''}. Check the codes on the Setup page.`)}</span>${gotoSetup(L('Til Oppsett', 'To Setup'), 'btn')}</div>`;
  }
  $('#banner').innerHTML = html;
}

function renderChips() {
  const host = $('#chips');
  if (!isOverview()) { host.innerHTML = ''; return; }
  const act = activeMarkets(ui.cfg), shown = shownMarkets();
  if (act.length < 2 && !ui.pickMarkets) { host.innerHTML = ''; return; }
  const chip = (id, label, m) => `<button type="button" class="chip filter${ui.filter === id ? ' on' : ''}" data-act="filter" data-v="${esc(id)}">${m ? `<span class="dot ${marketOpen(m) ? 'open' : 'closed'}"></span>` : ''}${esc(label)}</button>`;
  host.innerHTML = `<span class="lbl">${L('Vis', 'Show')}</span>${chip('all', L('Alle', 'All'))}${shown.map(m => chip(m.id, m.name, m)).join('')}<span class="sep"></span>` +
    `<span class="menu-wrap"><button type="button" class="chip" data-act="pickMarkets" aria-expanded="${ui.pickMarkets}">${L('Velg børser i oversikten', 'Choose markets for the overview')} ▾</button>${ui.pickMarkets ? `<div class="menu">${act.map(m => `<label class="check"><input type="checkbox" data-pick-market value="${esc(m.id)}"${shown.includes(m) ? ' checked' : ''}> ${esc(m.name)}</label>`).join('')}<small>${L('Flere børser legges til på Oppsett-siden.', 'More markets are added on the Setup page.')}</small></div>` : ''}</span>`;
}

function emptyState() {
  if (isOverview()) return activeMarkets(ui.cfg).length ? null : { kind: 'none' };
  const m = pageMarket();
  if (!m) return { kind: 'unknown' };
  if (!m.active) return { kind: 'inactive', m };
  if (!m.symbols.some(s => s.active)) return { kind: 'nosymbols', m };
  return null;
}
function renderEmpty(st) {
  let box = $('#app').querySelector('.center');
  if (!box) { box = document.createElement('div'); box.className = 'center'; $('#app').insertBefore(box, $('#footer')); }
  const id = ui.tile.market, preset = PRESETS[id], select = `<label>${L('Eller velg børs for denne siden', 'Or choose a market for this page')} <select id="pageMarket"><option value="">${L('Velg …', 'Choose …')}</option>${ui.cfg.markets.filter(m => m.active).map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></label>`;
  const remove = `<button type="button" class="btn danger" data-act="removePage">${ui.removeArmed ? L('Klikk igjen for å fjerne siden', 'Click again to remove the page') : L('Fjern denne siden', 'Remove this page')}</button>`;
  const toSetup = gotoSetup(L('Gå til Oppsett', 'Go to Setup'), 'primary');
  let html;
  if (st.kind === 'none') html = `<h2>${L('Ingen børser er valgt ennå', 'No markets have been chosen yet')}</h2><p>${L('Gå til Oppsett og legg til et ferdig oppsett (Oslo Børs, USA, Råvarer, Valuta eller Krypto) eller en egen børs.', 'Go to Setup and add a ready-made setup (Oslo Børs, USA, Commodities, Currencies or Crypto) or your own market.')}</p><div class="acts">${toSetup}</div>`;
  else if (st.kind === 'nosymbols') html = `<h2>${L(`${esc(st.m.name)} har ingen valgte symboler`, `${esc(st.m.name)} has no symbols selected`)}</h2><p>${L('Velg aksjer eller andre symboler for denne børsen på Oppsett-siden.', 'Choose shares or other symbols for this market on the Setup page.')}</p><div class="acts">${toSetup}${remove}</div>`;
  else {
    const name = st.m?.name || tx(preset?.name) || id;
    html = `<h2>${L(`${esc(name)} er ikke lagt til`, `${esc(name)} has not been added`)}</h2><p>${esc(tx(preset?.note) || L('Denne siden viser en børs som ikke er i bruk.', 'This page shows a market that is not in use.'))} ${L('Legg den til, velg en annen børs for siden, eller fjern siden.', 'Add it, choose another market for the page, or remove the page.')}</p>` +
      `<div class="acts">${preset || st.m ? `<button type="button" class="primary" data-act="addPreset" data-v="${esc(id)}">${L(`Legg til ${esc(name)}`, `Add ${esc(name)}`)}</button>` : ''}${remove}</div>${select}`;
  }
  box.innerHTML = `<div class="card-empty">${html}</div>`;
}

function renderStatus() {
  if (!ui.cfg || !ui.tile) return;
  const ms = shownMarkets();
  const openCount = ms.filter(m => marketOpen(m)).length;
  const marketsTxt = ms.length === 1 ? `<span class="dot ${marketOpen(ms[0]) ? 'open' : 'closed'}"></span><span>${marketOpen(ms[0]) ? L('Åpen', 'Open') : L('Stengt', 'Closed')} · ${esc(hoursText(ms[0]))}</span>`
    : `<span>${L(`${openCount} av ${ms.length} børser åpne`, `${openCount} of ${ms.length} markets open`)}</span>`;
  const updated = ui.lastRefresh ? ui.lastRefresh.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' }) : L('lagrede kurser', 'saved prices');
  let next;
  if (ui.refreshing) next = `<span class="progress">${esc(ui.progress)}</span>`;
  else if (!intervalMs()) next = L('Automatisk oppdatering er av', 'Automatic update is off');
  else if (!ms.some(m => marketOpen(m))) next = L('Stengt – automatisk oppdatering venter', 'Closed – automatic update is waiting');
  else { const s = Math.max(0, Math.round((ui.nextAt - Date.now()) / 1000)), left = s >= 60 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : s + ' s'; next = L(`Neste oppdatering om ${left}`, `Next update in ${left}`); }
  $('#status').innerHTML = `${marketsTxt}<span class="sep">·</span><span>${L('Oppdatert', 'Updated')} ${esc(updated)}</span><span class="sep">·</span><span>${next}</span>` + (ui.error ? `<span class="err">${esc(ui.error)}</span>` : '');
  $('#refreshNow').disabled = ui.refreshing;
}

function kpiCard(label, value, sub, subCls, attrs = '', extra = '') {
  return `<div class="kpi${attrs ? ' link' : ''}"${attrs} ${attrs ? 'role="button" tabindex="0"' : ''}><span>${label}</span><b>${value}</b><em class="${subCls}">${sub}</em>${extra}</div>`;
}
function marketKpis(m) {
  const rows = rowsFor([m]), kpis = rows.filter(r => r.role === 'kpi' && !r.missing);
  const items = rows.filter(r => !isIndexKpi(r) && isFinite(r.pct));
  const up = items.filter(r => r.pct > 0).length, down = items.filter(r => r.pct < 0).length;
  const best = [...items].sort((a, b) => b.pct - a.pct)[0], worst = [...items].sort((a, b) => a.pct - b.pct)[0];
  let html = kpis.slice(0, 4).map(r => kpiCard(esc(r.ticker === r.symbol ? r.name : r.name.length <= 18 ? r.name : r.ticker), fmtPrice(r.price), fmtPct(r.pct), tone(r.pct), ` data-act="kpi" data-v="${esc(r.symbol)}"`)).join('');
  if (items.length) {
    html += kpiCard(L('Stiger / faller', 'Up / down'), `<i class="up">${up}</i> / <i class="down">${down}</i>`, L(`av ${items.length}`, `of ${items.length}`), 'flat');
    if (best) html += kpiCard(L('Best i dag', 'Best today'), esc(best.ticker), fmtPct(best.pct), tone(best.pct), ` data-act="kpi" data-v="${esc(best.symbol)}"`);
    if (worst) html += kpiCard(L('Svakest i dag', 'Weakest today'), esc(worst.ticker), fmtPct(worst.pct), tone(worst.pct), ` data-act="kpi" data-v="${esc(worst.symbol)}"`);
  }
  return html;
}
function renderIndex() {
  const ms = shownMarkets();
  let html;
  if (!isOverview() || ms.length === 1 || ui.filter !== 'all') html = marketKpis(visibleMarkets()[0] || ms[0]);
  else {
    const pages = ui.cfg.settings.viewMode === 'pages';
    html = ms.map(m => {
      const rows = rowsFor([m]), lead = rows.find(r => r.role === 'kpi' && !r.missing);
      const items = rows.filter(r => !isIndexKpi(r) && isFinite(r.pct)), up = items.filter(r => r.pct > 0).length, down = items.filter(r => r.pct < 0).length;
      const avg = items.length ? items.reduce((a, r) => a + r.pct, 0) / items.length : NaN;
      const value = lead ? `${fmtPrice(lead.price)} <small>${esc(lead.ticker)}</small>` : (isFinite(avg) ? fmtPct(avg) + ` <small>${L('snitt', 'avg')}</small>` : '–');
      const sub = `${lead ? fmtPct(lead.pct) + ' · ' : ''}<i class="up">${up}▲</i> <i class="down">${down}▼</i>`;
      const open = pages ? `<button type="button" class="btn open" data-act="goto" data-v="${esc('page-' + m.id)}" data-name="${esc(m.name)}">${L('Åpne side', 'Open page')} →</button>` : '';
      return kpiCard(`<span class="dot ${marketOpen(m) ? 'open' : 'closed'}" style="display:inline-block;margin-right:5px"></span>${esc(m.name)}`, value, sub, lead ? tone(lead.pct) : tone(avg), ` data-act="kpi" data-market="${esc(m.id)}"`, open);
    }).join('');
  }
  $('#index').innerHTML = html;
}

function sorted() {
  const list = listRows().filter(r => !ui.search || r.ticker.toLowerCase().includes(ui.search) || r.name.toLowerCase().includes(ui.search) || r.symbol.toLowerCase().includes(ui.search));
  const turnover = r => (r.volume || 0) * (r.price || 0) * (fxRate(r.currency) || 0);
  const by = { change: (a, b) => (isFinite(b.pct) ? b.pct : -1e9) - (isFinite(a.pct) ? a.pct : -1e9), name: (a, b) => a.name.localeCompare(b.name, LOC()), turnover: (a, b) => turnover(b) - turnover(a) }[ui.sort];
  return list.sort(by);
}
function spark(series, prev, w = 90, h = 26) {
  if (!series || series.length < 2) return `<svg class="spark" width="${w}" height="${h}"></svg>`;
  const ys = series.map(p => p[1]).concat(isFinite(prev) ? [prev] : []);
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const x = i => (i / (series.length - 1)) * w, y = v => h - 2 - ((v - min) / span) * (h - 4);
  const last = series[series.length - 1][1], color = isFinite(prev) && last < prev ? 'var(--down)' : 'var(--up)';
  const base = isFinite(prev) ? `<line x1="0" x2="${w}" y1="${y(prev).toFixed(1)}" y2="${y(prev).toFixed(1)}" class="base"/>` : '';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${base}<polyline fill="none" stroke="${color}" stroke-width="1.5" points="${series.map((p, i) => x(i).toFixed(1) + ',' + y(p[1]).toFixed(1)).join(' ')}"/></svg>`;
}
function renderList() {
  document.querySelectorAll('[data-sort]').forEach(b => b.classList.toggle('active', b.dataset.sort === ui.sort));
  const rows = sorted(), tag = isOverview() && ui.filter === 'all' && shownMarkets().length > 1;
  $('#list').innerHTML = rows.length ? rows.map(r => `
    <div class="row${r.symbol === ui.selected ? ' selected' : ''}" data-symbol="${esc(r.symbol)}" tabindex="0" role="option" aria-selected="${r.symbol === ui.selected}">
      <div class="who"><b>${esc(r.ticker)}${tag ? `<span class="mtag">${esc(r.market.name)}</span>` : ''}</b><span>${esc(r.name)}</span></div>
      ${spark(r.series, r.prev)}
      <div class="num"><b>${r.missing ? '…' : fmtPrice(r.price)}</b><span class="${tone(r.pct)}">${r.missing ? (ui.refreshing ? L('henter', 'fetching') : L('ingen kurs', 'no price')) : fmtPct(r.pct)}</span></div>
    </div>`).join('') : `<p class="empty">${ui.search ? L('Ingen treff.', 'No matches.') : L('Ingen symboler er valgt.', 'No symbols are selected.')}</p>`;
}

function intradayChart(r) {
  const s = r.series || [];
  if (s.length < 2) return `<p class="empty">${L('Ingen intradagkurser tilgjengelig ennå.', 'No intraday prices available yet.')}</p>`;
  // PL = venstre marg (ikke L, som er språkfunksjonen)
  const W = Math.max(360, Math.round(($('#detail')?.clientWidth || 680) - 34)), H = 240, PL = 22, R = 92, T = 12, B = 24;
  const ys = s.map(p => p[1]).concat(isFinite(r.prev) ? [r.prev] : []);
  let min = Math.min(...ys), max = Math.max(...ys); const pad = (max - min) * 0.08 || max * 0.01 || 1; min -= pad; max += pad;
  const m = r.market, allDay = toMinutes(m.open) === 0 && toMinutes(m.close) >= 1440;
  const dayMinutes = allDay ? 1440 : Math.max(60, toMinutes(m.close) - toMinutes(m.open));
  const t0 = s[0][0], t1 = Math.max(s[s.length - 1][0], t0 + 1), dayEnd = Math.max(t1, t0 + dayMinutes * 60);
  const x = t => PL + ((t - t0) / (dayEnd - t0)) * (W - PL - R), y = v => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const up = !isFinite(r.prev) || s[s.length - 1][1] >= r.prev, color = up ? 'var(--up)' : 'var(--down)';
  const pts = s.map(p => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`);
  const area = `M${x(s[0][0]).toFixed(1)},${H - B} L${pts.join(' L')} L${x(s[s.length - 1][0]).toFixed(1)},${H - B} Z`;
  const ticks = [0, 1, 2, 3].map(i => min + (max - min) * (i / 3));
  const step = (dayEnd - t0) > 12 * 3600 ? 3 * 3600 : 3600, hours = []; for (let t = Math.ceil(t0 / step) * step; t <= dayEnd; t += step) hours.push(t);
  const prevLine = isFinite(r.prev) ? `<line x1="${PL}" x2="${W - R}" y1="${y(r.prev)}" y2="${y(r.prev)}" class="prev"/><text x="${W - R + 4}" y="${y(r.prev) + 4}" class="lbl prevlbl">${L('Forrige', 'Previous')} ${fmtMoney(r.prev, r.price)}</text>` : '';
  const last = s[s.length - 1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(L(`Kursutvikling i dag for ${r.ticker}`, `Price movement today for ${r.ticker}`))}">
    <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${ticks.map(v => `<line x1="${PL}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/>${isFinite(r.prev) && Math.abs(y(v) - y(r.prev)) < 17 ? '' : `<text x="${W - R + 4}" y="${y(v) + 4}" class="lbl">${fmtMoney(v, r.price)}</text>`}`).join('')}
    ${hours.map(t => `<text x="${x(t)}" y="${H - 6}" class="lbl" text-anchor="middle">${fmtClock(t)}</text>`).join('')}
    ${prevLine}<path d="${area}" fill="url(#fill)"/>
    <polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" points="${pts.join(' ')}"/>
    <circle cx="${x(last[0])}" cy="${y(last[1])}" r="3.5" fill="${color}"/></svg>`;
}
function rangeBar(label, low, high, value) {
  if (!isFinite(low) || !isFinite(high) || high <= low) return '';
  const p = Math.max(0, Math.min(100, ((value - low) / (high - low)) * 100));
  return `<div class="range"><span>${label}</span><div class="bar"><i style="left:${p}%"></i></div><div class="ends"><span>${fmtMoney(low, value)}</span><span>${fmtMoney(high, value)}</span></div></div>`;
}
function renderDetail() {
  const r = findRow(ui.selected);
  if (ui.view === 'ta' && r && !r.missing) return renderTa(r);
  if (ui.view === 'ta') closeTa(false);
  if (!r) { $('#detail').innerHTML = `<p class="empty">${L('Velg i listen.', 'Choose from the list.')}</p>`; return; }
  if (r.missing) { $('#detail').innerHTML = `<p class="empty">${ui.refreshing ? L(`Henter kurs for ${esc(r.symbol)} …`, `Fetching price for ${esc(r.symbol)} …`) : L(`Fikk ingen kurs for ${esc(r.symbol)}. Sjekk koden på Oppsett-siden.`, `No price received for ${esc(r.symbol)}. Check the code on the Setup page.`)}</p>`; return; }
  const place = { INDEX: L('Indeks', 'Index'), CURRENCY: L('Valuta', 'Currency'), CRYPTOCURRENCY: L('Kryptovaluta', 'Cryptocurrency'), FUTURE: L('Råvare (termin)', 'Commodity (future)'), ETF: L('Fond (ETF)', 'Fund (ETF)') }[r.type] || r.market.name;
  const fx = fxRate(r.currency), nok = r.price * fx;
  const inNok = r.currency && r.currency !== 'NOK' && isFinite(fx) && r.type !== 'CURRENCY' && r.type !== 'INDEX' ? `<small>≈ ${kr(nok, nok >= 1000 ? 0 : 2)}</small>` : '';
  const turnover = r.volume * r.price;
  $('#detail').innerHTML = `
    <header>
      <div><h2>${esc(r.name)}</h2><span class="sub">${esc(r.ticker)} · ${esc(place)}${r.currency ? ' · ' + esc(r.currency) : ''}</span><button type="button" class="ta-btn" data-act="ta">${L('Teknisk analyse', 'Technical analysis')}</button></div>
      <div class="price"><b>${fmtPrice(r.price)}</b><span class="${tone(r.pct)}">${isFinite(r.change) ? (r.change > 0 ? '+' : '') + fmtMoney(r.change, r.price) : ''} (${fmtPct(r.pct)})</span>${inNok}</div>
    </header>
    ${intradayChart(r)}
    <div class="facts">
      <div><span>${L('Dagens høy', "Today's high")}</span><b>${fmtMoney(r.high, r.price)}</b></div>
      <div><span>${L('Dagens lav', "Today's low")}</span><b>${fmtMoney(r.low, r.price)}</b></div>
      <div><span>${L('Volum', 'Volume')}</span><b>${fmtVol(r.volume)}</b></div>
      <div><span>${L('Omsetning (ca.)', 'Turnover (approx.)')}</span><b>${turnover ? fmtVol(turnover) + ' ' + (r.currency === 'NOK' ? L('kr', 'NOK') : esc(r.currency)) : '–'}</b></div>
      <div><span>${L('Siste kurs', 'Last price')}</span><b>${esc(quoteWhen(r.time) || '–')}</b></div>
    </div>
    ${rangeBar(L('Dagens spenn', "Today's range"), r.low, r.high, r.price)}
    ${rangeBar(L('52 uker', '52 weeks'), r.w52l, r.w52h, r.price)}`;
}

// ---------- Teknisk analyse ----------
function openTa() { ui.view = 'ta'; ui.ta.error = ''; ui.ta.added = null; $('#app').classList.add('ta-mode'); renderDetail(); }
function closeTa(draw = true) { ui.view = ''; $('#app').classList.remove('ta-mode'); if (draw) renderDetail(); }
async function loadHistory(r) {
  const res = await ensureHistory(r.symbol, r.market, () => { if (ui.view === 'ta' && ui.selected === r.symbol) renderDetail(); });
  if (!res || res.skipped) return;
  if (res.error) ui.ta.error = res.error;
  if (res.added) ui.ta.added = { symbol: r.symbol, count: res.added };
  if (ui.view === 'ta' && ui.selected === r.symbol) renderDetail();
}
function renderTa(r) {
  const bars = barsWithToday(r.symbol, r.market), busy = histBusy === r.symbol;
  const added = ui.ta.added?.symbol === r.symbol && ui.ta.added.count ? ui.ta.added.count : 0;
  const status = busy ? `<span class="ta-busy">${L(`Henter kurshistorikk for ${esc(r.ticker)} …`, `Fetching price history for ${esc(r.ticker)} …`)}</span>`
    : ui.ta.error ? `<span class="err">${esc(ui.ta.error)}</span>`
    : bars.length ? L(`${bars.length} handelsdager · historikken lagres i filen og oppdateres med bare nye dager${added ? ` · ${added} nye dager lagt til` : ''}`, `${bars.length} trading days · the history is saved in the file and only new days are fetched${added ? ` · ${added} new days added` : ''}`) : '';
  const head = `<div class="ta-head"><button type="button" class="ta-back" data-act="taBack">← ${L('Dagens kurs', "Today's price")}</button>
      <div class="ta-name"><h2>${esc(r.name)} <span class="sub">${esc(r.ticker)} · ${L('teknisk analyse', 'technical analysis')}</span></h2><div class="ta-status">${status}</div></div>
      <div class="ta-tools"><div class="seg">${TA_PERIODS.map(([id, label]) => `<button type="button" data-act="taPeriod" data-v="${id}" class="${ui.ta.period === id ? 'active' : ''}">${esc(tx(label))}</button>`).join('')}</div>
      <div class="seg">${TA_OVERLAYS.map(([id, label]) => `<button type="button" data-act="taOverlay" data-v="${id}" class="${ui.ta.overlays[id] ? 'active ' : ''}ov-${id}" aria-pressed="${!!ui.ta.overlays[id]}">${label}</button>`).join('')}</div></div></div>`;
  if (bars.length < 30) {
    $('#detail').innerHTML = head + `<p class="empty">${busy ? L('Henter kurshistorikk for de siste to årene …', 'Fetching price history for the last two years …') : L('Det finnes ikke nok historikk ennå.', 'There is not enough history yet.')}</p>`;
    if (!busy) loadHistory(r);
    return;
  }
  const ind = indicators(bars), m = taMetrics(bars, ind);
  $('#detail').innerHTML = head + `<div class="ta-body"><div class="ta-charts" id="taCharts"></div><aside class="ta-cards">${taCardsHtml(m)}</aside></div><div class="ta-readout" id="taReadout"></div>`;
  drawTaCharts($('#taCharts'), $('#taReadout'), bars, ind, ui.ta);
  loadHistory(r);
}

parent.postMessage({ type: 'qanvas.ready' }, '*');
