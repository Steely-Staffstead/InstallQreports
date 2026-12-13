// ===================== Aksjesimulator =====================
// Kjøp og salg til gjeldende kurs, lagret i tabellen handler (én rad per handel, med bruker).
// Gevinst og tap beregnes etter FIFO (først kjøpt, først solgt), og kurtasje regnes inn i kostprisen.
// Brukere, startkapital og kurtasje ligger i tabellen oppsett. Med én bruker ser alt ut som en vanlig
// simulator; med flere brukere velger man hvem som handler, og Statistikk får en sammenligning per bruker.
// Total verdi per bruker lagres én gang per dag i tabellen daglig mens simulatoren er åpen, og ved hver handel.
// Tekster lages ved hver visning (språket kan byttes mens appen er åpen).
const MONTHS = () => L(['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des'], ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
const PERIODS = () => [['day', L('Dag', 'Day')], ['week', L('Uke', 'Week')], ['month', L('Måned', 'Month')], ['year', L('År', 'Year')]];
const PERIOD_WORD = () => L({ day: 'dag', week: 'uke', month: 'måned', year: 'år' }, { day: 'day', week: 'week', month: 'month', year: 'year' });
// Handelstypen lagres som 'Kjøp'/'Salg' i tabellen; dette er bare visningen.
const sideLabel = side => side === 'Kjøp' ? L('Kjøp', 'Buy') : L('Salg', 'Sell');
const PALETTE = ['#4f6ee8', '#16a3a3', '#e08a2c', '#8b5cf6', '#e05a7a', '#5b8c3a', '#2e86c1', '#c0392b'];
const root = document.getElementById('app');
const sim = {
  cfg: null, started: false, tab: 'trade', market: 'all', search: '', selected: '', side: 'buy', qty: 1, logFilter: 'all', period: 'week',
  busy: '', refreshing: false, progress: '', msg: null, settings: false, draft: {}, resetArmed: '', user: '', statsUser: '', cmp: 'pct',
  lastSnap: {}, lastSnapAt: 0, nextAt: 0, ta: '', taState: { period: '1y', overlays: { sma20: false, sma50: true, sma200: true, bb: true } }, taErr: ''
};

addEventListener('message', e => {
  const t = e.data?.type;
  if ((t === 'qanvas.init' || t === 'qanvas.update') && e.data.payload) onPayload(e.data.payload);
});
addEventListener('qanvas-theme', e => { applyTheme(e.detail?.theme || e.detail || null); render(); });

function onPayload(payload) {
  ingestPayload(payload);
  if (Array.isArray(payload.theme?.colors) && payload.theme.colors.length) sim.palette = payload.theme.colors;
  sim.cfg = readConfig();
  if (!sim.started) start(payload);
  if (!users().some(u => u.id === sim.user)) sim.user = users()[0].id;
  render();
  snapshotAll(false);
}
function start(payload) {
  sim.started = true;
  const p = payload?.context?.parameters || {}, saved = p[PARAM.user];
  const v = saved && typeof saved === 'object' ? (saved.value ?? saved.currentValue) : saved;
  sim.user = users().some(u => u.id === v) ? v : users()[0].id;
  refreshQuotes(true);
  setInterval(tick, 1000);
}

// ---------- Brukere og handler ----------
const users = () => sim.cfg?.users || [{ id: 'meg', name: L('Meg', 'Me'), startCapital: DEFAULTS.startCapital, startDate: '' }];
const multi = () => users().length > 1;
const userById = id => users().find(u => u.id === id) || users()[0];
const userName = id => userById(id)?.name || id;
const colorOf = id => { const list = sim.palette || PALETTE; return list[Math.max(0, users().findIndex(u => u.id === id)) % list.length]; };
function normTrade(r) {
  const out = { ...r };
  for (const k of ['quantity', 'price', 'fxRate', 'amountNok', 'feeNok', 'buyPrice', 'costNok', 'profitNok', 'profitPct']) out[k] = num(r[k]);
  if (!isFinite(out.feeNok)) out.feeNok = 0;
  out.userId = String(r.userId || users()[0].id);
  out.tradeTime = String(r.tradeTime || r.tradeDate || '');
  return out;
}
function allTrades() {
  return tableRows(SRC.trades).filter(r => r.id && r.symbol).map(normTrade).sort((a, b) => a.tradeTime < b.tradeTime ? -1 : a.tradeTime > b.tradeTime ? 1 : 0);
}
const tradesOf = id => allTrades().filter(t => t.userId === id);
function dailyOf(id) {
  return tableRows(SRC.daily).filter(r => String(r.userId || users()[0].id) === id && r.date).map(r => {
    const out = { id: r.id, date: String(r.date).slice(0, 10) };
    for (const k of ['cash', 'stockValue', 'totalValue', 'realizedNok', 'unrealizedNok', 'returnPct', 'trades']) out[k] = num(r[k]);
    return out;
  }).sort((a, b) => a.date < b.date ? -1 : 1);
}
function startOf(id) {
  const u = userById(id), t = tradesOf(id)[0];
  return { capital: u.startCapital, date: u.startDate || (t ? t.tradeDate : today()) };
}
const fee = () => ({ pct: sim.cfg?.settings.feePct ?? DEFAULTS.feePct, min: sim.cfg?.settings.minFee ?? DEFAULTS.minFee });
function feeFor(amount) { const f = fee(); if (!f.pct && !f.min) return 0; return round(Math.max(f.min, amount * f.pct / 100), 2); }

// ---------- Kurser ----------
const isFxMarket = m => m.kind === 'fx';
function tradeable() {
  const out = new Map();
  for (const m of activeMarkets(sim.cfg)) {
    if (isFxMarket(m)) continue;
    for (const s of m.symbols) {
      if (!s.active) continue;
      const q = Q.quotes.get(s.symbol);
      if (s.role === 'kpi' && (s.symbol.startsWith('^') || q?.type === 'INDEX')) continue;
      if (q && (q.type === 'INDEX' || q.type === 'CURRENCY')) continue;
      out.set(s.symbol, { symbol: s.symbol, name: s.name || q?.longName || s.symbol, market: m });
    }
  }
  return out;
}
function quoteOf(symbol) {
  const q = Q.quotes.get(symbol);
  if (!q) return null;
  const info = symbolInfo(sim.cfg, symbol);
  return { ...q, name: info?.name || q.longName || symbol, marketName: info?.marketName || '', m: info?.m || null };
}
function heldSymbols() { return [...new Set(allTrades().map(t => t.symbol))]; }
const qtyDecimals = q => q?.type === 'CRYPTOCURRENCY' || q?.m?.kind === 'crypto' ? 4 : 0;
const fmtQty = (v, d = 4) => nf(0, d).format(v);
const intervalMs = () => Math.max(0, sim.cfg?.settings.refreshMinutes || 0) * 60000;
function tick() {
  if (!sim.cfg || sim.refreshing || sim.busy) return;
  if (intervalMs() && Date.now() >= sim.nextAt) refreshQuotes(false);
}
async function refreshQuotes(all) {
  if (sim.refreshing || !sim.cfg) return;
  sim.nextAt = Date.now() + (intervalMs() || 3600000);
  const list = [...tradeable().values()];
  const held = heldSymbols();
  const isOpen = s => { const m = marketOfSymbol(sim.cfg, s); return m ? marketOpen(m) : true; };
  let symbols = [...new Set([...list.map(x => x.symbol), ...held])];
  if (!all) symbols = symbols.filter(isOpen);
  if (!symbols.length) return;
  sim.refreshing = true; sim.progress = L('Henter kurser …', 'Fetching prices …'); render();
  try {
    await fetchQuotes([...symbols, ...fxSymbolsFor(sim.cfg, symbols)], (d, t) => { sim.progress = t > 1 ? L(`Henter kurser … ${d} av ${t}`, `Fetching prices … ${d} of ${t}`) : L('Henter kurser …', 'Fetching prices …'); render(); });
    if (all) sim.msg = null;
  } catch (e) {
    sim.msg = { ok: false, text: errText(e) };
  } finally {
    sim.refreshing = false; sim.progress = ''; sim.nextAt = Date.now() + (intervalMs() || 3600000);
    render(); snapshotAll(false);
  }
}

// ---------- Beregning (FIFO) ----------
function portfolio(userId) {
  const start = startOf(userId), trades = tradesOf(userId);
  let cash = start.capital, realized = 0, fees = 0;
  const lots = new Map(), info = new Map(), openByBuy = new Map(), costByBuy = new Map();
  for (const t of trades) {
    if (!lots.has(t.symbol)) lots.set(t.symbol, []);
    const list = lots.get(t.symbol);
    info.set(t.symbol, { name: t.name, currency: t.currency, market: t.market });
    fees += t.feeNok;
    if (t.side === 'Kjøp') {
      cash -= t.amountNok + t.feeNok;
      const per = (t.amountNok + t.feeNok) / t.quantity;
      list.push({ id: t.id, qty: t.quantity, costNok: per, price: t.price, date: t.tradeDate });
      openByBuy.set(t.id, t.quantity); costByBuy.set(t.id, per);
    } else {
      cash += t.amountNok - t.feeNok;
      if (isFinite(t.profitNok)) realized += t.profitNok;
      let left = t.quantity;
      while (left > 1e-9 && list.length) {
        const lot = list[0], take = Math.min(left, lot.qty);
        lot.qty = round(lot.qty - take, 8); left = round(left - take, 8);
        openByBuy.set(lot.id, round((openByBuy.get(lot.id) || 0) - take, 8));
        if (lot.qty <= 1e-9) list.shift();
      }
    }
  }
  const positions = [], td = today();
  for (const [symbol, list] of lots) {
    const qty = round(list.reduce((a, l) => a + l.qty, 0), 8);
    if (qty <= 1e-9) continue;
    const meta = info.get(symbol), q = Q.quotes.get(symbol), fx = fxRate(meta.currency);
    const cost = list.reduce((a, l) => a + l.qty * l.costNok, 0), avgPrice = list.reduce((a, l) => a + l.qty * l.price, 0) / qty;
    const price = q ? q.price : avgPrice, value = isFinite(fx) ? qty * price * fx : cost;
    // Aksjer kjøpt i dag regnes fra kjøpskursen, eldre aksjer fra forrige sluttkurs.
    const dayChange = q && isFinite(q.prev) && isFinite(fx) ? list.reduce((a, l) => a + l.qty * (q.price - (l.date === td ? l.price : q.prev)), 0) * fx : NaN;
    positions.push({ symbol, name: symbolInfo(sim.cfg, symbol)?.name || meta.name, market: meta.market, currency: meta.currency, qty, cost, avgPrice, price, value, pl: value - cost, plPct: value / cost - 1, dayChange, stale: !q });
  }
  const stockValue = sum(positions, x => x.value), unrealized = sum(positions, x => x.pl), cost = sum(positions, x => x.cost), total = cash + stockValue;
  return { userId, start, trades, cash, positions, stockValue, unrealized, cost, realized, fees, total, day: sum(positions, x => x.dayChange), ret: total - start.capital, retPct: total / start.capital - 1, lots, openByBuy, costByBuy, complete: positions.every(x => !x.stale) };
}
function fifo(lots, symbol, qty) {
  let left = qty, cost = 0, local = 0;
  for (const lot of lots.get(symbol) || []) { if (left <= 1e-9) break; const take = Math.min(left, lot.qty); cost += take * lot.costNok; local += take * lot.price; left -= take; }
  return { cost, avgPrice: qty ? local / qty : NaN };
}
function maxQty(q, p) {
  const d = qtyDecimals(q);
  if (sim.side === 'sell') return p.positions.find(x => x.symbol === q.symbol)?.qty || 0;
  const priceNok = q.price * fxRate(q.currency);
  if (!(priceNok > 0)) return 0;
  const f = fee(), unit = 10 ** -d;
  let n = Math.floor(p.cash / priceNok / (1 + f.pct / 100) / unit) * unit;
  while (n > 0 && n * priceNok + feeFor(n * priceNok) > p.cash) n = round(n - unit, d);
  return round(Math.max(0, n), d);
}

// ---------- Handlinger ----------
async function execute() {
  if (sim.busy) return;
  const symbol = sim.selected, q0 = quoteOf(symbol), d = qtyDecimals(q0), qty = round(+sim.qty || 0, d), uid = sim.user;
  if (!q0 || !(qty > 0)) { sim.msg = { ok: false, text: L('Velg en aksje og et antall større enn 0.', 'Choose a stock and a quantity greater than 0.') }; return render(); }
  sim.busy = L('Henter gjeldende kurs …', 'Fetching current price …'); sim.msg = null; render();
  let fresh = false;
  try { const before = q0.time; await fetchQuotes([symbol, fxSymbolFor(q0.currency)]); fresh = (Q.quotes.get(symbol)?.time || 0) >= before; } catch { fresh = false; }
  try {
    const q = quoteOf(symbol) || q0, fx = fxRate(q.currency);
    if (!isFinite(fx)) throw new Error(L(`Mangler valutakurs for ${q.currency}. Trykk Oppdater kurser og prøv igjen.`, `Missing exchange rate for ${q.currency}. Click Update prices and try again.`));
    const p = portfolio(uid), buy = sim.side === 'buy';
    const amountNok = round(qty * q.price * fx, 2), feeNok = feeFor(amountNok);
    const t = {
      id: newId(), userId: uid, userName: userName(uid), tradeDate: today(), tradeTime: nowStamp(), symbol, name: q.name, market: q.marketName || '', side: buy ? 'Kjøp' : 'Salg',
      quantity: qty, price: q.price, currency: q.currency || 'NOK', fxRate: round(fx, 6), amountNok, feeNok, buyPrice: null, costNok: null, profitNok: null, profitPct: null
    };
    if (buy) {
      if (amountNok + feeNok > p.cash + 0.005) throw new Error(L(`Ikke nok kontanter. ${multi() ? userName(uid) + ' har' : 'Du har'} ${kr(p.cash, 2)}, og handelen koster ${kr(amountNok + feeNok, 2)}.`, `Not enough cash. ${multi() ? userName(uid) + ' has' : 'You have'} ${kr(p.cash, 2)}, and the trade costs ${kr(amountNok + feeNok, 2)}.`));
    } else {
      const held = p.positions.find(x => x.symbol === symbol)?.qty || 0;
      if (qty > held + 1e-9) throw new Error(L(`${multi() ? userName(uid) + ' eier' : 'Du eier'} bare ${fmtQty(held)} i ${tickerOf(symbol)}.`, `${multi() ? userName(uid) + ' owns' : 'You own'} only ${fmtQty(held)} of ${tickerOf(symbol)}.`));
      const f = fifo(p.lots, symbol, qty);
      t.costNok = round(f.cost, 2); t.buyPrice = round(f.avgPrice, 4);
      t.profitNok = round(amountNok - feeNok - f.cost, 2); t.profitPct = f.cost ? round(t.profitNok / f.cost, 4) : null;
    }
    sim.busy = L('Lagrer handelen …', 'Saving the trade …'); render();
    await upsertRows(SRC.trades, [t]);
    const result = buy ? '' : L(` Gevinst/tap: ${skr(t.profitNok, 2)}.`, ` Gain/loss: ${skr(t.profitNok, 2)}.`);
    const note = fresh ? '' : L(' Fikk ikke ny kurs fra leverandøren, så siste kjente kurs er brukt.', ' Could not get a new price from the provider, so the last known price was used.');
    const what = L(`${t.side} av ${fmtQty(qty)} ${tickerOf(symbol)} til`, `${buy ? 'Bought' : 'Sold'} ${fmtQty(qty)} ${tickerOf(symbol)} at`);
    sim.msg = { ok: true, text: `${multi() ? userName(uid) + ': ' : ''}${what} ${fmtPrice(q.price)} ${q.currency} = ${kr(amountNok, 2)}.${result}${note}` };
    sim.qty = 1;
    snapshot(uid, true);
  } catch (e) {
    sim.msg = { ok: false, text: errText(e) };
  } finally { sim.busy = ''; render(); }
}

async function snapshot(uid, force) {
  const p = portfolio(uid);
  if (!p.complete && !force) return;
  const d = today(), key = `${d}|${Math.round(p.total)}|${p.trades.length}`;
  if (sim.lastSnap[uid] === key) return;
  sim.lastSnap[uid] = key;
  const row = { id: `${uid}|${d}`, userId: uid, date: d, cash: round(p.cash, 2), stockValue: round(p.stockValue, 2), totalValue: round(p.total, 2), realizedNok: round(p.realized, 2), unrealizedNok: round(p.unrealized, 2), returnPct: round(p.retPct, 6), trades: p.trades.length };
  try { await upsertRows(SRC.daily, [row]); } catch { /* lagres ved neste endring */ }
}
function snapshotAll(force) {
  if (!sim.cfg || !Q.quotes.size || sim.refreshing) return;
  if (!force && Date.now() - sim.lastSnapAt < 120000) return;
  sim.lastSnapAt = Date.now();
  for (const u of users()) if (tradesOf(u.id).length) snapshot(u.id, force);
}

async function setUser(id) {
  if (!users().some(u => u.id === id)) return;
  sim.user = id; sim.msg = null; sim.resetArmed = '';
  render();
  try { await qanvas.parameters.set(PARAM.user, id); } catch { /* valget gjelder bare denne økten */ }
}
async function saveSettings() {
  const d = sim.draft, u = userById(sim.user);
  const capital = Math.max(0, num(d.startCapital) || 0);
  if (!(capital > 0)) { sim.msg = { ok: false, text: L('Startkapitalen må være større enn 0.', 'Starting capital must be greater than 0.') }; return render(); }
  const rows = [userRow({ ...u, name: String(d.name || '').trim() || u.name, startCapital: capital, startDate: d.startDate || '' }),
    settingRow('feePct', Math.max(0, num(d.feePct) || 0)), settingRow('minFee', Math.max(0, num(d.minFee) || 0))];
  if (String(d.newUser || '').trim()) {
    const name = String(d.newUser).trim(), id = slug(name) + (users().some(x => x.id === slug(name)) ? '-' + newId().slice(-3) : '');
    rows.push(userRow({ id, name, startCapital: sim.cfg.settings.startCapital, startDate: '', sort: (users().length + 1) * 10 }));
  }
  try {
    await upsertRows(SRC.config, rows);
    sim.cfg = readConfig(); sim.settings = false;
    sim.msg = { ok: true, text: L('Innstillingene er lagret.', 'Settings saved.') };
    snapshot(sim.user, true);
  } catch (e) { sim.msg = { ok: false, text: errText(e) }; }
  render();
}
async function resetUser() {
  const uid = sim.user;
  if (sim.resetArmed !== uid) { sim.resetArmed = uid; return render(); }
  sim.resetArmed = '';
  try {
    await deleteRows(SRC.trades, tradesOf(uid).map(t => t.id));
    await deleteRows(SRC.daily, dailyOf(uid).map(x => x.id));
    sim.lastSnap[uid] = '';
    sim.draft.startDate = today();
    await saveSettings();
    sim.msg = { ok: true, text: L(`Simuleringen for ${userName(uid)} er nullstilt og starter på nytt med startkapitalen.`, `The simulation for ${userName(uid)} has been reset and starts over with the starting capital.`) };
  } catch (e) { sim.msg = { ok: false, text: L('Kunne ikke nullstille: ', 'Could not reset: ') + errText(e) }; }
  render();
}
async function exportExcel() {
  const cols = [[L('Bruker', 'User'), 'text'], [L('Dato', 'Date'), 'date'], [L('Tid', 'Time'), 'text'], ['Ticker', 'text'], [L('Navn', 'Name'), 'text'], [L('Marked', 'Market'), 'text'], ['Type', 'text'], [L('Antall', 'Quantity'), 'number'], [L('Kurs', 'Price'), 'number'], [L('Valuta', 'Currency'), 'text'], [L('Valutakurs', 'Exchange rate'), 'number'], [L('Beløp NOK', 'Amount NOK'), 'number'], [L('Kurtasje NOK', 'Brokerage fee NOK'), 'number'], [L('Snitt kjøpskurs', 'Average purchase price'), 'number'], [L('Kostpris NOK', 'Cost NOK'), 'number'], [L('Gevinst/tap NOK', 'Gain/loss NOK'), 'number'], [L('Gevinst/tap %', 'Gain/loss %'), 'number']];
  const nz = v => isFinite(v) ? v : null;
  const list = multi() ? allTrades() : tradesOf(sim.user);
  const rows = list.map(t => [userName(t.userId), t.tradeDate, t.tradeTime.slice(11), tickerOf(t.symbol), t.name, t.market, sideLabel(t.side), t.quantity, t.price, t.currency, t.fxRate, t.amountNok, t.feeNok, nz(t.buyPrice), nz(t.costNok), nz(t.profitNok), nz(t.profitPct)]);
  try { await qanvas.export.excel({ fileName: L('Aksjesimulator - handler.xlsx', 'Stock simulator - trades.xlsx'), sheets: [{ name: L('Handler', 'Trades'), columns: cols.map(([name, type]) => ({ name, type })), rows }] }); }
  catch (e) { sim.msg = { ok: false, text: L('Eksport er bare tilgjengelig i Qanvas på PC: ', 'Export is only available in Qanvas on PC: ') + errText(e) }; render(); }
}

// ---------- Visning ----------
function render() {
  if (!sim.cfg) { root.innerHTML = `<div class='empty'>${L('Laster simulatoren …', 'Loading the simulator …')}</div>`; return; }
  const keep = [...root.querySelectorAll('[data-keep]')].map(el => [el.dataset.keep, el.scrollTop]);
  const active = document.activeElement, fid = active && active.id;
  const caret = fid && active.type !== 'number' && active.selectionStart != null ? [active.selectionStart, active.selectionEnd] : null;
  const p = portfolio(sim.user);
  root.innerHTML = header(p) + kpis(p) + tabs(p) + `<div class='view' data-keep='view'>${view(p)}</div>` + (sim.settings ? settings() : '');
  for (const [k, top] of keep) { const el = root.querySelector(`[data-keep='${k}']`); if (el) el.scrollTop = top; }
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); if (caret) { try { el.setSelectionRange(caret[0], caret[1]); } catch { /* ikke støttet */ } } } }
  if (sim.ta) drawTa();
}
function header(p) {
  const u = userById(sim.user);
  const times = [...Q.quotes.values()].map(q => q.time).filter(isFinite);
  const last = times.length ? quoteWhen(Math.max(...times)) : L('ingen kurser ennå', 'no prices yet');
  const who = multi() ? `<label class='who'>${L('Handler som', 'Trading as')} <select id='user'>${users().map(x => `<option value='${esc(x.id)}'${x.id === sim.user ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : '';
  const refresh = sim.refreshing ? esc(sim.progress || L('Oppdaterer …', 'Updating …')) : L('Oppdater kurser', 'Update prices');
  return `<div class='top'><div><h1>${L('Aksjesimulator', 'Stock simulator')} <span class='badge'>${L('SIMULERING', 'SIMULATION')}</span></h1>` +
    `<div class='status'>${esc(u.name)} · ${L('startet', 'started')} ${fmtDate(p.start.date)} ${L('med', 'with')} ${kr(p.start.capital)} · ${L('kurtasje', 'fee')} ${nf(2, 3).format(fee().pct)} %${fee().min ? ` (min. ${kr(fee().min)})` : ''} · ${L('siste kurs', 'last price')} ${last}</div></div>` +
    `<div class='actions'>${who}<button class='btn' data-act='refresh' ${sim.refreshing ? 'disabled' : ''}>${refresh}</button>` +
    `<button class='btn' data-act='settings'>${L('Innstillinger', 'Settings')}</button></div></div>`;
}
function kpis(p) {
  const sales = p.trades.filter(t => t.side === 'Salg').length;
  const k = (label, value, sub, cls = '', subCls = '') => `<div class='kpi'><div class='lbl'>${label}</div><b class='${cls}'>${value}</b><small class='${subCls}'>${sub}</small></div>`;
  return `<div class='kpis'>` +
    k(L('Total verdi', 'Total value'), kr(p.total), `${skr(p.ret)} (${pct(p.retPct)})`, '', tone(p.ret)) +
    k(L('Kontanter', 'Cash'), kr(p.cash), L(`${nf(0).format(p.total ? p.cash / p.total * 100 : 0)} % av verdien`, `${nf(0).format(p.total ? p.cash / p.total * 100 : 0)} % of the value`)) +
    k(L('Beholdning', 'Holdings'), kr(p.stockValue), L(`${p.positions.length} posisjoner`, `${p.positions.length} positions`)) +
    k(L('Urealisert', 'Unrealized'), skr(p.unrealized), p.cost ? L(`${pct(p.unrealized / p.cost)} på åpne posisjoner`, `${pct(p.unrealized / p.cost)} on open positions`) : L('Ingen åpne posisjoner', 'No open positions'), tone(p.unrealized)) +
    k(L('Realisert', 'Realized'), skr(p.realized), L(`${sales} salg · kurtasje ${kr(p.fees)}`, `${sales} sales · fees ${kr(p.fees)}`), tone(p.realized)) +
    k(L('I dag', 'Today'), skr(p.day), p.stockValue - p.day ? L(`${pct(p.day / (p.stockValue - p.day))} på beholdningen`, `${pct(p.day / (p.stockValue - p.day))} on holdings`) : L('Endring i beholdningen', 'Change in holdings'), tone(p.day)) + `</div>`;
}
function tabs(p) {
  const t = (id, label) => `<button class='${sim.tab === id && !sim.ta ? 'active' : ''}' data-act='tab' data-v='${id}'>${label}</button>`;
  return `<div class='tabs'>${t('trade', L('Handle', 'Trade'))}${t('hold', `${L('Beholdning', 'Holdings')} (${p.positions.length})`)}${t('log', `${L('Handler', 'Trades')} (${p.trades.length})`)}${t('stats', multi() ? L('Statistikk og brukere', 'Statistics and users') : L('Statistikk', 'Statistics'))}</div>`;
}
function view(p) {
  if (sim.ta) return taView(p);
  if (sim.tab === 'hold') return holdView(p);
  if (sim.tab === 'log') return logView(p);
  if (sim.tab === 'stats') return statsView(p);
  return tradeView(p);
}

function tradeView(p) {
  const s = sim.search.trim().toLowerCase(), held = new Map(p.positions.map(x => [x.symbol, x])), all = tradeable();
  for (const x of p.positions) if (!all.has(x.symbol)) all.set(x.symbol, { symbol: x.symbol, name: x.name, market: marketOfSymbol(sim.cfg, x.symbol) || { id: '', name: x.market } });
  const markets = [...new Map([...all.values()].map(x => [x.market.id, x.market])).values()];
  if (sim.market !== 'all' && !markets.some(m => m.id === sim.market)) sim.market = 'all';
  const list = [...all.values()]
    .filter(x => sim.market === 'all' || x.market.id === sim.market)
    .filter(x => !s || x.symbol.toLowerCase().includes(s) || x.name.toLowerCase().includes(s))
    .sort((a, b) => (held.has(b.symbol) - held.has(a.symbol)) || a.name.localeCompare(b.name, LOC()));
  const seg = (v, label) => `<button class='${sim.market === v ? 'active' : ''}' data-act='market' data-v='${esc(v)}'>${esc(label)}</button>`;
  const rows = list.map(x => {
    const q = Q.quotes.get(x.symbol), h = held.get(x.symbol), ch = q ? q.price / q.prev - 1 : NaN;
    return `<div class='row ${x.symbol === sim.selected ? 'sel' : ''}' data-act='pick' data-v='${esc(x.symbol)}'>` +
      `<div><b>${esc(tickerOf(x.symbol))}</b>${h ? ` <span class='own'>${fmtQty(h.qty)} ${L('stk', 'pcs')}</span>` : ''}<small>${esc(x.name)}${sim.market === 'all' && markets.length > 1 ? ' · ' + esc(x.market.name) : ''}</small></div>` +
      `<div class='num'><b>${q ? fmtPrice(q.price) : '…'}</b><small class='${tone(ch)}'>${q ? pct(ch) : (sim.refreshing ? L('henter', 'fetching') : L('ingen kurs', 'no price'))}</small></div></div>`;
  }).join('');
  const empty = `<div class='empty'>${all.size ? L('Ingen treff.', 'No matches.') : L('Ingen børser med aksjer er valgt. Gå til Oppsett-siden og legg til Oslo Børs, USA, Råvarer eller Krypto.', 'No stock markets are selected. Go to the Setup page and add Oslo Børs, USA, Commodities or Crypto.')}</div>`;
  return `<div class='trade'><div class='panel list'><input id='q' type='search' placeholder='${L('Søk etter navn eller ticker', 'Search by name or ticker')}' value='${esc(sim.search)}'>` +
    (markets.length > 1 ? `<div class='seg wrap'>${seg('all', L('Alle', 'All'))}${markets.map(m => seg(m.id, m.name)).join('')}</div>` : '') +
    `<div class='rows' data-keep='rows'>${rows || empty}</div></div>${orderPanel(p)}</div>`;
}
function orderPanel(p) {
  const q = quoteOf(sim.selected);
  if (!q) return `<div class='panel'><div class='empty'>${sim.selected && sim.refreshing ? L('Henter kurs …', 'Fetching price …') : L('Velg en aksje i listen for å kjøpe eller selge.', 'Choose a stock in the list to buy or sell.')}</div></div>`;
  const d = qtyDecimals(q), fx = fxRate(q.currency), pos = p.positions.find(x => x.symbol === q.symbol), held = pos ? pos.qty : 0;
  const buy = sim.side === 'buy', qty = Math.max(0, round(+sim.qty || 0, d));
  const amount = qty * q.price * fx, f = feeFor(amount), ch = q.price / q.prev - 1;
  let ok = qty > 0 && isFinite(fx) && !sim.busy, result, warn = '';
  if (buy) {
    const after = p.cash - amount - f;
    result = `<span>${L('Kontanter etter kjøp', 'Cash after purchase')}</span><b class='${after < 0 ? 'down' : ''}'>${kr(after, 2)}</b>`;
    if (after < -0.005) { ok = false; warn = `<div class='msg err'>${L(`Ikke nok kontanter. ${multi() ? esc(userName(sim.user)) + ' har' : 'Du har'} ${kr(p.cash, 2)}.`, `Not enough cash. ${multi() ? esc(userName(sim.user)) + ' has' : 'You have'} ${kr(p.cash, 2)}.`)}</div>`; }
  } else {
    const fi = fifo(p.lots, q.symbol, Math.min(qty, held)), pl = amount - f - fi.cost;
    result = `<span>${L('Gevinst/tap ved salg', 'Gain/loss on sale')}</span><b class='${tone(pl)}'>${held && qty ? skr(pl, 2) : '–'}</b>`;
    if (qty > held + 1e-9) { ok = false; warn = `<div class='msg err'>${L(`${multi() ? esc(userName(sim.user)) + ' eier' : 'Du eier'} ${fmtQty(held)} i ${esc(tickerOf(q.symbol))} og kan ikke selge flere.`, `${multi() ? esc(userName(sim.user)) + ' owns' : 'You own'} ${fmtQty(held)} of ${esc(tickerOf(q.symbol))} and cannot sell more.`)}</div>`; }
  }
  const fxLine = !q.currency || q.currency === 'NOK' ? '' : `<span>${L('Valutakurs', 'Exchange rate')} ${esc(q.currency)}/NOK</span><b>${isFinite(fx) ? nf(4).format(fx) : L('mangler', 'missing')}</b>`;
  const mine = tradesOf(sim.user).filter(t => t.symbol === q.symbol).slice(-5).reverse().map(t =>
    `<li><span class='pill ${t.side === 'Kjøp' ? 'b' : 's'}'>${sideLabel(t.side)}</span> ${fmtDate(t.tradeDate)} ${L('kl.', 'at')} ${t.tradeTime.slice(11, 16)} · ${fmtQty(t.quantity)} ${L('stk à', 'pcs @')} ${fmtPrice(t.price)} ${esc(t.currency)}` +
    (t.side === 'Salg' ? ` · <b class='${tone(t.profitNok)}'>${skr(t.profitNok)}</b>` : '') + `</li>`).join('');
  const label = sim.busy ? esc(sim.busy) : L(`${buy ? 'Kjøp' : 'Selg'} ${fmtQty(qty, d)} ${esc(tickerOf(q.symbol))} til gjeldende kurs${multi() ? ' for ' + esc(userName(sim.user)) : ''}`, `${buy ? 'Buy' : 'Sell'} ${fmtQty(qty, d)} ${esc(tickerOf(q.symbol))} at the current price${multi() ? ' for ' + esc(userName(sim.user)) : ''}`);
  return `<div class='panel order'>` +
    `<div class='ohead'><div><h2>${esc(q.name)}</h2><div class='sub'>${esc(tickerOf(q.symbol))} · ${esc(q.marketName)} · ${esc(q.currency)} · ${L('kurs', 'price')} ${esc(quoteWhen(q.time))}</div>` +
    `<button class='btn ta' data-act='ta' data-v='${esc(q.symbol)}'>📈 ${L('Vis teknisk analyse', 'Show technical analysis')}</button></div>` +
    `<div class='right'><div class='price'>${fmtPrice(q.price)} <small>${esc(q.currency)}</small></div><div class='${tone(ch)}'>${pct(ch)} ${L('i dag', 'today')}</div></div></div>` +
    `<div class='ogrid'><div><span>${L('Kurs i NOK', 'Price in NOK')}</span><b>${kr(q.price * fx, 2)}</b></div><div><span>${multi() ? esc(userName(sim.user)) + L(' eier', ' owns') : L('Du eier', 'You own')}</span><b>${fmtQty(held)} ${L('stk', 'pcs')}</b></div>` +
    `<div><span>${L('Snittkurs (kjøp)', 'Average price (purchase)')}</span><b>${pos ? fmtPrice(pos.avgPrice) + ' ' + esc(q.currency) : '–'}</b></div>` +
    `<div><span>${L('Gevinst/tap nå', 'Gain/loss now')}</span><b class='${pos ? tone(pos.pl) : ''}'>${pos ? `${skr(pos.pl)} (${pct(pos.plPct)})` : '–'}</b></div></div>` +
    `<div class='orow'><div class='side'><button class='b ${buy ? 'on' : ''}' data-act='side' data-v='buy'>${L('Kjøp', 'Buy')}</button><button class='s ${buy ? '' : 'on'}' data-act='side' data-v='sell'>${L('Selg', 'Sell')}</button></div>` +
    `<div class='qty'><label for='qty'>${L('Antall', 'Quantity')}</label><button class='btn' data-act='step' data-v='-1'>−</button><input id='qty' type='number' min='0' step='${d ? 10 ** -d : 1}' value='${qty}'>` +
    `<button class='btn' data-act='step' data-v='1'>+</button><button class='btn' data-act='max'>${L('Maks', 'Max')}</button></div></div>` +
    `<div class='summary'><span>${L('Kurs', 'Price')}</span><b>${fmtPrice(q.price)} ${esc(q.currency)}</b>${fxLine}<span>${L('Beløp', 'Amount')}</span><b>${kr(amount, 2)}</b><span>${L('Kurtasje', 'Brokerage fee')}</span><b>${kr(f, 2)}</b>${result}</div>` +
    warn + `<button class='btn big ${buy ? 'buy' : 'sell'}' data-act='exec' ${ok ? '' : 'disabled'}>${label}</button>` +
    (sim.msg && !sim.settings ? `<div class='msg ${sim.msg.ok ? 'ok' : 'err'}'>${esc(sim.msg.text)}</div>` : '') +
    `<p class='note'>${L('Når du trykker, hentes ny kurs, og handelen gjøres til gjeldende kurs.', 'When you click, a new price is fetched and the trade is made at the current price.')} ${d ? L('Kryptovaluta kan kjøpes i deler (fire desimaler).', 'Cryptocurrency can be bought in fractions (four decimals).') : L('Bare hele aksjer.', 'Whole shares only.')} ${L('Kursene kan være forsinket.', 'Prices may be delayed.')}</p>` +
    (mine ? `<h4>${L('Siste handler i', 'Latest trades in')} ${esc(tickerOf(q.symbol))}${multi() ? ' – ' + esc(userName(sim.user)) : ''}</h4><ul class='mine'>${mine}</ul>` : '') + `</div>`;
}
function holdView(p) {
  if (!p.positions.length) return `<div class='empty'>${L(`${multi() ? esc(userName(sim.user)) + ' har' : 'Du har'} ingen beholdning ennå. Gå til <b>Handle</b>, velg en aksje og trykk Kjøp.<br>Kontanter: ${kr(p.cash, 2)}`, `${multi() ? esc(userName(sim.user)) + ' has' : 'You have'} no holdings yet. Go to <b>Trade</b>, choose a stock and click Buy.<br>Cash: ${kr(p.cash, 2)}`)}</div>`;
  const share = v => p.total ? nf(1).format(v / p.total * 100) + ' %' : '–';
  const rows = [...p.positions].sort((a, b) => b.value - a.value).map(x =>
    `<tr data-act='pick' data-v='${esc(x.symbol)}' data-tab='trade'><td><b>${esc(tickerOf(x.symbol))}</b> <span class='nm'>${esc(x.name)}</span></td><td>${esc(x.market)}</td>` +
    `<td class='r'>${fmtQty(x.qty)}</td><td class='r'>${fmtPrice(x.avgPrice)} ${esc(x.currency)}</td><td class='r'>${fmtPrice(x.price)} ${esc(x.currency)}${x.stale ? ' *' : ''}</td>` +
    `<td class='r'>${kr(x.cost)}</td><td class='r'>${kr(x.value)}</td><td class='r ${tone(x.pl)}'>${skr(x.pl)}</td><td class='r ${tone(x.plPct)}'>${pct(x.plPct)}</td>` +
    `<td class='r ${tone(x.dayChange)}'>${skr(x.dayChange)}</td><td class='r'>${share(x.value)}</td>` +
    `<td class='r'><button class='btn ta sm' data-act='ta' data-v='${esc(x.symbol)}'>${L('Teknisk analyse', 'Technical analysis')}</button></td></tr>`).join('');
  return `<table class='t'><thead><tr><th>${L('Aksje', 'Stock')}</th><th>${L('Marked', 'Market')}</th><th class='r'>${L('Antall', 'Quantity')}</th><th class='r'>${L('Snittkurs', 'Average price')}</th><th class='r'>${L('Kurs nå', 'Price now')}</th><th class='r'>${L('Kostpris', 'Cost')}</th>` +
    `<th class='r'>${L('Markedsverdi', 'Market value')}</th><th class='r'>${L('Gevinst/tap', 'Gain/loss')}</th><th class='r'>%</th><th class='r'>${L('I dag', 'Today')}</th><th class='r'>${L('Andel', 'Share')}</th><th></th></tr></thead><tbody>${rows}` +
    `<tr><td><b>${L('Kontanter', 'Cash')}</b></td><td></td><td></td><td></td><td></td><td></td><td class='r'>${kr(p.cash)}</td><td></td><td></td><td></td><td class='r'>${share(p.cash)}</td><td></td></tr></tbody>` +
    `<tfoot><tr><td>${L('Sum', 'Total')}</td><td></td><td></td><td></td><td></td><td class='r'>${kr(p.cost)}</td><td class='r'>${kr(p.total)}</td>` +
    `<td class='r ${tone(p.unrealized)}'>${skr(p.unrealized)}</td><td class='r ${tone(p.unrealized)}'>${p.cost ? pct(p.unrealized / p.cost) : '–'}</td>` +
    `<td class='r ${tone(p.day)}'>${skr(p.day)}</td><td class='r'>100 %</td><td></td></tr></tfoot></table>` +
    `<p class='note'>${L('Kostpris inkluderer kurtasje. Klikk en rad for å handle.', 'Cost includes brokerage fees. Click a row to trade.')}${p.positions.some(x => x.stale) ? L(' * Mangler ny kurs – kjøpskurs er brukt.', ' * No current price – the purchase price is used.') : ''}</p>`;
}
function logView(p) {
  const showAll = multi() && sim.logFilter.startsWith('all-users');
  const base = showAll ? allTrades() : p.trades;
  if (!base.length) return `<div class='empty'>${L('Ingen handler ennå. Alle kjøp og salg logges her med dato, kurs, antall og gevinst/tap.', 'No trades yet. All purchases and sales are logged here with date, price, quantity and gain/loss.')}</div>` + (multi() ? `<div class='toolbar'><span></span><button class='btn' data-act='logf' data-v='${showAll ? 'all' : 'all-users'}'>${showAll ? L('Vis bare ', 'Show only ') + esc(userName(sim.user)) : L('Vis alle brukere', 'Show all users')}</button></div>` : '');
  const side = sim.logFilter.replace('all-users', '').replace(':', '') || 'all';
  const seg = (v, label) => `<button class='${side === v ? 'active' : ''}' data-act='logf' data-v='${showAll ? 'all-users:' : ''}${v}'>${label}</button>`;
  const list = base.filter(t => side === 'all' || (side === 'buy') === (t.side === 'Kjøp')).slice().reverse();
  const ports = new Map(users().map(u => [u.id, u.id === p.userId ? p : null]));
  const portOf = id => { if (!ports.get(id)) ports.set(id, portfolio(id)); return ports.get(id); };
  let realized = 0, open = 0;
  const rows = list.map(t => {
    const b = t.side === 'Kjøp', pp = portOf(t.userId);
    let pl, plPct, status;
    if (b) {
      const rem = Math.max(0, pp.openByBuy.get(t.id) || 0), q = Q.quotes.get(t.symbol), per = pp.costByBuy.get(t.id), now = q ? q.price * fxRate(q.currency) : NaN;
      pl = rem && isFinite(now) ? rem * (now - per) : NaN; plPct = rem && isFinite(now) ? now / per - 1 : NaN;
      if (isFinite(pl)) open += pl;
      status = rem > 1e-9 ? (Math.abs(rem - t.quantity) < 1e-9 ? L('Åpen', 'Open') : L(`${fmtQty(rem)} av ${fmtQty(t.quantity)} åpne`, `${fmtQty(rem)} of ${fmtQty(t.quantity)} open`)) : L('Solgt', 'Sold');
    } else { pl = t.profitNok; plPct = t.profitPct; if (isFinite(pl)) realized += pl; status = L('Realisert', 'Realized'); }
    const plText = b ? (isFinite(pl) ? `<i>${skr(pl)}</i>` : '–') : skr(pl);
    return `<tr>${showAll ? `<td><span class='ucol' style='background:${colorOf(t.userId)}'></span>${esc(userName(t.userId))}</td>` : ''}<td>${fmtDate(t.tradeDate)}</td><td>${t.tradeTime.slice(11, 16)}</td><td><b>${esc(tickerOf(t.symbol))}</b> <span class='nm'>${esc(t.name)}</span></td>` +
      `<td><span class='pill ${b ? 'b' : 's'}'>${sideLabel(t.side)}</span></td><td class='r'>${fmtQty(t.quantity)}</td>` +
      `<td class='r'>${b ? fmtPrice(t.price) : fmtPrice(t.buyPrice)}</td><td class='r'>${b ? '' : fmtPrice(t.price)}</td><td>${esc(t.currency)}</td>` +
      `<td class='r'>${kr(t.amountNok, 2)}</td><td class='r'>${kr(t.feeNok, 2)}</td><td class='r ${tone(pl)}'>${plText}</td><td class='r ${tone(plPct)}'>${pct(plPct)}</td><td>${status}</td></tr>`;
  }).join('');
  return `<div class='toolbar'><div class='seg inline'>${seg('all', L('Alle', 'All'))}${seg('buy', L('Kjøp', 'Buy'))}${seg('sell', L('Salg', 'Sell'))}</div>` +
    `<div class='actions'>${multi() ? `<button class='btn' data-act='logf' data-v='${showAll ? side : 'all-users:' + side}'>${showAll ? L('Vis bare ', 'Show only ') + esc(userName(sim.user)) : L('Vis alle brukere', 'Show all users')}</button>` : ''}<button class='btn' data-act='export'>${L('Eksporter til Excel', 'Export to Excel')}</button></div></div>` +
    `<table class='t'><thead><tr>${showAll ? `<th>${L('Bruker', 'User')}</th>` : ''}<th>${L('Dato', 'Date')}</th><th>${L('Kl.', 'Time')}</th><th>${L('Aksje', 'Stock')}</th><th>Type</th><th class='r'>${L('Antall', 'Quantity')}</th><th class='r'>${L('Kjøpskurs', 'Purchase price')}</th><th class='r'>${L('Salgskurs', 'Sale price')}</th><th>${L('Valuta', 'Currency')}</th>` +
    `<th class='r'>${L('Beløp (NOK)', 'Amount (NOK)')}</th><th class='r'>${L('Kurtasje', 'Fee')}</th><th class='r'>${L('Gevinst/tap', 'Gain/loss')}</th><th class='r'>%</th><th>Status</th></tr></thead><tbody>${rows}</tbody>` +
    `<tfoot><tr><td colspan='${showAll ? 11 : 10}'>${L('Realisert gevinst/tap · foreløpig (kursiv) på åpne kjøp', 'Realized gain/loss · provisional (italics) on open purchases')}</td><td class='r ${tone(realized)}'>${skr(realized)}</td><td></td><td class='${tone(open)}'><i>${skr(open)}</i></td></tr></tfoot></table>` +
    `<p class='note'>${L('Ved salg er kjøpskurs snittet av aksjene som selges (først kjøpt, først solgt). Foreløpig gevinst/tap gjelder aksjer fra kjøpet som ikke er solgt, regnet med gjeldende kurs. Beløp er omregnet til NOK med valutakursen på handelstidspunktet.', 'For sales, the purchase price is the average of the shares sold (first in, first out). Provisional gain/loss applies to shares from the purchase that have not been sold, calculated at the current price. Amounts are converted to NOK at the exchange rate at the time of the trade.')}</p>`;
}

// ---------- Statistikk ----------
function isoWeek(date) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 3 - (d.getUTCDay() + 6) % 7);
  const year = d.getUTCFullYear(), jan4 = new Date(Date.UTC(year, 0, 4));
  const week = 1 + Math.round(((d - jan4) / 864e5 - 3 + (jan4.getUTCDay() + 6) % 7) / 7);
  return { key: `${year}-U${String(week).padStart(2, '0')}`, label: L(`Uke ${week} ${year}`, `Week ${week} ${year}`) };
}
function periodOf(date, period) {
  if (period === 'day') return { key: date, label: fmtDate(date) };
  if (period === 'week') return isoWeek(date);
  if (period === 'month') return { key: date.slice(0, 7), label: `${MONTHS()[+date.slice(5, 7) - 1]} ${date.slice(0, 4)}` };
  return { key: date.slice(0, 4), label: date.slice(0, 4) };
}
function valueSeries(p) {
  const map = new Map([[p.start.date, p.start.capital]]);
  for (const d of dailyOf(p.userId)) if (d.date >= p.start.date && isFinite(d.totalValue)) map.set(d.date, d.totalValue);
  map.set(today(), p.total);
  return [...map].sort((x, y) => x[0] < y[0] ? -1 : 1).map(([date, v]) => ({ date, v }));
}
function periodRows(p, series) {
  const map = new Map();
  const get = date => { const k = periodOf(date, sim.period); if (!map.has(k.key)) map.set(k.key, { key: k.key, label: k.label, buys: 0, sells: 0, gains: 0, losses: 0, end: NaN }); return map.get(k.key); };
  for (const t of p.trades) { const r = get(t.tradeDate); if (t.side === 'Kjøp') r.buys += t.amountNok; else { r.sells += t.amountNok; if (t.profitNok > 0) r.gains += t.profitNok; else if (t.profitNok < 0) r.losses += t.profitNok; } }
  for (const s of series) get(s.date).end = s.v;
  const rows = [...map.values()].sort((a, b) => a.key < b.key ? -1 : 1);
  let prev = p.start.capital;
  for (const r of rows) { if (!isFinite(r.end)) r.end = prev; r.net = r.gains + r.losses; r.change = r.end - prev; r.changePct = prev ? r.change / prev : NaN; prev = r.end; }
  return rows;
}
const dayNo = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
function lineChart(pts, base) {
  if (pts.length < 2) return `<div class='empty'>${L(`Grafen fylles ut etter hvert som dagene går. Verdi i dag: ${kr(pts[0]?.v)}.`, `The chart fills in as the days go by. Value today: ${kr(pts[0]?.v)}.`)}</div>`;
  const W = 640, H = 230, PL = 66, R = 14, T = 14, B = 26;
  const x0 = dayNo(pts[0].date), x1 = dayNo(pts[pts.length - 1].date);
  const vals = pts.map(p => p.v).concat(base);
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.02 || 1; lo -= pad; hi += pad;
  const X = d => PL + (dayNo(d) - x0) / Math.max(1, x1 - x0) * (W - PL - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B), f = v => v.toFixed(1);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${f(X(p.date))},${f(Y(p.v))}`).join(' '), last = pts[pts.length - 1];
  const area = `${line} L${f(X(last.date))},${H - B} L${PL},${H - B} Z`;
  const grid = [0, 0.5, 1].map(k => lo + (hi - lo) * k).map(v => `<line class='gl' x1='${PL}' x2='${W - R}' y1='${f(Y(v))}' y2='${f(Y(v))}'/><text x='${PL - 6}' y='${f(Y(v) + 3)}' text-anchor='end'>${nf(0).format(v)}</text>`).join('');
  return `<svg class='chart' viewBox='0 0 ${W} ${H}' role='img' aria-label='${L('Verdiutvikling', 'Value over time')}'>${grid}<path class='area' d='${area}'/>` +
    `<line class='base' x1='${PL}' x2='${W - R}' y1='${f(Y(base))}' y2='${f(Y(base))}'/><path class='line' d='${line}'/><circle class='dot' cx='${f(X(last.date))}' cy='${f(Y(last.v))}' r='3.5'/>` +
    `<text x='${PL}' y='${H - 8}'>${fmtDate(pts[0].date)}</text><text x='${W - R}' y='${H - 8}' text-anchor='end'>${fmtDate(last.date)}</text><text x='${W - R}' y='${f(Y(base) - 5)}' text-anchor='end'>Start ${kr(base)}</text></svg>`;
}
function barChart(rows) {
  if (!rows.some(r => r.gains || r.losses)) return `<div class='empty'>${L('Ingen salg ennå. Gevinst og tap vises her ved salg.', 'No sales yet. Gains and losses appear here when you sell.')}</div>`;
  const W = 640, H = 210, PL = 66, R = 10, T = 12, B = 30;
  const hi = Math.max(1, ...rows.map(r => r.gains)), lo = Math.min(-1, ...rows.map(r => r.losses));
  const Y = v => T + (hi - v) / (hi - lo) * (H - T - B), f = v => v.toFixed(1);
  const bw = (W - PL - R) / rows.length, w = Math.min(34, bw * 0.6);
  const short = l => sim.period === 'day' ? (LANG === 'no' ? l.slice(0, 5) : l.slice(5)) : sim.period === 'week' ? l.split(' ').slice(0, 2).join(' ') : l;
  const grid = [hi, 0, lo].map(v => `<line class='gl' x1='${PL}' x2='${W - R}' y1='${f(Y(v))}' y2='${f(Y(v))}'/><text x='${PL - 6}' y='${f(Y(v) + 3)}' text-anchor='end'>${nf(0).format(v)}</text>`).join('');
  const bars = rows.map((r, i) => {
    const cx = PL + bw * (i + 0.5), x = f(cx - w / 2);
    return (r.gains ? `<rect class='bu' x='${x}' y='${f(Y(r.gains))}' width='${f(w)}' height='${f(Y(0) - Y(r.gains))}' rx='2'><title>${r.label}: ${L('gevinst', 'gain')} ${kr(r.gains)}</title></rect>` : '') +
      (r.losses ? `<rect class='bd' x='${x}' y='${f(Y(0))}' width='${f(w)}' height='${f(Y(r.losses) - Y(0))}' rx='2'><title>${r.label}: ${L('tap', 'loss')} ${kr(r.losses)}</title></rect>` : '') +
      (r.gains || r.losses ? `<line class='net' x1='${f(cx - w / 2 - 3)}' x2='${f(cx + w / 2 + 3)}' y1='${f(Y(r.net))}' y2='${f(Y(r.net))}'><title>${L('Netto', 'Net')} ${skr(r.net)}</title></line>` : '') +
      `<text x='${f(cx)}' y='${H - 10}' text-anchor='middle'>${esc(short(r.label))}</text>`;
  }).join('');
  return `<svg class='chart' viewBox='0 0 ${W} ${H}' role='img' aria-label='${L('Gevinst og tap per periode', 'Gain and loss per period')}'>${grid}${bars}</svg><div class='legend'><span class='up'>■ ${L('Gevinst', 'Gain')}</span><span class='down'>■ ${L('Tap', 'Loss')}</span><span>▬ ${L('Netto', 'Net')}</span></div>`;
}
function statsToolbar(extra = '') {
  const seg = PERIODS().map(([v, label]) => `<button class='${sim.period === v ? 'active' : ''}' data-act='period' data-v='${v}'>${label}</button>`).join('');
  const pick = multi() ? `<label class='who'>${L('Vis', 'Show')} <select id='statsUser'><option value='*'${sim.statsUser === '*' ? ' selected' : ''}>${L('Alle brukere – sammenligning', 'All users – comparison')}</option>${users().map(u => `<option value='${esc(u.id)}'${sim.statsUser === u.id ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : '';
  return `<div class='toolbar'><div class='actions'>${pick}${extra}</div><div class='seg inline'>${seg}</div></div>`;
}
function statsView(p) {
  if (multi()) {
    if (!sim.statsUser) sim.statsUser = '*';
    if (sim.statsUser === '*') return compareView();
    if (sim.statsUser !== p.userId) p = portfolio(userById(sim.statsUser).id);
  }
  const series = valueSeries(p), rows = periodRows(p, series), word = PERIOD_WORD()[sim.period];
  const sales = p.trades.filter(t => t.side === 'Salg' && isFinite(t.profitNok)), wins = sales.filter(t => t.profitNok > 0), losses = sales.filter(t => t.profitNok < 0);
  const best = sales.reduce((a, t) => !a || t.profitNok > a.profitNok ? t : a, null), worst = sales.reduce((a, t) => !a || t.profitNok < a.profitNok ? t : a, null);
  let peak = -Infinity, dd = 0; for (const s of series) { peak = Math.max(peak, s.v); dd = Math.min(dd, s.v / peak - 1); }
  const m = (label, value, cls = '', sub = '') => `<div><span>${label}</span><b class='${cls}'>${value}</b><small>${sub || '&nbsp;'}</small></div>`;
  const tradeSub = t => t ? `${esc(tickerOf(t.symbol))} ${fmtDate(t.tradeDate)}` : '';
  const buys = p.trades.filter(t => t.side === 'Kjøp').length;
  const minis = m(L('Avkastning', 'Return'), skr(p.ret), tone(p.ret), pct(p.retPct)) + m(L('Realisert', 'Realized'), skr(p.realized), tone(p.realized), L(`${sales.length} salg`, `${sales.length} sales`)) +
    m(L('Urealisert', 'Unrealized'), skr(p.unrealized), tone(p.unrealized), p.cost ? pct(p.unrealized / p.cost) : '') +
    m(L('Treffsikkerhet', 'Hit rate'), sales.length ? nf(0).format(wins.length / sales.length * 100) + ' %' : '–', '', L(`${wins.length} av ${sales.length} salg med gevinst`, `${wins.length} of ${sales.length} sales with a gain`)) +
    m(L('Snitt gevinst', 'Average gain'), wins.length ? skr(sum(wins, t => t.profitNok) / wins.length) : '–', 'up') + m(L('Snitt tap', 'Average loss'), losses.length ? skr(sum(losses, t => t.profitNok) / losses.length) : '–', 'down') +
    m(L('Beste handel', 'Best trade'), best ? skr(best.profitNok) : '–', best ? tone(best.profitNok) : '', tradeSub(best)) + m(L('Verste handel', 'Worst trade'), worst ? skr(worst.profitNok) : '–', worst ? tone(worst.profitNok) : '', tradeSub(worst)) +
    m(L('Største fall fra topp', 'Largest drop from peak'), pct(dd), tone(dd), L('Basert på daglig verdi', 'Based on daily value')) + m(L('Høyeste verdi', 'Highest value'), kr(Math.max(...series.map(s => s.v)))) +
    m(L('Handler', 'Trades'), L(`${buys} kjøp / ${p.trades.length - buys} salg`, `${buys} buys / ${p.trades.length - buys} sales`)) + m(L('Kurtasje betalt', 'Fees paid'), kr(p.fees, 2));
  const alloc = [...p.positions.map(x => [tickerOf(x.symbol), x.value]), [L('Kontanter', 'Cash'), p.cash]].sort((a, b) => b[1] - a[1]).map(([label, v]) =>
    `<li><span>${esc(label)}</span><b>${kr(v)} · ${p.total ? nf(1).format(v / p.total * 100) : 0} %</b><div class='bar'><i style='width:${Math.max(0, Math.min(100, v / p.total * 100)).toFixed(1)}%'></i></div></li>`).join('');
  const table = rows.slice().reverse().map(r => `<tr><td>${r.label}</td><td class='r'>${r.buys ? kr(r.buys) : ''}</td><td class='r'>${r.sells ? kr(r.sells) : ''}</td>` +
    `<td class='r up'>${r.gains ? skr(r.gains) : ''}</td><td class='r down'>${r.losses ? skr(r.losses) : ''}</td><td class='r ${tone(r.net)}'>${r.gains || r.losses ? skr(r.net) : ''}</td>` +
    `<td class='r'>${kr(r.end)}</td><td class='r ${tone(r.change)}'>${skr(r.change)}</td><td class='r ${tone(r.changePct)}'>${pct(r.changePct)}</td></tr>`).join('');
  const whose = multi() ? ` – ${esc(userName(p.userId))}` : '';
  return statsToolbar() + `<div class='stats'>` +
    `<div class='card'><h3>${L('Verdiutvikling', 'Value over time')}${whose} <small>${L('Total verdi mot startkapital', 'Total value vs starting capital')}</small></h3>${lineChart(series, p.start.capital)}</div>` +
    `<div class='card'><h3>${L('Nøkkeltall', 'Key figures')}${whose}</h3><div class='mini'>${minis}</div></div>` +
    `<div class='card'><h3>${L('Gevinst og tap per', 'Gain and loss per')} ${word} <small>${L('Realisert ved salg, siste 12', 'Realized on sale, last 12')}</small></h3>${barChart(rows.slice(-12))}</div>` +
    `<div class='card'><h3>${L('Fordeling', 'Allocation')} <small>${L('Andel av total verdi', 'Share of total value')}</small></h3><ul class='alloc'>${alloc}</ul></div>` +
    `<div class='card wide'><h3>${L('Per', 'Per')} ${word}</h3><table class='t'><thead><tr><th>${L('Periode', 'Period')}</th><th class='r'>${L('Kjøpt for', 'Bought for')}</th><th class='r'>${L('Solgt for', 'Sold for')}</th><th class='r'>${L('Gevinster', 'Gains')}</th>` +
    `<th class='r'>${L('Tap', 'Losses')}</th><th class='r'>${L('Netto realisert', 'Net realized')}</th><th class='r'>${L('Verdi ved slutt', 'Value at end')}</th><th class='r'>${L('Endring i verdi', 'Change in value')}</th><th class='r'>${L('Endring %', 'Change %')}</th></tr></thead><tbody>${table}</tbody></table></div></div>` +
    `<p class='note'>${L('Total verdi lagres én gang per dag mens simulatoren er åpen, og ved hver handel.', 'Total value is saved once a day while the simulator is open, and with every trade.')}</p>`;
}
// Sammenligning: utvikling per bruker (avkastning i % eller verdi i kr), rangering og gevinst/tap per periode.
function multiChart(seriesList) {
  const pts = seriesList.flatMap(s => s.points);
  if (pts.length < 2 || seriesList.every(s => s.points.length < 2)) return `<div class='empty'>${L('Grafen fylles ut etter hvert som dagene går.', 'The chart fills in as the days go by.')}</div>`;
  const W = 760, H = 260, PL = 70, R = 110, T = 14, B = 26, f = v => v.toFixed(1);
  const dates = pts.map(p => p.date).sort(), x0 = dayNo(dates[0]), x1 = dayNo(dates[dates.length - 1]);
  const vals = pts.map(p => p.y).concat(sim.cmp === 'pct' ? [0] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.02 || 1; lo -= pad; hi += pad;
  const X = d => PL + (dayNo(d) - x0) / Math.max(1, x1 - x0) * (W - PL - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const fmtY = v => sim.cmp === 'pct' ? nf(1).format(v * 100) + ' %' : nf(0).format(v);
  const grid = [0, 0.25, 0.5, 0.75, 1].map(k => lo + (hi - lo) * k).map(v => `<line class='gl' x1='${PL}' x2='${W - R}' y1='${f(Y(v))}' y2='${f(Y(v))}'/><text x='${PL - 6}' y='${f(Y(v) + 3)}' text-anchor='end'>${fmtY(v)}</text>`).join('');
  const zero = sim.cmp === 'pct' ? `<line class='base' x1='${PL}' x2='${W - R}' y1='${f(Y(0))}' y2='${f(Y(0))}'/>` : '';
  const lines = seriesList.map(s => {
    if (!s.points.length) return '';
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${f(X(p.date))},${f(Y(p.y))}`).join(' '), last = s.points[s.points.length - 1];
    return `<path d='${d}' fill='none' stroke='${s.color}' stroke-width='2.2'/><circle cx='${f(X(last.date))}' cy='${f(Y(last.y))}' r='3.5' fill='${s.color}'/>` +
      `<text x='${f(X(last.date) + 7)}' y='${f(Y(last.y) + 3)}' style='fill:${s.color};font-weight:600'>${esc(s.name)} ${fmtY(last.y)}</text>`;
  }).join('');
  return `<svg class='chart' viewBox='0 0 ${W} ${H}' role='img' aria-label='${L('Utvikling per bruker', 'Performance per user')}'>${grid}${zero}${lines}<text x='${PL}' y='${H - 8}'>${fmtDate(dates[0])}</text><text x='${W - R}' y='${H - 8}' text-anchor='end'>${fmtDate(dates[dates.length - 1])}</text></svg>`;
}
function compareView() {
  const ports = users().map(u => portfolio(u.id));
  const seriesList = ports.map(p => ({ id: p.userId, name: userName(p.userId), color: colorOf(p.userId), points: valueSeries(p).map(s => ({ date: s.date, y: sim.cmp === 'pct' ? s.v / p.start.capital - 1 : s.v })) }));
  const ranked = [...ports].sort((a, b) => b.retPct - a.retPct);
  const rows = ranked.map((p, i) => {
    const sales = p.trades.filter(t => t.side === 'Salg' && isFinite(t.profitNok)), wins = sales.filter(t => t.profitNok > 0).length;
    return `<tr data-act='statsUser' data-v='${esc(p.userId)}'><td>${i + 1}</td><td><span class='ucol' style='background:${colorOf(p.userId)}'></span><b>${esc(userName(p.userId))}</b></td>` +
      `<td class='r'>${kr(p.start.capital)}</td><td class='r'>${kr(p.total)}</td><td class='r ${tone(p.ret)}'>${skr(p.ret)}</td><td class='r ${tone(p.retPct)}'>${pct(p.retPct)}</td>` +
      `<td class='r ${tone(p.realized)}'>${skr(p.realized)}</td><td class='r ${tone(p.unrealized)}'>${skr(p.unrealized)}</td><td class='r ${tone(p.day)}'>${skr(p.day)}</td>` +
      `<td class='r'>${p.positions.length}</td><td class='r'>${p.trades.length}</td><td class='r'>${sales.length ? nf(0).format(wins / sales.length * 100) + ' %' : '–'}</td><td class='r'>${kr(p.fees)}</td></tr>`;
  }).join('');
  // Realisert gevinst/tap per periode og bruker
  const keys = new Map();
  for (const p of ports) for (const t of p.trades) if (t.side === 'Salg' && isFinite(t.profitNok)) { const k = periodOf(t.tradeDate, sim.period); if (!keys.has(k.key)) keys.set(k.key, { label: k.label, by: {} }); const e = keys.get(k.key); e.by[p.userId] = (e.by[p.userId] || 0) + t.profitNok; }
  const periods = [...keys.entries()].sort((a, b) => a[0] < b[0] ? 1 : -1).slice(0, 12);
  const ptable = periods.length ? `<table class='t'><thead><tr><th>${L('Periode', 'Period')}</th>${ports.map(p => `<th class='r'><span class='ucol' style='background:${colorOf(p.userId)}'></span>${esc(userName(p.userId))}</th>`).join('')}</tr></thead><tbody>` +
    periods.map(([, e]) => `<tr><td>${e.label}</td>${ports.map(p => { const v = e.by[p.userId]; return `<td class='r ${tone(v)}'>${isFinite(v) ? skr(v) : ''}</td>`; }).join('')}</tr>`).join('') + `</tbody></table>` : `<div class='empty'>${L('Ingen salg ennå.', 'No sales yet.')}</div>`;
  const mode = `<div class='seg inline'><button class='${sim.cmp === 'pct' ? 'active' : ''}' data-act='cmp' data-v='pct'>${L('Avkastning %', 'Return %')}</button><button class='${sim.cmp === 'value' ? 'active' : ''}' data-act='cmp' data-v='value'>${L('Verdi kr', 'Value NOK')}</button></div>`;
  const leader = ranked[0];
  return statsToolbar(mode) + `<div class='stats'>` +
    `<div class='card wide'><h3>${L('Utvikling per bruker', 'Performance per user')} <small>${sim.cmp === 'pct' ? L('Avkastning i prosent av startkapitalen', 'Return as a percentage of starting capital') : L('Total verdi i kroner', 'Total value in NOK')}</small></h3>${multiChart(seriesList)}</div>` +
    `<div class='card wide'><h3>${L('Rangering', 'Ranking')} <small>${leader ? L(`${esc(userName(leader.userId))} leder med ${pct(leader.retPct)}`, `${esc(userName(leader.userId))} leads with ${pct(leader.retPct)}`) : ''} · ${L('klikk en rad for å se brukeren', 'click a row to see the user')}</small></h3><table class='t'><thead><tr><th>#</th><th>${L('Bruker', 'User')}</th><th class='r'>${L('Startkapital', 'Starting capital')}</th><th class='r'>${L('Total verdi', 'Total value')}</th><th class='r'>${L('Avkastning', 'Return')}</th><th class='r'>%</th>` +
    `<th class='r'>${L('Realisert', 'Realized')}</th><th class='r'>${L('Urealisert', 'Unrealized')}</th><th class='r'>${L('I dag', 'Today')}</th><th class='r'>${L('Posisjoner', 'Positions')}</th><th class='r'>${L('Handler', 'Trades')}</th><th class='r'>${L('Treff', 'Hit rate')}</th><th class='r'>${L('Kurtasje', 'Fees')}</th></tr></thead><tbody>${rows}</tbody></table></div>` +
    `<div class='card wide'><h3>${L(`Realisert gevinst/tap per ${PERIOD_WORD()[sim.period]} og bruker`, `Realized gain/loss per ${PERIOD_WORD()[sim.period]} and user`)} <small>${L('Siste 12', 'Last 12')}</small></h3>${ptable}</div></div>` +
    `<p class='note'>${L('Verdien per bruker lagres én gang per dag mens simulatoren er åpen, og ved hver handel. Med Edit together slått på kan flere registrere handler i samme fil samtidig.', 'The value per user is saved once a day while the simulator is open, and with every trade. With Edit together turned on, several people can record trades in the same file at the same time.')}</p>`;
}

function settings() {
  const d = sim.draft, u = userById(sim.user);
  const field = (id, label, type, value, extra = '') => `<label for='set-${id}'>${label}</label><input id='set-${id}' data-f='${id}' type='${type}' value='${esc(value ?? '')}' ${extra}>`;
  return `<div class='modal'><div class='dialog'><h3>${L('Innstillinger', 'Settings')}</h3>` +
    `<h4>${multi() ? L('Bruker: ', 'User: ') + esc(u.name) : L('Porteføljen', 'Portfolio')}</h4>` +
    field('name', multi() ? L('Navn', 'Name') : L('Navn på porteføljen', 'Portfolio name'), 'text', d.name) +
    `<div class='two'><div>${field('startCapital', L('Startkapital (kr)', 'Starting capital (NOK)'), 'number', d.startCapital, `min='1000' step='1000'`)}</div><div>${field('startDate', L('Startdato', 'Start date'), 'date', d.startDate)}</div></div>` +
    `<h4>${L('Kurtasje (gjelder alle brukere)', 'Brokerage fee (applies to all users)')}</h4>` +
    `<div class='two'><div>${field('feePct', L('Kurtasje (%)', 'Brokerage fee (%)'), 'number', d.feePct, `min='0' step='0.01'`)}</div><div>${field('minFee', L('Minste kurtasje (kr)', 'Minimum fee (NOK)'), 'number', d.minFee, `min='0' step='1'`)}</div></div>` +
    `<h4>${L('Flere brukere', 'More users')}</h4>` + field('newUser', L('Legg til en bruker (navn)', 'Add a user (name)'), 'text', d.newUser, `placeholder='${L('For eksempel Kari', 'For example Kate')}'`) +
    `<p class='note'>${multi() ? L(`Simulatoren har ${users().length} brukere. Brukere kan også endres eller fjernes på Oppsett-siden.`, `The simulator has ${users().length} users. Users can also be changed or removed on the Setup page.`) : L('Legger du til en bruker, kan hver person registrere egne handler, og Statistikk viser utviklingen per bruker.', 'If you add a user, each person can record their own trades, and Statistics shows the performance per user.')} ${L('Endret startkapital gjelder fra start. Kurtasje gjelder nye handler.', 'A changed starting capital applies from the start. Brokerage fees apply to new trades.')} ${L(`Nullstill sletter alle handler og all verdihistorikk for ${esc(u.name)}.`, `Reset deletes all trades and all value history for ${esc(u.name)}.`)}</p>` +
    (sim.msg && !sim.msg.ok ? `<div class='msg err'>${esc(sim.msg.text)}</div>` : '') +
    `<div class='foot'><button class='btn danger' data-act='reset'>${sim.resetArmed === u.id ? L('Klikk igjen for å slette alt', 'Click again to delete everything') : L('Nullstill ', 'Reset ') + esc(u.name)}</button>` +
    `<div><button class='btn' data-act='close'>${L('Avbryt', 'Cancel')}</button> <button class='btn primary' data-act='save'>${L('Lagre', 'Save')}</button></div></div></div></div>`;
}

// ---------- Teknisk analyse ----------
function taView(p) {
  const sym = sim.ta, q = quoteOf(sym);
  if (!q) return `<div class='empty'>${L(`Fant ikke kurs for ${esc(tickerOf(sym))}.`, `No price found for ${esc(tickerOf(sym))}.`)} <button class='btn' data-act='taback'>${L('Tilbake', 'Back')}</button></div>`;
  const m = q.m || marketOfSymbol(sim.cfg, sym), bars = barsWithToday(sym, m), ch = q.price / q.prev - 1, busy = histBusy === sym;
  const per = TA_PERIODS.map(([v, l]) => `<button class='${sim.taState.period === v ? 'active' : ''}' data-act='taper' data-v='${v}'>${tx(l)}</button>`).join('');
  const ovs = TA_OVERLAYS.map(([k, l]) => `<button class='${sim.taState.overlays[k] ? 'active' : ''} ov-${k}' data-act='taov' data-v='${k}'>${l}</button>`).join('');
  const status = busy ? `<span class='note'>${L('Henter kurshistorikk …', 'Fetching price history …')}</span>` : sim.taErr ? `<span class='note down'>${esc(sim.taErr)}</span>` : `<span class='note'>${L(`${bars.length} handelsdager`, `${bars.length} trading days`)}${bars[bars.length - 1]?.live ? L(' · siste stolpe er dagens kurs', ' · the last bar is today\'s price') : ''}</span>`;
  const head = `<div class='tahead'><button class='btn' data-act='taback'>← ${L('Tilbake', 'Back')}</button><div class='tt'><h2>${esc(q.name)} <small class='muted'>${esc(tickerOf(sym))} · ${esc(q.marketName)} · ${L('teknisk analyse', 'technical analysis')}</small></h2></div>` +
    `<div class='right'><div class='price'>${fmtPrice(q.price)} <small>${esc(q.currency)}</small></div><div class='${tone(ch)}'>${pct(ch)} ${L('i dag', 'today')}</div></div></div>` +
    `<div class='toolbar'><div class='seg inline'>${per}</div><div class='seg inline'>${ovs}</div>${status}</div>`;
  if (bars.length < 30) { if (!busy) loadHistory(sym, m); return head + `<div class='empty'>${busy ? L('Henter kurshistorikk for de siste to årene …', 'Fetching price history for the last two years …') : L('Det finnes for lite kurshistorikk ennå.', 'There is not enough price history yet.')}</div>`; }
  const pos = p.positions.find(x => x.symbol === sym);
  const own = `<div class="ta-card"><span>${multi() ? L('Posisjon – ', 'Position – ') + esc(userName(sim.user)) : L('Din posisjon', 'Your position')}</span>` + (pos
    ? `<div class="ta-ret"><span>${L('Antall', 'Quantity')}</span><b>${fmtQty(pos.qty)} ${L('stk', 'pcs')}</b><span>${L('Snittkurs', 'Average price')}</span><b>${fmtPrice(pos.avgPrice)} ${esc(q.currency)}</b><span>${L('Verdi', 'Value')}</span><b>${kr(pos.value)}</b><span>${L('Gevinst/tap', 'Gain/loss')}</span><b class="${tone(pos.pl)}">${skr(pos.pl)} (${pct(pos.plPct)})</b></div><div class='acts'><button class='btn sell' data-act='tasell'>${L('Selg', 'Sell')}</button><button class='btn' data-act='tabuy'>${L('Kjøp flere', 'Buy more')}</button></div>`
    : `<small>${L(`Ingen beholdning i ${esc(tickerOf(sym))}.`, `No holdings in ${esc(tickerOf(sym))}.`)}</small><div class='acts'><button class='btn buy' data-act='tabuy'>${L('Kjøp', 'Buy')}</button></div>`) + `</div>`;
  sim.taData = { bars, ind: indicators(bars) };
  const met = taMetrics(bars, sim.taData.ind);
  loadHistory(sym, m);
  return head + `<div class='ta-body'><div class='ta-charts' id='taCharts'></div><aside class='ta-cards'>${taCardsHtml(met, own)}</aside></div><div class='ta-readout' id='taReadout'></div>`;
}
function drawTa() { const host = document.getElementById('taCharts'); if (host && sim.taData) drawTaCharts(host, document.getElementById('taReadout'), sim.taData.bars, sim.taData.ind, sim.taState); }
async function loadHistory(sym, m) {
  const res = await ensureHistory(sym, m, () => { if (sim.ta === sym) render(); });
  if (!res || res.skipped) return;
  if (res.error) sim.taErr = res.error;
  if (sim.ta === sym) render();
}

// ---------- Hendelser ----------
root.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (act === 'tab') { sim.tab = v; sim.ta = ''; sim.msg = null; }
  else if (act === 'ta') { sim.ta = v; sim.selected = v; sim.taErr = ''; }
  else if (act === 'taback') sim.ta = '';
  else if (act === 'taper') sim.taState.period = v;
  else if (act === 'taov') sim.taState.overlays[v] = !sim.taState.overlays[v];
  else if (act === 'tasell' || act === 'tabuy') {
    const pos = portfolio(sim.user).positions.find(x => x.symbol === sim.ta);
    sim.selected = sim.ta; sim.side = act === 'tasell' ? 'sell' : 'buy'; sim.qty = act === 'tasell' && pos ? pos.qty : 1; sim.ta = ''; sim.tab = 'trade'; sim.msg = null;
  }
  else if (act === 'pick') { if (sim.selected !== v) sim.msg = null; sim.selected = v; if (el.dataset.tab) sim.tab = el.dataset.tab; }
  else if (act === 'market') sim.market = v;
  else if (act === 'side') { sim.side = v; sim.msg = null; }
  else if (act === 'step') { const q = quoteOf(sim.selected), d = qtyDecimals(q), stepv = d ? 0.01 : 1; sim.qty = Math.max(0, round((+sim.qty || 0) + (+v) * stepv, d)); }
  else if (act === 'max') { const q = quoteOf(sim.selected); if (q) sim.qty = maxQty(q, portfolio(sim.user)); }
  else if (act === 'logf') sim.logFilter = v;
  else if (act === 'period') sim.period = v;
  else if (act === 'cmp') sim.cmp = v;
  else if (act === 'statsUser') { sim.statsUser = v; setUser(v); return; }
  else if (act === 'settings') { const u = userById(sim.user); sim.settings = true; sim.resetArmed = ''; sim.draft = { name: u.name, startCapital: u.startCapital, startDate: u.startDate || startOf(u.id).date, feePct: fee().pct, minFee: fee().min, newUser: '' }; sim.msg = null; }
  else if (act === 'close') { sim.settings = false; sim.resetArmed = ''; sim.msg = null; }
  else if (act === 'exec') return execute();
  else if (act === 'refresh') return refreshQuotes(true);
  else if (act === 'export') return exportExcel();
  else if (act === 'save') return saveSettings();
  else if (act === 'reset') return resetUser();
  render();
});
root.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'q') { sim.search = el.value; render(); }
  else if (el.id === 'qty') { sim.qty = Math.max(0, +el.value || 0); render(); }
  else if (el.dataset.f) sim.draft[el.dataset.f] = el.value;
});
root.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'user') setUser(el.value);
  else if (el.id === 'statsUser') { sim.statsUser = el.value; if (el.value !== '*') setUser(el.value); else render(); }
});
let resizeTimer = 0;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (sim.ta) drawTa(); }, 120); });

render();
parent.postMessage({ type: 'qanvas.ready' }, '*');
