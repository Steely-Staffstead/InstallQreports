// ===================== Oppsett =====================
// Her velger man språk, børser og symboler, visning (felles oversikt eller én side per børs), oppdateringsintervall,
// kurtasje og brukere i simulatoren. Alt lagres i tabellen oppsett, som de andre sidene leser.
// Siden er ment å bli liggende, så man kan legge til flere børser, aksjer, valutaer og brukere senere.
const root = document.getElementById('app');
const st = {
  cfg: null, started: false, tab: 'markets', market: '', creating: false, draft: { kind: 'stocks', currency: 'NOK', tz: 'Europe/Oslo', open: '09:00', close: '16:30', days: 'weekdays' },
  filter: '', codes: '', checking: '', searchText: '', searching: false, results: null, msg: null, armed: '', saved: '', newUser: { name: '', startCapital: '' }
};
const tabs = () => [['markets', L('Børser og symboler', 'Markets and symbols')], ['view', L('Visning', 'View')], ['settings', L('Innstillinger', 'Settings')], ['users', L('Brukere og samarbeid', 'Users and collaboration')]];

addEventListener('message', e => {
  const t = e.data?.type;
  if ((t === 'qanvas.init' || t === 'qanvas.update') && e.data.payload) onPayload(e.data.payload);
});
addEventListener('qanvas-theme', e => { applyTheme(e.detail?.theme || e.detail || null); render(); });
function onPayload(payload) {
  ingestPayload(payload);
  st.cfg = readConfig();
  if (!st.started) { st.started = true; st.market = activeMarkets(st.cfg)[0]?.id || st.cfg.markets[0]?.id || ''; }
  if (st.market && !marketById(st.cfg, st.market)) st.market = st.cfg.markets[0]?.id || '';
  render();
}
const reload = () => { st.cfg = readConfig(); render(); };
const flash = (text, ok = true) => { st.msg = { ok, text }; render(); };
async function save(rows, note) {
  try { await upsertRows(SRC.config, rows); st.cfg = readConfig(); if (note) st.msg = { ok: true, text: typeof note === 'function' ? note() : note }; }
  catch (e) { st.msg = { ok: false, text: errText(e) }; }
  render();
}
const minutes = v => v === 1 ? L('1 minutt', '1 minute') : L(`${v} minutter`, `${v} minutes`);

// ---------- Visning ----------
function render() {
  document.title = L('Oppsett', 'Setup');
  if (!st.cfg) { root.innerHTML = `<div class='empty'>${L('Laster oppsettet …', 'Loading setup …')}</div>`; return; }
  const keep = [...root.querySelectorAll('[data-keep]')].map(el => [el.dataset.keep, el.scrollTop]);
  const active = document.activeElement, fid = active && active.id;
  const caret = fid && (active.type === 'text' || active.type === 'search') ? [active.selectionStart, active.selectionEnd] : null;
  const body = st.tab === 'view' ? viewTab() : st.tab === 'settings' ? settingsTab() : st.tab === 'users' ? usersTab() : marketsTab();
  const lang = `<label class='lang' title='Language / Språk'><span>🌐 Language / Språk</span><select id='set-lang' data-lang>${LANGS.map(([v, l]) => `<option value='${v}'${v === LANG ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  root.innerHTML = `<header class='top'><div><h1>${L('Oppsett', 'Setup')} <span class='badge'>${L('BØRSMAL', 'MARKET TEMPLATE')}</span></h1><p>${L('Velg børser og aksjer, hvordan sidene skal vises, oppdatering, kurtasje og hvem som bruker simulatoren. Siden kan bli liggende – kom tilbake hit for å legge til flere børser, valutaer eller aksjer.', 'Choose markets and shares, how the pages are shown, updates, brokerage fee and who uses the simulator. This page can stay – come back here to add more markets, currencies or shares.')}</p></div>` +
    `<nav class='links'>${lang}<button class='btn' data-act='goto' data-v='page-overview'>${L('Oversikt', 'Overview')} →</button><button class='btn' data-act='goto' data-v='page-stock-sim'>${L('Aksjesimulator', 'Stock simulator')} →</button></nav></header>` +
    `<nav class='tabs'>${tabs().map(([id, l]) => `<button class='${st.tab === id ? 'active' : ''}' data-act='tab' data-v='${id}'>${l}</button>`).join('')}</nav>` +
    (st.msg ? `<div class='msg ${st.msg.ok ? 'ok' : 'err'}'>${esc(st.msg.text)}<button class='x' data-act='clearMsg' aria-label='${L('Lukk', 'Close')}'>×</button></div>` : '') +
    `<main class='body' data-keep='body'>${body}</main>`;
  for (const [k, top] of keep) { const el = root.querySelector(`[data-keep='${k}']`); if (el) el.scrollTop = top; }
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); if (caret) { try { el.setSelectionRange(caret[0], caret[1]); } catch { /* */ } } } }
}

// ----- Børser og symboler -----
function marketsTab() {
  const cfg = st.cfg, m = st.creating ? null : marketById(cfg, st.market);
  const list = cfg.markets.map(x => {
    const on = x.symbols.filter(s => s.active).length;
    return `<div class='mcard ${x.id === st.market && !st.creating ? 'sel' : ''} ${x.active ? '' : 'off'}' data-act='pickMarket' data-v='${esc(x.id)}'>` +
      `<div class='mhead'><b>${esc(x.name)}</b><label class='switch' title='${x.active ? L('Aktiv – vises på sidene', 'Active – shown on the pages') : L('Ikke aktiv – skjult', 'Not active – hidden')}'><input type='checkbox' data-toggle-market='${esc(x.id)}' ${x.active ? 'checked' : ''}><i></i></label></div>` +
      `<small><span class='dot ${marketOpen(x) ? 'open' : ''}'></span>${esc(kindLabel(x.kind))} · ${L(`${on} av ${x.symbols.length} valgt`, `${on} of ${x.symbols.length} selected`)} · ${esc(x.currency)}</small></div>`;
  }).join('');
  const missing = PRESET_ORDER.filter(id => !cfg.markets.some(x => x.preset === id || x.id === id));
  const presets = missing.map(id => `<button class='preset' data-act='addPreset' data-v='${id}'><b>＋ ${esc(tx(PRESETS[id].name))}</b><small>${esc(tx(PRESETS[id].note))}</small></button>`).join('');
  return `<div class='split'><aside class='col left' data-keep='left'>` +
    `<h3>${L('Dine børser', 'Your markets')} <small>${L(`${activeMarkets(cfg).length} aktive`, `${activeMarkets(cfg).length} active`)}</small></h3>${list || `<p class='muted'>${L('Ingen børser ennå. Legg til et ferdig oppsett under.', 'No markets yet. Add a ready-made setup below.')}</p>`}` +
    `<h3>${L('Legg til ferdig oppsett', 'Add a ready-made setup')}</h3>${presets || `<p class='muted small'>${L('Alle ferdige oppsett er lagt til.', 'All ready-made setups have been added.')}</p>`}` +
    `<button class='preset custom ${st.creating ? 'sel' : ''}' data-act='create'><b>＋ ${L('Egen børs …', 'Custom market …')}</b><small>${L('Alle børser på Yahoo Finance kan legges til om du vet kodene, for eksempel Stockholm (.ST) eller London (.L).', 'Any market on Yahoo Finance can be added if you know the codes, for example Stockholm (.ST) or London (.L).')}</small></button>` +
    `</aside><section class='col right' data-keep='right'>${st.creating ? createForm() : m ? marketEditor(m) : `<div class='empty'>${L('Velg en børs til venstre, eller legg til et ferdig oppsett.', 'Choose a market on the left, or add a ready-made setup.')}</div>`}</section></div>`;
}
function marketFields(d, prefix) {
  const tz = TIMEZONES.some(t => t[0] === d.tz) ? TIMEZONES.map(t => t[0]) : [d.tz, ...TIMEZONES.map(t => t[0])];
  return `<div class='fields'>` +
    `<label>${L('Type', 'Type')}<select id='${prefix}-kind' data-mf='kind'>${Object.keys(KIND_LABEL).map(k => `<option value='${k}'${k === d.kind ? ' selected' : ''}>${esc(kindLabel(k))}</option>`).join('')}</select></label>` +
    `<label>${L('Valuta', 'Currency')}<input id='${prefix}-currency' data-mf='currency' value='${esc(d.currency)}' maxlength='4' placeholder='NOK'></label>` +
    `<label>${L('Tidssone', 'Time zone')}<select id='${prefix}-tz' data-mf='tz'>${tz.map(v => `<option value='${esc(v)}'${v === d.tz ? ' selected' : ''}>${esc(tzLabel(v))}</option>`).join('')}</select></label>` +
    `<label>${L('Åpner', 'Opens')}<input id='${prefix}-open' data-mf='open' type='time' value='${esc(d.open)}'></label>` +
    `<label>${L('Stenger', 'Closes')}<input id='${prefix}-close' data-mf='close' type='time' value='${esc(d.close === '24:00' ? '23:59' : d.close)}'></label>` +
    `<label>${L('Dager', 'Days')}<select id='${prefix}-days' data-mf='days'><option value='weekdays'${d.days !== 'all' ? ' selected' : ''}>${L('Hverdager', 'Weekdays')}</option><option value='all'${d.days === 'all' ? ' selected' : ''}>${L('Alle dager', 'Every day')}</option></select></label></div>`;
}
function createForm() {
  const d = st.draft;
  return `<h2>${L('Ny børs', 'New market')}</h2><p class='muted'>${L('Gi børsen et navn og velg åpningstider. Etterpå legger du til symboler med kodene fra Yahoo Finance, eller søker etter selskaper.', 'Give the market a name and choose its opening hours. Then add symbols using the codes from Yahoo Finance, or search for companies.')}</p>` +
    `<label class='wide'>${L('Navn', 'Name')}<input id='new-name' data-nf='name' value='${esc(d.name || '')}' placeholder='${L('For eksempel Stockholmsbørsen', 'For example Stockholm Exchange')}'></label>` +
    marketFields(d, 'new') + `<p class='hint'>${esc(suffixHints())}</p>` +
    `<div class='acts'><button class='btn primary' data-act='createSave'>${L('Opprett børs', 'Create market')}</button><button class='btn' data-act='createCancel'>${L('Avbryt', 'Cancel')}</button></div>`;
}
function marketEditor(m) {
  const f = st.filter.trim().toLowerCase();
  const rows = m.symbols.filter(s => !f || s.symbol.toLowerCase().includes(f) || s.name.toLowerCase().includes(f)).map(s => {
    const q = Q.quotes.get(s.symbol);
    return `<tr class='${s.active ? '' : 'off'}'><td><input type='checkbox' data-sym-active='${esc(s.symbol)}' ${s.active ? 'checked' : ''} aria-label='${L('Med i listen', 'Included in the list')}'></td>` +
      `<td><b>${esc(s.symbol)}</b></td><td><input class='inline' id='nm-${esc(s.symbol)}' data-sym-name='${esc(s.symbol)}' value='${esc(s.name)}'></td>` +
      `<td class='c'><input type='checkbox' data-sym-kpi='${esc(s.symbol)}' ${s.role === 'kpi' ? 'checked' : ''} title='${L('Vis som nøkkeltall øverst', 'Show as a key figure at the top')}'></td>` +
      `<td class='r'>${q ? `${fmtPrice(q.price)} <small class='${tone(q.pct)}'>${fmtPct(q.pct)}</small>` : '<small class="muted">–</small>'}</td>` +
      `<td class='r'><button class='icon' data-act='removeSymbol' data-v='${esc(s.symbol)}' title='${L('Fjern', 'Remove')} ${esc(s.symbol)}'>✕</button></td></tr>`;
  }).join('');
  const on = m.symbols.filter(s => s.active).length;
  const results = st.results ? (st.results.length ? `<table class='t results'><thead><tr><th>${L('Kode', 'Code')}</th><th>${L('Navn', 'Name')}</th><th>${L('Børs', 'Exchange')}</th><th>${L('Type', 'Type')}</th><th></th></tr></thead><tbody>${st.results.map(r => {
    const has = m.symbols.some(s => s.symbol === r.symbol);
    return `<tr><td><b>${esc(r.symbol)}</b></td><td>${esc(r.name)}</td><td>${esc(r.exchange)}</td><td>${esc(r.type)}</td><td class='r'>${has ? `<small class="muted">${L('Lagt til', 'Added')}</small>` : `<button class='btn sm' data-act='addResult' data-v='${esc(r.symbol)}' data-n='${esc(r.name)}'>＋ ${L('Legg til', 'Add')}</button>`}</td></tr>`;
  }).join('')}</tbody></table>` : `<p class='muted small'>${L('Ingen treff.', 'No results.')}</p>`) : '';
  return `<div class='ehead'><input class='title' id='mk-name' data-market-name value='${esc(m.name)}' aria-label='${L('Navn på børsen', 'Market name')}'>` +
    `<label class='switch big'><input type='checkbox' data-toggle-market='${esc(m.id)}' ${m.active ? 'checked' : ''}><i></i><span>${m.active ? L('Aktiv', 'Active') : L('Ikke aktiv', 'Not active')}</span></label>` +
    `<button class='btn danger' data-act='removeMarket' data-v='${esc(m.id)}'>${st.armed === 'market:' + m.id ? L('Klikk igjen for å fjerne', 'Click again to remove') : L('Fjern børs', 'Remove market')}</button></div>` +
    `<p class='muted small'>${esc(m.note || '')} ${L('Åpent', 'Open')} ${esc(hoursText(m))}. ${marketOpen(m) ? L('Åpen nå.', 'Open now.') : L('Stengt nå.', 'Closed now.')}</p>` +
    `<details class='box'><summary>${L('Åpningstider, valuta og type', 'Opening hours, currency and type')}</summary>${marketFields(m, 'mk')}<p class='hint'>${L('Automatisk oppdatering skjer bare mens børsen er åpen. Valuta brukes til omregning til kroner.', 'Automatic updates only run while the market is open. The currency is used to convert to Norwegian kroner (NOK).')}</p></details>` +
    `<div class='box'><h3>${L('Legg til symboler', 'Add symbols')}</h3><div class='addrow'><input id='codes' data-codes value='${esc(st.codes)}' placeholder='${L('Koder skilt med komma, f.eks. EQNR.OL, AAPL, ^OMX', 'Codes separated by commas, e.g. EQNR.OL, AAPL, ^OMX')}'>` +
    `<button class='btn primary' data-act='addCodes' ${st.checking ? 'disabled' : ''}>${st.checking ? esc(st.checking) : L('Sjekk og legg til', 'Check and add')}</button></div>` +
    `<div class='addrow'><input id='search' type='search' data-search value='${esc(st.searchText)}' placeholder='${L('Søk etter selskap, fond, indeks, valuta eller kryptovaluta', 'Search for a company, fund, index, currency or cryptocurrency')}'>` +
    `<button class='btn' data-act='search' ${st.searching ? 'disabled' : ''}>${st.searching ? L('Søker …', 'Searching …') : L('Søk', 'Search')}</button></div>${results}` +
    `<p class='hint'>${esc(suffixHints())}</p></div>` +
    `<div class='box'><div class='thead'><h3>${L('Symboler', 'Symbols')} <small>${L(`${on} av ${m.symbols.length} med`, `${on} of ${m.symbols.length} included`)}</small></h3><input type='search' id='filter' data-filter value='${esc(st.filter)}' placeholder='${L('Filtrer', 'Filter')}'>` +
    `<button class='btn sm' data-act='all' data-v='1'>${L('Velg alle', 'Select all')}</button><button class='btn sm' data-act='all' data-v='0'>${L('Velg ingen', 'Select none')}</button>` +
    (PRESETS[m.preset] ? `<button class='btn sm' data-act='restorePreset' title='${L('Legg tilbake symboler fra det ferdige oppsettet som er fjernet', 'Put back removed symbols from the ready-made setup')}'>${L('Hent manglende fra ferdig oppsett', 'Restore missing from setup')}</button>` : '') + `</div>` +
    `<table class='t'><thead><tr><th title='${L('Med i listen', 'Included in the list')}'>${L('Med', 'On')}</th><th>${L('Kode', 'Code')}</th><th>${L('Navn', 'Name')}</th><th class='c' title='${L('Vises som nøkkeltall øverst på siden', 'Shown as a key figure at the top of the page')}'>${L('Nøkkeltall', 'Key figure')}</th><th class='r'>${L('Kurs', 'Price')}</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan='6' class='muted'>${L('Ingen symboler.', 'No symbols.')}</td></tr>`}</tbody></table></div>`;
}

// ----- Visning -----
function viewTab() {
  const mode = st.cfg.settings.viewMode === 'pages' ? 'pages' : 'overview';
  const card = (id, title, text, art) => `<label class='choice ${mode === id ? 'sel' : ''}'><input type='radio' name='viewMode' value='${id}' ${mode === id ? 'checked' : ''}><div class='art'>${art}</div><b>${title}</b><span>${text}</span></label>`;
  const artOverview = `<i class='blk w'></i><i class='blk'></i><i class='blk'></i><i class='blk'></i>`;
  const artPages = `<i class='tab'>Oslo</i><i class='tab'>USA</i><i class='tab'>${L('Krypto', 'Crypto')}</i><i class='blk w'></i>`;
  return `<div class='narrow'><h2>${L('Hvordan skal kursene vises?', 'How should prices be shown?')}</h2>` +
    `<div class='choices'>${card('overview', L('Felles oversikt', 'Shared overview'), L('Siden Oversikt viser alle valgte børser samlet. Øverst velger du hvilke børser som er med, og du kan filtrere på én børs om gangen.', 'The Overview page shows all selected markets together. At the top you choose which markets are included, and you can filter on one market at a time.'), artOverview)}` +
    card('pages', L('En side per børs', 'One page per market'), L('Hver børs har sin egen side (Oslo Børs, USA, Råvarer, Valuta, Krypto). Oversikt viser et sammendrag med en lenke til hver side.', 'Each market has its own page (Oslo Børs, USA, Commodities, Currencies, Crypto). Overview shows a summary with a link to each page.'), artPages) + `</div>` +
    `<div class='box'><h3>${L('Godt å vite', 'Good to know')}</h3><ul>` +
    L(`<li>Med <b>felles oversikt</b> trengs ikke børssidene. Hver av dem viser da en melding med knappen <b>Fjern denne siden</b>. Du kan også beholde dem.</li>`, `<li>With a <b>shared overview</b> the market pages are not needed. Each of them then shows a message with the button <b>Remove this page</b>. You can also keep them.</li>`) +
    L(`<li>Med <b>en side per børs</b> får en ny børs egen side ved at du dupliserer en børsside (høyreklikk på siden › Dupliser), gir den samme navn som børsen og velger børs i ⋯-menyen øverst til høyre på siden.</li>`, `<li>With <b>one page per market</b>, a new market gets its own page when you duplicate a market page (right-click the page › Duplicate), give it the same name as the market and choose the market in the ⋯ menu at the top right of the page.</li>`) +
    L(`<li>Børser som ikke er aktive, vises ikke noe sted, men symbolene beholdes til senere.</li>`, `<li>Markets that are not active are not shown anywhere, but their symbols are kept for later.</li>`) +
    L(`<li>Sidenavnene endrer du selv ved å dobbeltklikke på sidefanen.</li>`, `<li>You can rename the pages yourself by double-clicking the page tab.</li>`) + `</ul></div>` +
    `<div class='acts'><button class='btn primary' data-act='goto' data-v='page-overview'>${L('Gå til Oversikt', 'Go to Overview')}</button></div></div>`;
}

// ----- Innstillinger -----
function settingsTab() {
  const s = st.cfg.settings;
  const choices = REFRESH_CHOICES.includes(s.refreshMinutes) ? REFRESH_CHOICES : [...REFRESH_CHOICES, s.refreshMinutes].sort((a, b) => a - b);
  return `<div class='narrow'><h2>${L('Innstillinger', 'Settings')}</h2><div class='form'>` +
    `<label>${L('Språk', 'Language')}<select id='set-lang2' data-lang>${LANGS.map(([v, l]) => `<option value='${v}'${v === LANG ? ' selected' : ''}>${l}</option>`).join('')}</select>` +
    `<small>${L('Gjelder alle sidene i filen. Navn på ferdige oppsett byttes også, men navn du har endret selv, beholdes.', 'Applies to all pages in the file. Names from ready-made setups are switched too, but names you have changed yourself are kept.')}</small></label>` +
    `<label>${L('Oppdater kursene hvert', 'Update prices every')}<select id='set-refresh' data-setting='refreshMinutes'>${choices.map(v => `<option value='${v}'${v === s.refreshMinutes ? ' selected' : ''}>${v ? minutes(v) : L('Av (bare når du trykker Oppdater)', 'Off (only when you press Update)')}</option>`).join('')}</select>` +
    `<small>${L('Standard er 2 minutter. Oppdateringen skjer bare mens en børs er åpen, og bare for børsene som vises på siden.', 'Default is 2 minutes. Updates only run while a market is open, and only for the markets shown on the page.')}</small></label>` +
    `<label>${L('Kurtasje i simulatoren (%)', 'Brokerage fee in the simulator (%)')}<input id='set-fee' type='number' min='0' step='0.01' data-setting='feePct' value='${s.feePct}'><small>${L('Standard er 0,05 % av handelsbeløpet. Gjelder nye handler for alle brukere.', 'Default is 0.05 % of the trade amount. Applies to new trades for all users.')}</small></label>` +
    `<label>${L('Minste kurtasje (kr)', 'Minimum fee (NOK)')}<input id='set-minfee' type='number' min='0' step='1' data-setting='minFee' value='${s.minFee}'><small>${L('0 betyr ingen minstekurtasje.', '0 means no minimum fee.')}</small></label>` +
    `<label>${L('Startkapital for nye brukere (kr)', 'Starting capital for new users (NOK)')}<input id='set-capital' type='number' min='1000' step='1000' data-setting='startCapital' value='${s.startCapital}'><small>${L('Hver bruker kan ha egen startkapital (se Brukere og samarbeid).', 'Each user can have their own starting capital (see Users and collaboration).')}</small></label>` +
    `</div>${st.saved ? `<p class='saved'>✓ ${esc(st.saved)}</p>` : ''}</div>`;
}

// ----- Brukere -----
function usersTab() {
  const trades = tableRows(SRC.trades), count = id => trades.filter(t => String(t.userId || st.cfg.users[0].id) === id).length;
  const list = st.cfg.allUsers.length ? st.cfg.allUsers : st.cfg.users;
  const rows = list.map(u => `<tr><td><input class='inline' id='un-${esc(u.id)}' data-user-name='${esc(u.id)}' value='${esc(u.name)}'></td>` +
    `<td><input class='inline num' type='number' min='1000' step='1000' data-user-capital='${esc(u.id)}' value='${u.startCapital}'></td>` +
    `<td><input class='inline' type='date' data-user-date='${esc(u.id)}' value='${esc(u.startDate)}'></td><td class='r'>${count(u.id)}</td>` +
    `<td class='r'>${list.length > 1 ? `<button class='btn sm danger' data-act='removeUser' data-v='${esc(u.id)}'>${st.armed === 'user:' + u.id ? L(`Klikk igjen – sletter ${count(u.id)} handler`, `Click again – deletes ${count(u.id)} trades`) : L('Fjern', 'Remove')}</button>` : ''}</td></tr>`).join('');
  const multi = st.cfg.users.length > 1;
  return `<div class='split even'><section class='col'><h2>${L('Brukere i simulatoren', 'Users in the simulator')}</h2>` +
    `<p class='muted'>${multi ? L(`Simulatoren har ${st.cfg.users.length} brukere. På Aksjesimulator-siden velger hver person seg selv i «Handler som», og Statistikk viser utviklingen per bruker med en nedtrekksliste for hver enkelt.`, `The simulator has ${st.cfg.users.length} users. On the Stock simulator page each person picks themselves in “Trading as”, and Statistics shows the development per user with a drop-down for each one.`) : L('Med én bruker ser simulatoren ut som en vanlig, personlig simulator. Legg til flere brukere for å registrere handler for flere personer og sammenligne utviklingen.', 'With one user the simulator looks like an ordinary, personal simulator. Add more users to register trades for several people and compare their development.')}</p>` +
    `<table class='t'><thead><tr><th>${L('Navn', 'Name')}</th><th>${L('Startkapital', 'Starting capital')}</th><th>${L('Startdato', 'Start date')}</th><th class='r'>${L('Handler', 'Trades')}</th><th></th></tr></thead><tbody>${rows}</tbody></table>` +
    `<div class='addrow'><input id='nu-name' data-nu='name' value='${esc(st.newUser.name)}' placeholder='${L('Navn på ny bruker', 'Name of new user')}'><input id='nu-cap' data-nu='startCapital' type='number' min='1000' step='1000' value='${esc(st.newUser.startCapital)}' placeholder='${st.cfg.settings.startCapital}'>` +
    `<button class='btn primary' data-act='addUser'>＋ ${L('Legg til bruker', 'Add user')}</button></div>` +
    `<p class='hint'>${L('Startdato kan stå tom – da regnes første handel som start. Fjerner du en bruker, slettes også brukerens handler og verdihistorikk.', 'Start date can be left empty – the first trade then counts as the start. Removing a user also deletes that user\'s trades and value history.')}</p></section>` +
    `<section class='col'><h2>${L('Bruke simulatoren sammen (Edit together)', 'Using the simulator together (Edit together)')}</h2><ol class='steps'>` +
    L(`<li><b>Legg filen i en delt mappe</b> som alle har tilgang til, for eksempel OneDrive, Teams/SharePoint eller Google Drive.</li>`, `<li><b>Put the file in a shared folder</b> everyone can access, for example OneDrive, Teams/SharePoint or Google Drive.</li>`) +
    L(`<li><b>Slå på Edit together</b>: Del-menyen › <i>Edit together</i>. Da ser alle som har filen åpen, hverandres endringer fortløpende.</li>`, `<li><b>Turn on Edit together</b>: the Share menu › <i>Edit together</i>. Everyone who has the file open then sees each other's changes as they happen.</li>`) +
    L(`<li><b>Legg til én bruker per person</b> her til venstre.</li>`, `<li><b>Add one user per person</b> here on the left.</li>`) +
    L(`<li><b>Hver person velger seg selv</b> i «Handler som» øverst på Aksjesimulator-siden og handler som vanlig.</li></ol>`, `<li><b>Each person picks themselves</b> in “Trading as” at the top of the Stock simulator page and trades as usual.</li></ol>`) +
    `<div class='box'><h3>${L('Slik lagres det', 'How it is stored')}</h3><ul>` +
    L(`<li>Hver handel er én rad i tabellen <b>handler</b> med bruker, dato, kurs, antall og gevinst/tap. To personer kan registrere handler samtidig uten å overskrive hverandre.</li>`, `<li>Each trade is one row in the <b>handler</b> (trades) table with user, date, price, quantity and gain/loss. Two people can register trades at the same time without overwriting each other.</li>`) +
    L(`<li>Total verdi per bruker lagres én gang per dag i tabellen <b>daglig</b>.</li><li>Kursene hentes av hver enkelt PC; bare oppsett og handler deles.</li></ul></div>`, `<li>Total value per user is stored once a day in the <b>daglig</b> (daily) table.</li><li>Prices are fetched by each PC; only the setup and trades are shared.</li></ul></div>`) +
    `<p class='hint'>${L('Del bare filen med personer som skal ha tilgang. Simulatoren bruker ikke ekte penger, og kursene er ikke investeringsråd.', 'Only share the file with people who should have access. The simulator uses no real money, and the prices are not investment advice.')}</p>` +
    `<div class='acts'><button class='btn' data-act='goto' data-v='page-stock-sim'>${L('Gå til Aksjesimulator', 'Go to Stock simulator')}</button></div></section></div>`;
}

// ---------- Handlinger ----------
const curMarket = () => marketById(st.cfg, st.market);
async function setLanguage(lang) {
  const next = lang === 'no' ? 'no' : 'en';
  if (next === st.cfg.settings.language) return;
  setLang(next);
  await save([settingRow('language', next), ...relabelRows(next)], () => L('Språket er endret til norsk.', 'The language is now English.'));
}
async function addPreset(id) {
  const rows = presetRows(id, (st.cfg.markets.length + 1) * 10);
  st.market = id; st.creating = false;
  const name = tx(PRESETS[id].name), n = PRESETS[id].symbols.filter(s => s[3] !== false).length;
  await save(rows, L(`${name} er lagt til med ${n} valgte symboler.`, `${name} has been added with ${n} selected symbols.`));
}
async function restorePreset() {
  const m = curMarket(), p = PRESETS[m?.preset];
  if (!p) return;
  const have = new Set(m.symbols.map(s => s.symbol)), max = Math.max(0, ...m.symbols.map(s => s.sort));
  const rows = p.symbols.filter(([s]) => !have.has(s)).map(([s, n, role = ''], i) => symbolRow(m.id, s, tx(n), role, false, max + i + 1));
  if (!rows.length) return flash(L('Alle symbolene fra det ferdige oppsettet finnes allerede.', 'All symbols from the ready-made setup are already there.'));
  await save(rows, L(`${rows.length} symboler er lagt tilbake (ikke valgt). Huk av for de du vil ha med.`, `${rows.length} symbols have been put back (not selected). Tick the ones you want to include.`));
}
async function createMarket() {
  const d = st.draft, name = String(d.name || '').trim();
  if (!name) return flash(L('Gi børsen et navn.', 'Give the market a name.'), false);
  let id = slug(name); if (marketById(st.cfg, id) || PRESETS[id]) id += '-' + newId().slice(-3);
  st.creating = false; st.market = id;
  await save([marketRow({ id, name, sort: (st.cfg.markets.length + 1) * 10, active: true, kind: d.kind, currency: String(d.currency || 'NOK').trim(), tz: d.tz, open: d.open, close: d.close === '23:59' ? '24:00' : d.close, days: d.days, note: '' })],
    L(`${name} er opprettet. Legg til symboler med koder eller søk.`, `${name} has been created. Add symbols with codes or search.`));
}
async function updateMarket(changes) {
  const m = curMarket(); if (!m) return;
  // Notatet for ferdige oppsett hentes fra oppsettet på riktig språk, så det lagres ikke.
  await save([marketRow({ ...m, ...changes, note: m.preset && PRESETS[m.preset] ? '' : m.note })]);
}
async function toggleMarket(id, on) {
  const m = marketById(st.cfg, id); if (!m) return;
  await save([marketRow({ ...m, active: on, note: m.preset && PRESETS[m.preset] ? '' : m.note })], on ? L(`${m.name} er aktiv.`, `${m.name} is active.`) : L(`${m.name} er skjult.`, `${m.name} is hidden.`));
}
async function removeMarket(id) {
  if (st.armed !== 'market:' + id) { st.armed = 'market:' + id; return render(); }
  st.armed = '';
  const m = marketById(st.cfg, id); if (!m) return;
  try {
    await deleteRows(SRC.config, [m.rowId, ...m.symbols.map(s => s.id)]);
    st.cfg = readConfig(); st.market = st.cfg.markets[0]?.id || '';
    flash(L(`${m.name} er fjernet. Handler i simulatoren beholdes.`, `${m.name} has been removed. Trades in the simulator are kept.`));
  } catch (e) { flash(errText(e), false); }
}
async function updateSymbol(symbol, changes) {
  const m = curMarket(), s = m?.symbols.find(x => x.symbol === symbol); if (!s) return;
  const next = { ...s, ...changes };
  await save([symbolRow(m.id, s.symbol, next.name, next.role, next.active, s.sort)]);
}
async function setAll(on) {
  const m = curMarket(); if (!m) return;
  const f = st.filter.trim().toLowerCase();
  const list = m.symbols.filter(s => !f || s.symbol.toLowerCase().includes(f) || s.name.toLowerCase().includes(f));
  await save(list.map(s => symbolRow(m.id, s.symbol, s.name, s.role, on, s.sort)));
}
async function removeSymbol(symbol) {
  const m = curMarket(), s = m?.symbols.find(x => x.symbol === symbol); if (!s) return;
  try { await deleteRows(SRC.config, [s.id]); reload(); } catch (e) { flash(errText(e), false); }
}
async function addSymbols(list) {
  const m = curMarket(); if (!m || !list.length) return;
  const have = new Set(m.symbols.map(s => s.symbol)), max = Math.max(0, ...m.symbols.map(s => s.sort));
  const rows = list.filter(x => !have.has(x.symbol)).map((x, i) => symbolRow(m.id, x.symbol, x.name, '', true, max + i + 1));
  if (rows.length) await save(rows);
  return rows.length;
}
async function addCodes() {
  const codes = [...new Set(st.codes.split(/[\s,;]+/).map(s => s.trim().toUpperCase()).filter(Boolean))];
  if (!codes.length) return flash(L('Skriv inn én eller flere koder, for eksempel EQNR.OL eller AAPL.', 'Enter one or more codes, for example EQNR.OL or AAPL.'), false);
  st.checking = L('Sjekker …', 'Checking …'); render();
  try {
    const { missing } = await fetchQuotes(codes, (d, t) => { st.checking = t > 1 ? L(`Sjekker … ${d} av ${t}`, `Checking … ${d} of ${t}`) : L('Sjekker …', 'Checking …'); render(); });
    const found = codes.filter(c => !missing.includes(c) && Q.quotes.has(c));
    const added = await addSymbols(found.map(c => ({ symbol: c, name: Q.quotes.get(c)?.longName || c })));
    st.codes = missing.join(', ');
    st.msg = missing.length
      ? { ok: !!found.length, text: L(`${added || 0} lagt til. Fant ingen kurs for ${missing.join(', ')} – sjekk koden (for eksempel endelsen .OL for Oslo Børs).`, `${added || 0} added. No price found for ${missing.join(', ')} – check the code (for example the suffix .OL for Oslo Børs).`) }
      : { ok: true, text: L(`${added} symboler er lagt til.`, `${added} symbols have been added.`) };
  } catch (e) { st.msg = { ok: false, text: errText(e) }; }
  st.checking = ''; render();
}
async function search() {
  const text = st.searchText.trim();
  if (text.length < 2) return flash(L('Skriv minst to tegn.', 'Type at least two characters.'), false);
  st.searching = true; st.results = null; render();
  try {
    await qanvas.parameters.set(PARAM.search, text);
    const before = stamp(SRC.search);
    await qanvas.sources.refresh(SRC.search);
    if (!await waitFor(() => stamp(SRC.search) !== before, 30000)) throw new Error(L('Fikk ikke svar fra søket. Prøv igjen.', 'No answer from the search. Try again.'));
    st.results = rowsOf(Q.sources[SRC.search]).map(r => ({ symbol: String(r.symbol || ''), name: cleanName(r.longname || r.shortname || r.longName || r.shortName || r.symbol), exchange: r.exchDisp || r.exchange || '', type: r.typeDisp || r.quoteType || '' })).filter(r => r.symbol);
  } catch (e) { st.msg = { ok: false, text: errText(e) }; st.results = []; }
  st.searching = false; render();
}
async function saveSetting(key, raw) {
  const v = num(raw);
  if (!isFinite(v) || v < 0) return flash(L('Ugyldig verdi.', 'Invalid value.'), false);
  st.saved = '';
  await save([settingRow(key, v)]);
  st.saved = L('Lagret', 'Saved'); render();
}
async function setViewMode(v) { await save([settingRow('viewMode', v)], v === 'pages' ? L('En side per børs er valgt.', 'One page per market is selected.') : L('Felles oversikt er valgt.', 'Shared overview is selected.')); }
async function updateUser(id, changes) {
  const u = (st.cfg.allUsers.length ? st.cfg.allUsers : st.cfg.users).find(x => x.id === id); if (!u) return;
  await save([userRow({ ...u, ...changes })]);
}
async function addUser() {
  const name = st.newUser.name.trim();
  if (!name) return flash(L('Skriv inn et navn.', 'Enter a name.'), false);
  const all = st.cfg.allUsers.length ? st.cfg.allUsers : st.cfg.users;
  let id = slug(name); if (all.some(u => u.id === id)) id += '-' + newId().slice(-3);
  const cap = num(st.newUser.startCapital) > 0 ? num(st.newUser.startCapital) : st.cfg.settings.startCapital;
  const rows = [userRow({ id, name, startCapital: cap, startDate: '', sort: (all.length + 1) * 10 })];
  if (!st.cfg.allUsers.length) rows.push(userRow({ ...st.cfg.users[0], sort: 0 }));
  st.newUser = { name: '', startCapital: '' };
  await save(rows, L(`${name} er lagt til.${all.length === 1 ? ' Simulatoren viser nå «Handler som» og statistikk per bruker.' : ''}`, `${name} has been added.${all.length === 1 ? ' The simulator now shows “Trading as” and statistics per user.' : ''}`));
}
async function removeUser(id) {
  if (st.armed !== 'user:' + id) { st.armed = 'user:' + id; return render(); }
  st.armed = '';
  const u = st.cfg.allUsers.find(x => x.id === id); if (!u) return;
  const first = st.cfg.users[0]?.id;
  try {
    const trades = tableRows(SRC.trades).filter(t => String(t.userId || first) === id).map(t => t.id);
    const days = tableRows(SRC.daily).filter(d => String(d.userId || first) === id).map(d => d.id);
    await deleteRows(SRC.trades, trades); await deleteRows(SRC.daily, days); await deleteRows(SRC.config, [u.rowId]);
    st.cfg = readConfig(); flash(L(`${u.name} er fjernet sammen med ${trades.length} handler.`, `${u.name} has been removed together with ${trades.length} trades.`));
  } catch (e) { flash(errText(e), false); }
}

// ---------- Hendelser ----------
root.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (act !== 'removeMarket' && act !== 'removeUser') st.armed = '';
  if (act === 'tab') { st.tab = v; st.msg = null; st.saved = ''; render(); }
  else if (act === 'clearMsg') { st.msg = null; render(); }
  else if (act === 'goto') qanvas.setup.goToPage(v).catch(err => flash(errText(err), false));
  else if (act === 'pickMarket') { if (e.target.closest('.switch')) return; st.market = v; st.creating = false; st.filter = ''; st.results = null; st.msg = null; render(); }
  else if (act === 'addPreset') addPreset(v);
  else if (act === 'restorePreset') restorePreset();
  else if (act === 'create') { st.creating = true; st.draft = { kind: 'stocks', currency: 'NOK', tz: 'Europe/Stockholm', open: '09:00', close: '17:30', days: 'weekdays', name: '' }; render(); }
  else if (act === 'createCancel') { st.creating = false; render(); }
  else if (act === 'createSave') createMarket();
  else if (act === 'removeMarket') removeMarket(v);
  else if (act === 'removeSymbol') removeSymbol(v);
  else if (act === 'all') setAll(v === '1');
  else if (act === 'addCodes') addCodes();
  else if (act === 'search') search();
  else if (act === 'addResult') addSymbols([{ symbol: v, name: el.dataset.n || v }]).then(n => { if (n) flash(L(`${v} er lagt til.`, `${v} has been added.`)); });
  else if (act === 'addUser') addUser();
  else if (act === 'removeUser') removeUser(v);
  else render();
});
root.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.codes != null) st.codes = el.value;
  else if (el.dataset.search != null) st.searchText = el.value;
  else if (el.dataset.filter != null) { st.filter = el.value; render(); }
  else if (el.dataset.nf) st.draft[el.dataset.nf] = el.value;
  else if (el.dataset.nu) st.newUser[el.dataset.nu] = el.value;
  else if (el.dataset.mf && st.creating) st.draft[el.dataset.mf] = el.value;
});
root.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.dataset.codes != null) { e.preventDefault(); addCodes(); }
  else if (e.target.dataset.search != null) { e.preventDefault(); search(); }
  else if (e.target.dataset.nu) { e.preventDefault(); addUser(); }
});
root.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.lang != null) setLanguage(el.value);
  else if (el.dataset.toggleMarket) toggleMarket(el.dataset.toggleMarket, el.checked);
  else if (el.dataset.marketName != null) { const name = el.value.trim(); if (name) updateMarket({ name }); }
  else if (el.dataset.mf && !st.creating) updateMarket({ [el.dataset.mf]: el.dataset.mf === 'close' && el.value === '23:59' ? '24:00' : el.value.trim() });
  else if (el.dataset.mf && st.creating) st.draft[el.dataset.mf] = el.value;
  else if (el.dataset.symActive) updateSymbol(el.dataset.symActive, { active: el.checked });
  else if (el.dataset.symKpi) updateSymbol(el.dataset.symKpi, { role: el.checked ? 'kpi' : '' });
  else if (el.dataset.symName) updateSymbol(el.dataset.symName, { name: el.value.trim() });
  else if (el.dataset.setting) saveSetting(el.dataset.setting, el.value);
  else if (el.name === 'viewMode') setViewMode(el.value);
  else if (el.dataset.userName) { const n = el.value.trim(); if (n) updateUser(el.dataset.userName, { name: n }); }
  else if (el.dataset.userCapital) { const c = num(el.value); if (c > 0) updateUser(el.dataset.userCapital, { startCapital: c }); }
  else if (el.dataset.userDate != null) updateUser(el.dataset.userDate, { startDate: el.value });
});

render();
parent.postMessage({ type: 'qanvas.ready' }, '*');
