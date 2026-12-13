// ===================== Felles for børsmalen (bygges inn foran hver app) =====================
// Datakilder:
//   main       – kurser (Yahoo Finance spark) for symbolene i parameteren quoteSymbols, høyst 20 om gangen
//   chart      – daglig kurshistorikk for ett symbol (parameterne chartSymbol og chartRange)
//   search     – symbolsøk (parameteren symbolSearch)
//   oppsett    – innebygd tabell med innstillinger, børser, symboler og brukere
//   handler    – innebygd tabell med alle handler i simulatoren (én rad per handel, med bruker)
//   daglig     – innebygd tabell med total verdi per bruker per dag
//   historikk  – innebygd tabell med daglige kurser (åpen, høy, lav, slutt, volum) per symbol
const SRC = { quotes: 'main', chart: 'chart', search: 'search', config: 'oppsett', trades: 'handler', daily: 'daglig', history: 'historikk' };
const PARAM = { symbols: 'quoteSymbols', chartSymbol: 'chartSymbol', chartRange: 'chartRange', search: 'symbolSearch', user: 'simUser' };
const BATCH = 20;
const DEFAULTS = { refreshMinutes: 2, feePct: 0.05, minFee: 0, startCapital: 100000, viewMode: 'overview', language: 'en' };

// ---------- Språk ----------
// Alle tekster skrives som L('norsk', 'english'). Språket ligger i oppsett (setting:language), standard engelsk.
let LANG = 'en';
const LANGS = [['en', 'English'], ['no', 'Norsk']];
const L = (no, en) => LANG === 'no' ? no : (en ?? no);
const tx = v => v && typeof v === 'object' && !Array.isArray(v) ? (LANG === 'no' ? v.no : v.en ?? v.no) : v;
const LOC = () => LANG === 'no' ? 'nb-NO' : 'en-GB';
function setLang(lang) {
  const next = lang === 'no' ? 'no' : 'en';
  const changed = next !== LANG;
  LANG = next;
  document.documentElement.lang = LANG === 'no' ? 'nb' : 'en';
  return changed;
}
const REFRESH_CHOICES = [0, 1, 2, 5, 10, 15, 30, 60];
const TIMEZONES = [
  ['Europe/Oslo', 'Norge (Oslo)', 'Norway (Oslo)'], ['Europe/Stockholm', 'Sverige (Stockholm)', 'Sweden (Stockholm)'], ['Europe/Copenhagen', 'Danmark (København)', 'Denmark (Copenhagen)'], ['Europe/Helsinki', 'Finland (Helsingfors)', 'Finland (Helsinki)'],
  ['Europe/London', 'Storbritannia (London)', 'United Kingdom (London)'], ['Europe/Berlin', 'Tyskland (Frankfurt)', 'Germany (Frankfurt)'], ['Europe/Paris', 'Frankrike (Paris)', 'France (Paris)'], ['Europe/Amsterdam', 'Nederland (Amsterdam)', 'Netherlands (Amsterdam)'],
  ['Europe/Zurich', 'Sveits (Zürich)', 'Switzerland (Zurich)'], ['America/New_York', 'USA (New York)', 'USA (New York)'], ['America/Chicago', 'USA (Chicago)', 'USA (Chicago)'], ['America/Toronto', 'Canada (Toronto)', 'Canada (Toronto)'],
  ['Asia/Tokyo', 'Japan (Tokyo)', 'Japan (Tokyo)'], ['Asia/Hong_Kong', 'Hongkong', 'Hong Kong'], ['Asia/Shanghai', 'Kina (Shanghai)', 'China (Shanghai)'], ['Asia/Kolkata', 'India (Mumbai)', 'India (Mumbai)'], ['Australia/Sydney', 'Australia (Sydney)', 'Australia (Sydney)'], ['UTC', 'UTC', 'UTC']
];
const tzLabel = id => { const t = TIMEZONES.find(x => x[0] === id); return t ? L(t[1], t[2]) : id; };
// Vanlige endelser på Yahoo Finance, brukt som hjelp når man lager en egen børs.
const suffixHints = () => L('.OL Oslo · .ST Stockholm · .CO København · .HE Helsingfors · .L London · .DE Xetra · .PA Paris · .AS Amsterdam · .SW Zürich · .TO Toronto · .T Tokyo · .HK Hongkong · ingen endelse = USA', '.OL Oslo · .ST Stockholm · .CO Copenhagen · .HE Helsinki · .L London · .DE Xetra · .PA Paris · .AS Amsterdam · .SW Zurich · .TO Toronto · .T Tokyo · .HK Hong Kong · no suffix = USA');

// ---------- Ferdige oppsett ----------
// [symbol, navn, rolle, med] – navn kan være { no, en }; – rolle 'kpi' vises som nøkkeltall øverst; med=false betyr at symbolet ligger klart, men ikke er valgt.
const PRESETS = {
  oslo: {
    name: { no: 'Oslo Børs', en: 'Oslo Børs' }, kind: 'stocks', currency: 'NOK', tz: 'Europe/Oslo', open: '09:00', close: '16:25', days: 'weekdays',
    note: { no: 'Aksjer på Oslo Børs (endelse .OL) med hovedindeksen OSEBX.', en: 'Shares on the Oslo Stock Exchange (suffix .OL) with the OSEBX benchmark index.' },
    symbols: [
      ['OSEBX.OL', { no: 'Hovedindeksen OSEBX', en: 'OSEBX benchmark index' }, 'kpi'], ['EQNR.OL', 'Equinor'], ['DNB.OL', 'DNB Bank'], ['NHY.OL', 'Norsk Hydro'], ['TEL.OL', 'Telenor'], ['MOWI.OL', 'Mowi'],
      ['YAR.OL', 'Yara International'], ['AKRBP.OL', 'Aker BP'], ['ORK.OL', 'Orkla'], ['SALM.OL', 'SalMar'], ['KOG.OL', 'Kongsberg Gruppen'], ['STB.OL', 'Storebrand'],
      ['GJF.OL', 'Gjensidige Forsikring'], ['NAS.OL', 'Norwegian Air Shuttle'], ['FRO.OL', 'Frontline'], ['VAR.OL', 'Vår Energi'], ['SUBC.OL', 'Subsea 7'], ['TOM.OL', 'Tomra Systems'],
      ['AKER.OL', 'Aker'], ['SCATC.OL', 'Scatec'], ['NOD.OL', 'Nordic Semiconductor'], ['AUTO.OL', 'AutoStore'], ['KIT.OL', 'Kitron'], ['BAKKA.OL', 'Bakkafrost'],
      ['ENTRA.OL', 'Entra'], ['LSG.OL', 'Lerøy Seafood'], ['AKSO.OL', 'Aker Solutions'], ['BWLPG.OL', 'BW LPG'], ['HAUTO.OL', 'Höegh Autoliners'], ['MPCC.OL', 'MPC Container Ships'],
      ['WAWI.OL', 'Wallenius Wilhelmsen'], ['PROT.OL', 'Protector Forsikring'], ['NEL.OL', 'Nel'], ['MING.OL', 'SpareBank 1 SMN'], ['EPR.OL', 'Europris'], ['ATEA.OL', 'Atea'],
      ['TGS.OL', 'TGS'], ['BRG.OL', 'Borregaard'], ['AFG.OL', 'AF Gruppen'],
      ['VEI.OL', 'Veidekke', '', false], ['SCHA.OL', 'Schibsted A', '', false], ['DNO.OL', 'DNO', '', false], ['HAFNI.OL', 'Hafnia', '', false], ['ELK.OL', 'Elkem', '', false],
      ['BOUV.OL', 'Bouvet', '', false], ['MULTI.OL', 'Multiconsult', '', false], ['AFK.OL', 'Arendals Fossekompani', '', false], ['BONHR.OL', 'Bonheur', '', false],
      ['HEX.OL', 'Hexagon Composites', '', false], ['OKEA.OL', 'OKEA', '', false], ['ODL.OL', 'Odfjell Drilling', '', false]
    ]
  },
  usa: {
    name: { no: 'USA', en: 'USA' }, kind: 'stocks', currency: 'USD', tz: 'America/New_York', open: '09:30', close: '16:05', days: 'weekdays',
    note: { no: 'Store selskaper på NYSE og Nasdaq med S&P 500, Nasdaq og Dow Jones. Kursene er i USD.', en: 'Large companies on NYSE and Nasdaq with the S&P 500, Nasdaq and Dow Jones. Prices are in USD.' },
    symbols: [
      ['^GSPC', 'S&P 500', 'kpi'], ['^IXIC', 'Nasdaq', 'kpi'], ['^DJI', 'Dow Jones', 'kpi'],
      ['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'Nvidia'], ['AMZN', 'Amazon'], ['GOOGL', 'Alphabet (Google)'], ['META', 'Meta Platforms'], ['TSLA', 'Tesla'],
      ['BRK-B', 'Berkshire Hathaway B'], ['JPM', 'JPMorgan Chase'], ['V', 'Visa'], ['MA', 'Mastercard'], ['UNH', 'UnitedHealth'], ['XOM', 'ExxonMobil'], ['JNJ', 'Johnson & Johnson'],
      ['WMT', 'Walmart'], ['LLY', 'Eli Lilly'], ['AVGO', 'Broadcom'], ['COST', 'Costco'], ['NFLX', 'Netflix'], ['AMD', 'AMD'], ['KO', 'Coca-Cola'], ['PEP', 'PepsiCo'],
      ['DIS', 'Walt Disney'], ['BAC', 'Bank of America'], ['ORCL', 'Oracle'], ['CRM', 'Salesforce'], ['ADBE', 'Adobe'], ['MCD', "McDonald's"], ['NKE', 'Nike'], ['BA', 'Boeing'],
      ['IBM', 'IBM'], ['INTC', 'Intel'], ['PG', 'Procter & Gamble'], ['PLTR', 'Palantir'], ['UBER', 'Uber'], ['CSCO', 'Cisco'], ['QCOM', 'Qualcomm'],
      ['GS', 'Goldman Sachs', '', false], ['CAT', 'Caterpillar', '', false], ['GE', 'GE Aerospace', '', false], ['PFE', 'Pfizer', '', false], ['MRK', 'Merck', '', false],
      ['SBUX', 'Starbucks', '', false], ['ABNB', 'Airbnb', '', false], ['SHOP', 'Shopify', '', false], ['T', 'AT&T', '', false], ['VZ', 'Verizon', '', false]
    ]
  },
  commodities: {
    name: { no: 'Råvarer', en: 'Commodities' }, kind: 'commodities', currency: 'USD', tz: 'America/New_York', open: '00:00', close: '24:00', days: 'weekdays',
    note: { no: 'Terminkontrakter (futures) på metaller, energi og landbruk. Prisene er i USD per enhet (unse, fat, skjeppe …).', en: 'Futures on metals, energy and agriculture. Prices are in USD per unit (ounce, barrel, bushel …).' },
    symbols: [
      ['GC=F', { no: 'Gull', en: 'Gold' }, 'kpi'], ['BZ=F', { no: 'Brent-olje', en: 'Brent crude' }, 'kpi'], ['SI=F', { no: 'Sølv', en: 'Silver' }], ['PL=F', { no: 'Platina', en: 'Platinum' }], ['HG=F', { no: 'Kobber', en: 'Copper' }], ['CL=F', { no: 'WTI-olje', en: 'WTI crude' }], ['NG=F', { no: 'Naturgass', en: 'Natural gas' }],
      ['ZW=F', { no: 'Hvete', en: 'Wheat' }], ['ZC=F', { no: 'Mais', en: 'Corn' }], ['ZS=F', { no: 'Soyabønner', en: 'Soybeans' }], ['KC=F', { no: 'Kaffe', en: 'Coffee' }], ['CC=F', { no: 'Kakao', en: 'Cocoa' }], ['SB=F', { no: 'Sukker', en: 'Sugar' }],
      ['PA=F', 'Palladium', '', false], ['HO=F', { no: 'Fyringsolje', en: 'Heating oil' }, '', false], ['RB=F', { no: 'Bensin (RBOB)', en: 'Gasoline (RBOB)' }, '', false], ['CT=F', { no: 'Bomull', en: 'Cotton' }, '', false], ['LE=F', { no: 'Levende storfe', en: 'Live cattle' }, '', false]
    ]
  },
  fx: {
    name: { no: 'Valuta', en: 'Currencies' }, kind: 'fx', currency: 'NOK', tz: 'Europe/London', open: '00:00', close: '24:00', days: 'weekdays',
    note: { no: 'Valutakurser mot norske kroner og noen viktige kryss. Handles døgnet rundt på hverdager.', en: 'Exchange rates against the Norwegian krone and some major crosses. Traded around the clock on weekdays.' },
    symbols: [
      ['USDNOK=X', { no: 'Amerikanske dollar', en: 'US dollar' }, 'kpi'], ['EURNOK=X', 'Euro', 'kpi'], ['GBPNOK=X', { no: 'Britiske pund', en: 'British pound' }], ['SEKNOK=X', { no: 'Svenske kroner', en: 'Swedish krona' }], ['DKKNOK=X', { no: 'Danske kroner', en: 'Danish krone' }],
      ['CHFNOK=X', { no: 'Sveitsiske franc', en: 'Swiss franc' }], ['JPYNOK=X', { no: 'Japanske yen', en: 'Japanese yen' }], ['CADNOK=X', { no: 'Kanadiske dollar', en: 'Canadian dollar' }], ['AUDNOK=X', { no: 'Australske dollar', en: 'Australian dollar' }], ['PLNNOK=X', { no: 'Polske zloty', en: 'Polish zloty' }],
      ['EURUSD=X', { no: 'Euro mot dollar', en: 'Euro vs dollar' }], ['GBPUSD=X', { no: 'Pund mot dollar', en: 'Pound vs dollar' }], ['USDJPY=X', { no: 'Dollar mot yen', en: 'Dollar vs yen' }],
      ['CNYNOK=X', { no: 'Kinesiske yuan', en: 'Chinese yuan' }, '', false], ['ISKNOK=X', { no: 'Islandske kroner', en: 'Icelandic krona' }, '', false], ['THBNOK=X', { no: 'Thailandske baht', en: 'Thai baht' }, '', false], ['EURSEK=X', { no: 'Euro mot svenske kroner', en: 'Euro vs Swedish krona' }, '', false]
    ]
  },
  crypto: {
    name: { no: 'Krypto', en: 'Crypto' }, kind: 'crypto', currency: 'USD', tz: 'UTC', open: '00:00', close: '24:00', days: 'all',
    note: { no: 'Kryptovaluta i USD, handles hele døgnet alle dager. Simulatoren tillater kjøp av deler av en mynt.', en: 'Cryptocurrencies in USD, traded around the clock every day. The simulator allows buying fractions of a coin.' },
    symbols: [
      ['BTC-USD', 'Bitcoin', 'kpi'], ['ETH-USD', 'Ethereum', 'kpi'], ['SOL-USD', 'Solana'], ['XRP-USD', 'XRP'], ['BNB-USD', 'BNB'], ['ADA-USD', 'Cardano'], ['DOGE-USD', 'Dogecoin'],
      ['AVAX-USD', 'Avalanche'], ['DOT-USD', 'Polkadot'], ['LINK-USD', 'Chainlink'], ['LTC-USD', 'Litecoin'], ['TRX-USD', 'Tron'],
      ['XLM-USD', 'Stellar', '', false], ['BCH-USD', 'Bitcoin Cash', '', false], ['ATOM-USD', 'Cosmos', '', false], ['NEAR-USD', 'Near', '', false]
    ]
  }
};
const PRESET_ORDER = ['oslo', 'usa', 'commodities', 'fx', 'crypto'];
const KIND_LABEL = { stocks: { no: 'Aksjer', en: 'Stocks' }, commodities: { no: 'Råvarer', en: 'Commodities' }, fx: { no: 'Valuta', en: 'Currencies' }, crypto: { no: 'Krypto', en: 'Crypto' }, other: { no: 'Annet', en: 'Other' } };
const kindLabel = k => tx(KIND_LABEL[k] || KIND_LABEL.other);

// ---------- Tilstand som deles i appen ----------
const Q = { sources: {}, quotes: new Map(), waiters: [], overlay: {}, theme: {}, context: {} };

// ---------- Hjelpere ----------
const $ = s => document.querySelector(s);
const nf = (d = 2, max = d) => new Intl.NumberFormat(LOC(), { minimumFractionDigits: d, maximumFractionDigits: max });
const num = v => { if (v == null || v === '') return NaN; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : NaN; };
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sum = (list, f) => list.reduce((s, x) => { const v = f(x); return s + (isFinite(v) ? v : 0); }, 0);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || newId();
const decimalsFor = v => { const a = Math.abs(v); return a >= 10000 ? 0 : a >= 1000 ? 1 : a < 1 ? 4 : a < 10 ? 3 : 2; };
const fmtPrice = v => v == null || !isFinite(v) ? '–' : nf(decimalsFor(v)).format(v);
const fmtMoney = (v, ref = v) => v == null || !isFinite(v) ? '–' : nf(decimalsFor(ref)).format(v);
const fmtPct = v => v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : '') + nf(2).format(v) + ' %';
const kr = (v, d = 0) => isFinite(v) ? nf(d).format(v) + L(' kr', ' NOK') : '–';
const skr = (v, d = 0) => isFinite(v) ? (v > 0 ? '+' : '') + kr(v, d) : '–';
const pct = v => isFinite(v) ? (v > 0 ? '+' : '') + nf(2).format(v * 100) + ' %' : '–';
const tone = v => !isFinite(v) || Math.abs(v) < 1e-9 ? 'flat' : v > 0 ? 'up' : 'down';
const fmtVol = v => {
  if (v == null || !isFinite(v) || v === 0) return '–';
  if (v >= 1e12) return nf(1).format(v / 1e12) + L(' bill', ' tn');
  if (v >= 1e9) return nf(1).format(v / 1e9) + L(' mrd', ' bn');
  if (v >= 1e6) return nf(1).format(v / 1e6) + L(' mill', ' m');
  if (v >= 1e3) return nf(0).format(v / 1e3) + ' k';
  return nf(0).format(v);
};
const fmtDate = d => d ? (LANG === 'no' ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : d.slice(0, 10)) : '';
const fmtClock = epoch => epoch ? new Date(epoch * 1000).toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' }) : '–';
function quoteWhen(epoch) {
  if (!isFinite(epoch)) return '';
  const d = new Date(epoch * 1000), same = osloDate(d) === osloDate();
  const at = L('kl. ', 'at ');
  return same ? at + fmtClock(epoch) : d.toLocaleDateString(LOC(), { day: 'numeric', month: 'short', timeZone: 'Europe/Oslo' }) + ' ' + at + fmtClock(epoch);
}
function cleanName(n) {
  return String(n || '').replace(/^The\s+/, '')
    .replace(/,?\s+(ASA|AB \(publ\)|AB|A\/S|Oyj|SE|N\.V\.|S\.A\.|Limited|Ltd\.?|PLC|Holdings Ltd\.|Inc\.?|Corporation|Incorporated|Company|Co\.|Holdings Corporation)$/i, '')
    .replace(/\s+USD$/, '').trim();
}
function tickerOf(symbol) {
  const s = String(symbol || '');
  const fx = s.match(/^([A-Z]{3})([A-Z]{3})=X$/);
  if (fx) return fx[1] + '/' + fx[2];
  return s.replace(/\.OL$/, '').replace(/^\^/, '').replace(/=F$/, '').replace(/-USD$/, '');
}
function partsIn(tz, d = new Date()) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/Oslo', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(p => [p.type, p.value]));
}
const tzDate = (tz, d = new Date()) => { const p = partsIn(tz, d); return `${p.year}-${p.month}-${p.day}`; };
const osloDate = (d = new Date()) => tzDate('Europe/Oslo', d);
const today = () => osloDate();
const nowStamp = () => { const p = partsIn('Europe/Oslo'); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`; };
const toMinutes = hhmm => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
function rowsOf(src) {
  if (!src) return [];
  const cols = src.schema?.columns || src.columns || [];
  return (src.rows || []).map(r => Array.isArray(r) ? Object.fromEntries(cols.map((c, i) => [c, r[i]])) : r);
}
const stamp = id => { const s = Q.sources[id]; return s ? `${s.lastRefreshUtc || ''}|${s.revision ?? ''}` : ''; };
function waitFor(test, ms) {
  return new Promise(resolve => {
    if (test()) return resolve(true);
    const w = { test, done: ok => { clearTimeout(w.timer); Q.waiters = Q.waiters.filter(x => x !== w); resolve(ok); } };
    w.timer = setTimeout(() => w.done(false), ms);
    Q.waiters.push(w);
  });
}
const errText = e => e?.message || String(e);

// ---------- Tema ----------
function applyTheme(theme) {
  const r = theme?.roles || theme?.colors || theme || {};
  Q.theme = r;
  const css = getComputedStyle(document.documentElement);
  const kebab = k => k.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
  const pick = key => { const v = r[key] ?? r[kebab(key)]; if (typeof v === 'string' && v.trim()) return v.trim(); return (css.getPropertyValue('--qanvas-' + kebab(key)) || css.getPropertyValue('--qanvas-' + key)).trim(); };
  const st = document.documentElement.style, set = (k, key, fb) => st.setProperty(k, pick(key) || fb);
  set('--text', 'text', '#182230'); set('--surface', 'surface', '#ffffff'); set('--grid', 'grid', '#dce3ec');
  set('--accent', 'accent', '#4f6ee8'); set('--on-accent', 'onAccent', '#ffffff'); set('--up', 'positive', '#16844a'); set('--down', 'negative', '#c43d4b');
  st.setProperty('--panel', 'color-mix(in srgb, var(--text) 7%, var(--surface))');
  st.setProperty('--muted', 'color-mix(in srgb, var(--text) 62%, var(--surface))');
}

// ---------- Innkommende data ----------
// Kalles av hver app for qanvas.init og qanvas.update. Kursrader fra main samles opp i Q.quotes, slik at
// symboler fra tidligere puljer beholdes når kilden hentes på nytt med neste pulje.
function ingestPayload(payload) {
  applyTheme(payload.theme);
  Q.context = payload.context || Q.context || {};
  const list = Array.isArray(payload.sources) && payload.sources.length ? payload.sources : [payload];
  for (const s of list) Q.sources[s.sourceId || s.id || 'main'] = s;
  ingestQuotes(Q.sources[SRC.quotes]);
  settleOverlay();
  for (const w of [...Q.waiters]) if (w.test()) w.done(true);
}
function ingestQuotes(src) {
  for (const r of rowsOf(src)) {
    const symbol = String(r.symbol || r['result.symbol'] || '').trim();
    const price = num(r.regularMarketPrice);
    if (!symbol || !isFinite(price)) continue;
    const prev = num(r.chartPreviousClose), time = num(r.regularMarketTime);
    const old = Q.quotes.get(symbol);
    if (old && isFinite(old.time) && isFinite(time) && old.time > time) continue;
    Q.quotes.set(symbol, {
      symbol, price, prev, time, pct: isFinite(prev) && prev ? (price / prev - 1) * 100 : num(r.regularMarketChangePercent),
      change: isFinite(prev) ? price - prev : NaN, currency: r.currency || '', type: r.instrumentType || '',
      longName: cleanName(r.longName || r.shortName || ''), high: num(r.regularMarketDayHigh), low: num(r.regularMarketDayLow),
      volume: num(r.regularMarketVolume), w52h: num(r.fiftyTwoWeekHigh), w52l: num(r.fiftyTwoWeekLow),
      series: parseSeries(r['response.timestamp'], r['response.indicators.quote'])
    });
  }
}
function parseSeries(ts, quote) {
  try {
    const t = typeof ts === 'string' ? JSON.parse(ts || '[]') : ts || [];
    const q = typeof quote === 'string' ? JSON.parse(quote || '[]') : quote || [];
    const close = (Array.isArray(q) ? q[0]?.close : q?.close) || [];
    return t.map((time, i) => [time, close[i]]).filter(p => p[1] != null && isFinite(p[1]));
  } catch { return []; }
}

// ---------- Tabeller med lokale endringer ----------
// Endringer vises med en gang, og erstattes av tabellens innhold når Qanvas har sendt oppdaterte data.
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

// ---------- Oppsett ----------
// Tabellen oppsett har kolonnene id, type, market, symbol, name, value, sort, active.
//   type 'setting' – id setting:<navn>, value = verdi
//   type 'market'  – id market:<id>, name = navn, value = JSON {kind, currency, tz, open, close, days, note, preset}
//   type 'symbol'  – id symbol:<marked>:<symbol>, value = rolle ('kpi' eller tom), active = med i listen
//   type 'user'    – id user:<id>, name = navn, value = JSON {startCapital, startDate}
const truthy = v => v === true || v === 1 || /^(true|1|ja|yes)$/i.test(String(v ?? ''));
function parseJson(v) { try { return typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}); } catch { return {}; } }
function readConfig() {
  const rows = tableRows(SRC.config);
  const settings = { ...DEFAULTS };
  const markets = [], users = [], symbols = new Map();
  for (const r of rows) {
    const type = String(r.type || '');
    if (type === 'setting') {
      const key = String(r.id || '').replace(/^setting:/, '');
      const v = r.value;
      settings[key] = typeof DEFAULTS[key] === 'number' ? (isFinite(num(v)) ? num(v) : DEFAULTS[key]) : String(v ?? '');
    } else if (type === 'market') {
      const meta = parseJson(r.value);
      markets.push({
        id: String(r.market || String(r.id).replace(/^market:/, '')), rowId: r.id, name: String(r.name || r.market || L('Børs', 'Market')), sort: num(r.sort) || 0, active: truthy(r.active),
        kind: meta.kind || 'stocks', currency: meta.currency || 'NOK', tz: meta.tz || 'Europe/Oslo', open: meta.open || '09:00', close: meta.close || '16:30',
        days: meta.days || 'weekdays', note: meta.preset && PRESETS[meta.preset] ? tx(PRESETS[meta.preset].note) : meta.note || '', preset: meta.preset || '', symbols: []
      });
    } else if (type === 'symbol') {
      const m = String(r.market || '');
      if (!symbols.has(m)) symbols.set(m, []);
      symbols.get(m).push({ id: r.id, market: m, symbol: String(r.symbol || ''), name: String(r.name || ''), role: String(r.value || ''), active: truthy(r.active), sort: num(r.sort) || 0 });
    } else if (type === 'user') {
      const meta = parseJson(r.value);
      users.push({ id: String(r.id).replace(/^user:/, ''), rowId: r.id, name: String(r.name || L('Bruker', 'User')), sort: num(r.sort) || 0, active: r.active == null || r.active === '' ? true : truthy(r.active), startCapital: num(meta.startCapital), startDate: meta.startDate || '' });
    }
  }
  setLang(settings.language);
  markets.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, LOC()));
  for (const m of markets) m.symbols = (symbols.get(m.id) || []).filter(s => s.symbol).sort((a, b) => a.sort - b.sort);
  users.sort((a, b) => a.sort - b.sort);
  for (const u of users) if (!(u.startCapital > 0)) u.startCapital = settings.startCapital;
  const activeUsers = users.filter(u => u.active);
  if (!activeUsers.length) activeUsers.push({ id: 'meg', rowId: 'user:meg', name: L('Meg', 'Me'), sort: 0, active: true, startCapital: settings.startCapital, startDate: '' });
  return { settings, markets, users: activeUsers, allUsers: users };
}
const activeMarkets = cfg => cfg.markets.filter(m => m.active);
const marketById = (cfg, id) => cfg.markets.find(m => m.id === id);
function marketOfSymbol(cfg, symbol) {
  for (const m of cfg.markets) if (m.symbols.some(s => s.symbol === symbol)) return m;
  return null;
}
const symbolInfo = (cfg, symbol) => { for (const m of cfg.markets) { const s = m.symbols.find(x => x.symbol === symbol); if (s) return { ...s, marketName: m.name, m }; } return null; };
function marketOpen(m, d = new Date()) {
  if (!m) return false;
  if (m.days === 'all' && toMinutes(m.open) === 0 && toMinutes(m.close) >= 1440) return true;
  const p = partsIn(m.tz, d), min = +p.hour * 60 + +p.minute;
  if (m.days !== 'all' && ['Sat', 'Sun'].includes(p.weekday)) return false;
  const o = toMinutes(m.open), c = toMinutes(m.close);
  return o <= c ? min >= o && min < c : min >= o || min < c;
}
function hoursText(m) {
  if (toMinutes(m.open) === 0 && toMinutes(m.close) >= 1440) return m.days === 'all' ? L('hele døgnet, alle dager', 'around the clock, every day') : L('hele døgnet på hverdager', 'around the clock on weekdays');
  const local = `${m.open}–${m.close}`;
  return m.tz === 'Europe/Oslo' ? `${local}${m.days === 'all' ? L(' alle dager', ' every day') : L(' på hverdager', ' on weekdays')}` : `${local} ${L('lokal tid', 'local time')} (${tzLabel(m.tz)})`;
}
// Siste fullførte handelsdag i børsens tidssone (brukes for daglig historikk).
function lastCompletedDay(m) {
  const tz = m?.tz || 'Europe/Oslo', p = partsIn(tz), min = +p.hour * 60 + +p.minute;
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
  const closeMin = Math.min(1440, toMinutes(m?.close || '16:30') + 15);
  const allDay = toMinutes(m?.open) === 0 && toMinutes(m?.close) >= 1440;
  if (allDay || min < closeMin || (m?.days !== 'all' && [0, 6].includes(d.getUTCDay()))) d.setUTCDate(d.getUTCDate() - 1);
  if (m?.days !== 'all') while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Rader for et ferdig oppsett (eller en egen børs) som kan skrives til tabellen oppsett.
function presetRows(presetId, sort = 0, overrides = {}) {
  const p = PRESETS[presetId];
  if (!p) return [];
  const id = overrides.id || presetId;
  return [marketRow({ id, name: overrides.name || tx(p.name), sort, active: true, kind: p.kind, currency: p.currency, tz: p.tz, open: p.open, close: p.close, days: p.days, note: '', preset: presetId }),
    ...p.symbols.map(([symbol, name, role = '', on = true], i) => symbolRow(id, symbol, tx(name), role, on, i + 1))];
}
// Når språket byttes: navn som fortsatt er standardnavnet på det andre språket (børser fra ferdige oppsett,
// symbolnavn og standardbrukeren) skrives om til det nye språket. Navn brukeren selv har endret, røres ikke.
function relabelRows(lang) {
  const pick = (v, l) => v && typeof v === 'object' ? (l === 'no' ? v.no : v.en ?? v.no) : v;
  const other = lang === 'no' ? 'en' : 'no', out = [];
  for (const r of tableRows(SRC.config)) {
    const type = String(r.type || '');
    let next = null;
    if (type === 'market') {
      const p = PRESETS[parseJson(r.value).preset];
      if (p && r.name === pick(p.name, other)) next = pick(p.name, lang);
    } else if (type === 'symbol') {
      for (const p of Object.values(PRESETS)) {
        const hit = p.symbols.find(x => x[0] === r.symbol);
        if (hit && typeof hit[1] === 'object' && r.name === pick(hit[1], other)) { next = pick(hit[1], lang); break; }
      }
    } else if (type === 'user' && String(r.id) === 'user:meg' && r.name === (other === 'no' ? 'Meg' : 'Me')) next = lang === 'no' ? 'Meg' : 'Me';
    if (next && next !== r.name) out.push({ ...r, name: next });
  }
  return out;
}
function marketRow(m) {
  return { id: 'market:' + m.id, type: 'market', market: m.id, symbol: '', name: m.name, sort: m.sort || 0, active: m.active !== false,
    value: JSON.stringify({ kind: m.kind || 'stocks', currency: m.currency || 'NOK', tz: m.tz || 'Europe/Oslo', open: m.open || '09:00', close: m.close || '16:30', days: m.days || 'weekdays', note: m.note || '', preset: m.preset || '' }) };
}
const symbolRow = (market, symbol, name, role = '', active = true, sort = 0) => ({ id: `symbol:${market}:${symbol}`, type: 'symbol', market, symbol, name, value: role, sort, active });
const settingRow = (key, value) => ({ id: 'setting:' + key, type: 'setting', market: '', symbol: '', name: key, value: String(value), sort: 0, active: true });
const userRow = u => ({ id: 'user:' + u.id, type: 'user', market: '', symbol: '', name: u.name, value: JSON.stringify({ startCapital: u.startCapital, startDate: u.startDate || '' }), sort: u.sort || 0, active: u.active !== false });

// ---------- Valuta ----------
const MINOR_UNITS = { GBp: ['GBP', 100], GBX: ['GBP', 100], ZAc: ['ZAR', 100], ILA: ['ILS', 100] };
function fxSymbolFor(cur) { const c = MINOR_UNITS[cur]?.[0] || cur; return !c || c === 'NOK' ? '' : `${c.toUpperCase()}NOK=X`; }
function fxRate(cur) {
  if (!cur || cur === 'NOK') return 1;
  const [base, div] = MINOR_UNITS[cur] || [cur, 1];
  const q = Q.quotes.get(`${base.toUpperCase()}NOK=X`);
  return q ? q.price / div : NaN;
}
function fxSymbolsFor(cfg, symbols) {
  const set = new Set(['USDNOK=X']);
  for (const m of activeMarkets(cfg)) { const s = fxSymbolFor(m.currency); if (s) set.add(s); }
  for (const s of symbols || []) { const q = Q.quotes.get(s); const f = q && fxSymbolFor(q.currency); if (f) set.add(f); }
  return [...set];
}

// ---------- Henting av kurser ----------
// Yahoo gir høyst 20 symboler per spørring. Appen setter parameteren quoteSymbols til én pulje om gangen,
// oppdaterer kilden main og venter til nye data er kommet før neste pulje.
let fetchChain = Promise.resolve();
function fetchQuotes(symbols, onProgress) {
  const list = [...new Set(symbols.filter(Boolean))];
  const job = fetchChain.then(() => runFetch(list, onProgress));
  fetchChain = job.catch(() => {});
  return job;
}
async function runFetch(list, onProgress) {
  const batches = [];
  for (let i = 0; i < list.length; i += BATCH) batches.push(list.slice(i, i + BATCH));
  const missing = [];
  for (let i = 0; i < batches.length; i++) {
    const b = batches[i], started = Date.now() / 1000 - 1;
    await qanvas.parameters.set(PARAM.symbols, b.join(','));
    const before = stamp(SRC.quotes);
    await qanvas.sources.refresh(SRC.quotes);
    if (!await waitFor(() => stamp(SRC.quotes) !== before, 45000)) throw new Error(L('Fikk ikke svar fra kursleverandøren. Prøver igjen ved neste oppdatering.', 'No answer from the price provider. Will try again at the next update.'));
    const got = new Set(rowsOf(Q.sources[SRC.quotes]).filter(r => isFinite(num(r.regularMarketPrice))).map(r => String(r.symbol || r['result.symbol'] || '')));
    for (const s of b) if (!got.has(s)) missing.push(s);
    onProgress?.(i + 1, batches.length, started);
  }
  return { missing };
}

// Historikk: daglige kurser lagres i tabellen historikk og hentes bare for manglende fullførte dager.
const histCache = { key: '', map: new Map(), local: {} };
function storedBars(symbol) {
  const key = tableKey(SRC.history);
  if (histCache.key !== key) {
    const map = new Map();
    for (const r of rowsOf(Q.sources[SRC.history])) {
      const b = { date: String(r.date || '').slice(0, 10), open: num(r.open), high: num(r.high), low: num(r.low), close: num(r.close), volume: num(r.volume) || 0 };
      if (!r.symbol || !b.date || !isFinite(b.close)) continue;
      if (!map.has(r.symbol)) map.set(r.symbol, new Map());
      map.get(r.symbol).set(b.date, b);
    }
    histCache.map = map; histCache.key = key;
  }
  const bars = new Map(histCache.map.get(symbol) || []);
  for (const b of histCache.local[symbol] || []) bars.set(b.date, b);
  return [...bars.values()].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
    .map(b => ({ ...b, open: isFinite(b.open) ? b.open : b.close, high: isFinite(b.high) ? b.high : b.close, low: isFinite(b.low) ? b.low : b.close }));
}
function rangeFor(last, done) {
  if (!last) return '2y';
  const days = (Date.parse(done) - Date.parse(last)) / 864e5;
  return days <= 4 ? '5d' : days <= 27 ? '1mo' : days <= 85 ? '3mo' : days <= 175 ? '6mo' : days <= 360 ? '1y' : '2y';
}
function parseChart(symbol, tz) {
  const r = rowsOf(Q.sources[SRC.chart])[0];
  if (!r || String(r.symbol || '').toUpperCase() !== symbol.toUpperCase()) return null;
  try {
    const json = v => typeof v === 'string' ? JSON.parse(v || '[]') : (v || []);
    const ts = json(r['result.timestamp']), q = json(r['result.indicators.quote'])[0] || {};
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC' });
    const r4 = v => v == null || !isFinite(v) ? null : Math.round(v * 1e4) / 1e4;
    return ts.map((t, i) => ({ date: fmt.format(new Date(t * 1000)), open: r4(q.open?.[i]), high: r4(q.high?.[i]), low: r4(q.low?.[i]), close: r4(q.close?.[i]), volume: q.volume?.[i] ?? 0 }))
      .filter(b => b.close != null);
  } catch { return null; }
}
const histChecked = {};
let histBusy = '';
async function ensureHistory(symbol, market, onState) {
  const day = osloDate(), done = lastCompletedDay(market);
  if (histBusy || histChecked[symbol] === day) return { skipped: true };
  const stored = storedBars(symbol), last = stored.length ? stored[stored.length - 1].date : '';
  if (last >= done) { histChecked[symbol] = day; return { skipped: true }; }
  histBusy = symbol; onState?.();
  try {
    await qanvas.parameters.setMany({ [PARAM.chartSymbol]: symbol, [PARAM.chartRange]: rangeFor(last, done) });
    const before = stamp(SRC.chart);
    await qanvas.sources.refresh(SRC.chart);
    if (!await waitFor(() => stamp(SRC.chart) !== before, 45000)) throw new Error(L('Fikk ikke svar fra kursleverandøren. Prøv igjen senere.', 'No answer from the price provider. Try again later.'));
    const fresh = parseChart(symbol, market?.tz);
    if (!fresh) throw new Error(L(`Svaret fra kursleverandøren gjaldt ikke ${symbol}.`, `The provider's answer was not for ${symbol}.`));
    const bars = fresh.filter(b => b.date >= (last || '0000') && b.date <= done);
    if (bars.length) {
      await qanvas.tables.upsert(SRC.history, bars.map(b => ({ id: `${symbol}|${b.date}`, symbol, ...b })), { key: 'id' });
      histCache.local[symbol] = [...(histCache.local[symbol] || []), ...bars];
    }
    histChecked[symbol] = day;
    return { added: bars.filter(b => b.date > last).length };
  } catch (e) {
    histChecked[symbol] = day;
    return { error: errText(e) };
  } finally {
    histBusy = ''; onState?.();
  }
}

// ---------- Teknisk analyse: indikatorer ----------
function sma(v, n) { const out = new Array(v.length).fill(NaN); let s = 0; for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= n) s -= v[i - n]; if (i >= n - 1) out[i] = s / n; } return out; }
function ema(v, n) {
  const out = new Array(v.length).fill(NaN), k = 2 / (n + 1); let prev = NaN, run = 0, s = 0;
  for (let i = 0; i < v.length; i++) {
    if (!isFinite(v[i])) { run = 0; s = 0; continue; }
    if (!isFinite(prev)) { run++; s += v[i]; if (run === n) { prev = s / n; out[i] = prev; } continue; }
    prev = v[i] * k + prev * (1 - k); out[i] = prev;
  }
  return out;
}
function rsi(c, n = 14) {
  const out = new Array(c.length).fill(NaN); let gain = 0, loss = 0;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1], up = Math.max(d, 0), down = Math.max(-d, 0);
    if (i <= n) { gain += up; loss += down; if (i < n) continue; gain /= n; loss /= n; } else { gain = (gain * (n - 1) + up) / n; loss = (loss * (n - 1) + down) / n; }
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}
function stdev(v, n) { const mean = sma(v, n); return v.map((_, i) => { if (i < n - 1) return NaN; let s = 0; for (let j = i - n + 1; j <= i; j++) s += (v[j] - mean[i]) ** 2; return Math.sqrt(s / n); }); }
function atr(bars, n = 14) {
  const out = new Array(bars.length).fill(NaN); let value = NaN, s = 0;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], pc = bars[i - 1].close, tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    if (i <= n) { s += tr; if (i === n) value = s / n; else continue; } else value = (value * (n - 1) + tr) / n;
    out[i] = value;
  }
  return out;
}
function indicators(bars) {
  const c = bars.map(b => b.close), mid = sma(c, 20), sd = stdev(c, 20);
  const fast = ema(c, 12), slow = ema(c, 26), macd = c.map((_, i) => fast[i] - slow[i]), signal = ema(macd, 9);
  return { close: c, sma20: mid, sma50: sma(c, 50), sma200: sma(c, 200), bbUp: mid.map((m, i) => m + 2 * sd[i]), bbLow: mid.map((m, i) => m - 2 * sd[i]),
    rsi: rsi(c), macd, signal, hist: macd.map((m, i) => m - signal[i]), atr: atr(bars), volAvg: sma(bars.map(b => b.volume || 0), 20) };
}
function lastCross(a, b, from) {
  for (let i = a.length - 1; i > Math.max(0, from); i--) {
    if (![a[i], b[i], a[i - 1], b[i - 1]].every(isFinite)) return null;
    const now = a[i] - b[i], before = a[i - 1] - b[i - 1];
    if (now > 0 && before <= 0) return { index: i, up: true };
    if (now < 0 && before >= 0) return { index: i, up: false };
  }
  return null;
}
function taMetrics(bars, ind) {
  const n = bars.length, i = n - 1, c = ind.close, last = c[i];
  const ret = k => n > k ? last / c[i - k] - 1 : NaN;
  const year = bars[i].date.slice(0, 4), firstOfYear = bars.findIndex(b => b.date.slice(0, 4) === year);
  const ytd = firstOfYear > 0 ? last / c[firstOfYear - 1] - 1 : NaN;
  const logs = []; for (let j = Math.max(1, n - 30); j < n; j++) logs.push(Math.log(c[j] / c[j - 1]));
  const mean = logs.reduce((a, b) => a + b, 0) / (logs.length || 1);
  const vol = Math.sqrt(logs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, logs.length - 1)) * Math.sqrt(252);
  const yearBars = bars.slice(-252), hi = Math.max(...yearBars.map(b => b.high)), lo = Math.min(...yearBars.map(b => b.low));
  let peak = -Infinity, maxDd = 0; for (const b of yearBars) { peak = Math.max(peak, b.close); maxDd = Math.min(maxDd, b.close / peak - 1); }
  const q = bars.slice(-63), support = Math.min(...q.map(b => b.low)), resistance = Math.max(...q.map(b => b.high));
  const golden = lastCross(ind.sma50, ind.sma200, 0), macdCross = lastCross(ind.macd, ind.signal, n - 60);
  const pb = (last - ind.bbLow[i]) / (ind.bbUp[i] - ind.bbLow[i]);
  const signals = [
    [last > ind.sma50[i], L('Kurs over 50-dagers snitt', 'Price above 50-day average'), L('Kurs under 50-dagers snitt', 'Price below 50-day average')],
    [last > ind.sma200[i], L('Kurs over 200-dagers snitt', 'Price above 200-day average'), L('Kurs under 200-dagers snitt', 'Price below 200-day average')],
    [ind.sma50[i] > ind.sma200[i], L('50-dagers over 200-dagers snitt', '50-day above 200-day average'), L('50-dagers under 200-dagers snitt', '50-day below 200-day average')],
    [ind.macd[i] > ind.signal[i], L('MACD over signallinjen', 'MACD above signal line'), L('MACD under signallinjen', 'MACD below signal line')],
    [ind.rsi[i] > 50, L('RSI over 50', 'RSI above 50'), L('RSI under 50', 'RSI below 50')]
  ].map(([v, yes, no]) => [v ? yes : no, v]);
  const score = signals.filter(([, v]) => v).length;
  return { bars, last, date: bars[i].date, ret, ytd, vol, hi, lo, maxDd, support, resistance, golden, macdCross, pb, signals, score, rsi: ind.rsi[i], atrPct: ind.atr[i] / last,
    volRatio: bars[i].volume / ind.volAvg[i], sma50: ind.sma50[i], sma200: ind.sma200[i], macd: ind.macd[i], signal: ind.signal[i] };
}
const TA_PERIODS = [['3m', '3M', 63], ['6m', '6M', 126], ['1y', { no: '1 år', en: '1Y' }, 252], ['2y', { no: '2 år', en: '2Y' }, 520]];  // etikett: bruk tx(p[1])
const TA_OVERLAYS = [['sma20', 'SMA 20'], ['sma50', 'SMA 50'], ['sma200', 'SMA 200'], ['bb', 'Bollinger']];
function taCardsHtml(m, extraTop = '') {
  const fmtD = d => d ? new Date(d + 'T12:00:00Z').toLocaleDateString(LOC(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  const pctTxt = v => isFinite(v) ? (v > 0 ? '+' : '') + nf(1).format(v * 100) + ' %' : '–';
  const verdict = m.score >= 4 ? [L('Positivt', 'Positive'), 'up'] : m.score <= 1 ? [L('Negativt', 'Negative'), 'down'] : [L('Blandet', 'Mixed'), 'flat'];
  const trend = m.last > m.sma50 && m.sma50 > m.sma200 ? [L('Opptrend', 'Uptrend'), 'up'] : m.last < m.sma50 && m.sma50 < m.sma200 ? [L('Nedtrend', 'Downtrend'), 'down'] : [L('Sidelengs / usikker', 'Sideways / unclear'), 'flat'];
  const rsiTxt = m.rsi >= 70 ? [L('Overkjøpt', 'Overbought'), 'down'] : m.rsi <= 30 ? [L('Oversolgt', 'Oversold'), 'up'] : [L('Nøytral', 'Neutral'), 'flat'];
  const date = i => fmtD(m.bars[i]?.date || '');
  const card = (title, body, extra = '') => `<div class="ta-card"><span>${title}</span>${body}${extra ? `<small>${extra}</small>` : ''}</div>`;
  const kv = rows => `<div class="ta-ret">${rows.map(([l, v, c = '']) => `<span>${l}</span><b class="${c}">${v}</b>`).join('')}</div>`;
  return extraTop + [
    card(L('Teknisk bilde', 'Technical picture'), `<b class="${verdict[1]}">${verdict[0]}</b>`, `${m.score} ${L('av', 'of')} ${m.signals.length} ${L('signaler positive', 'signals positive')}<ul>${m.signals.map(([t, v]) => `<li class="${v ? 'up' : 'down'}">${v ? '▲' : '▼'} ${t}</li>`).join('')}</ul>`),
    card('Trend', `<b class="${trend[1]}">${trend[0]}</b>`, `SMA 50 ${fmtMoney(m.sma50, m.last)} · SMA 200 ${fmtMoney(m.sma200, m.last)}` + (m.golden ? `<br>${m.golden.up ? L('Gyllent kors', 'Golden cross') : L('Dødskors', 'Death cross')} ${date(m.golden.index)}` : '')),
    card('RSI (14)', `<b>${isFinite(m.rsi) ? nf(0).format(m.rsi) : '–'} <i class="${rsiTxt[1]}">${rsiTxt[0]}</i></b>`, L('Over 70 = overkjøpt, under 30 = oversolgt', 'Above 70 = overbought, below 30 = oversold')),
    card('MACD (12, 26, 9)', `<b class="${tone(m.macd - m.signal)}">${m.macd > m.signal ? L('Over signallinjen', 'Above signal line') : L('Under signallinjen', 'Below signal line')}</b>`, m.macdCross ? `${m.macdCross.up ? L('Kjøpssignal', 'Buy signal') : L('Salgssignal', 'Sell signal')} ${date(m.macdCross.index)}` : L('Ingen kryssing siste 60 dager', 'No crossing in the last 60 days')),
    card('Bollinger (20, 2)', `<b>${isFinite(m.pb) ? nf(0).format(m.pb * 100) + ' %' : '–'}</b>`, m.pb > 1 ? L('Over øvre bånd', 'Above upper band') : m.pb < 0 ? L('Under nedre bånd', 'Below lower band') : m.pb > 0.8 ? L('Nær øvre bånd', 'Near upper band') : m.pb < 0.2 ? L('Nær nedre bånd', 'Near lower band') : L('Innenfor båndene', 'Within the bands')),
    card(L('Avkastning', 'Return'), kv([[L('1 mnd', '1 mo'), m.ret(21)], [L('3 mnd', '3 mo'), m.ret(63)], [L('6 mnd', '6 mo'), m.ret(126)], [L('1 år', '1 yr'), m.ret(252)], [L('Hittil i år', 'Year to date'), m.ytd]].map(([l, v]) => [l, pctTxt(v), tone(v)]))),
    card(L('Risiko', 'Risk'), kv([[L('Volatilitet 30 d', 'Volatility 30 d'), pctTxt(m.vol)], ['ATR (14)', pctTxt(m.atrPct)], [L('Største fall 1 år', 'Max drawdown 1 yr'), pctTxt(m.maxDd), 'down']])),
    card(L('52 uker', '52 weeks'), kv([[L('Høy', 'High'), fmtMoney(m.hi, m.last)], [L('Lav', 'Low'), fmtMoney(m.lo, m.last)], [L('Fra toppen', 'From the top'), pctTxt(m.last / m.hi - 1), tone(m.last / m.hi - 1)]])),
    card(L('Støtte og motstand (3 mnd)', 'Support and resistance (3 mo)'), kv([[L('Motstand', 'Resistance'), fmtMoney(m.resistance, m.last)], [L('Støtte', 'Support'), fmtMoney(m.support, m.last)]])),
    card(L('Volum', 'Volume'), `<b>${isFinite(m.volRatio) ? nf(1).format(m.volRatio) + '×' : '–'}</b>`, L('Siste dag mot snittet for 20 dager', 'Last day vs the 20-day average')),
    `<p class="ta-note">${L('Teknisk analyse viser historiske mønstre og er ikke investeringsråd. Se siden med forklaring av teknisk analyse.', 'Technical analysis shows historical patterns and is not investment advice. See the technical analysis guide page.')}</p>`
  ].join('');
}
// Tegner kursgraf (lys eller linje), volum, RSI og MACD i host. ta = { period, overlays }.
function drawTaCharts(host, readout, allBars, allInd, ta) {
  const count = TA_PERIODS.find(p => p[0] === ta.period)[2];
  const start = Math.max(0, allBars.length - count), bars = allBars.slice(start);
  const ind = Object.fromEntries(Object.entries(allInd).map(([k, v]) => [k, v.slice(start)]));
  const n = bars.length, W = Math.max(380, host.clientWidth || 640), PL = 6, R = 62;
  const avail = Math.max(260, (host.clientHeight || 460) - 2);
  const gap = 14, axis = 18, volH = Math.round(avail * 0.11), oscH = Math.round(avail * 0.17);
  const priceH = avail - volH - oscH * 2 - gap * 3 - axis;
  const panels = { price: [0, priceH], vol: [priceH + 4, volH], rsi: [priceH + volH + gap * 2, oscH], macd: [priceH + volH + oscH + gap * 3, oscH] };
  const H = panels.macd[0] + oscH + axis, plotW = W - PL - R, step = plotW / n, x = i => PL + (i + 0.5) * step;
  const scale = (vals, [top, h], pad = 0.04) => { const v = vals.filter(isFinite); let min = Math.min(...v), max = Math.max(...v); const p = (max - min) * pad || Math.abs(max) * 0.01 || 1; min -= p; max += p; return { y: val => top + (1 - (val - min) / (max - min)) * h, min, max }; };
  const line = (vals, y, cls) => { let d = '', pen = false; vals.forEach((v, i) => { if (!isFinite(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d ? `<path d="${d}" class="${cls}" fill="none"/>` : ''; };
  const o = ta.overlays, price = [...bars.map(b => b.high), ...bars.map(b => b.low)];
  if (o.bb) price.push(...ind.bbUp, ...ind.bbLow);
  ['sma20', 'sma50', 'sma200'].forEach(k => { if (o[k]) price.push(...ind[k]); });
  const P = scale(price, panels.price), candles = n <= 140, cw = Math.max(1, Math.min(9, step * 0.62));
  let svg = '';
  const nice = (s, k) => Array.from({ length: k }, (_, i) => s.min + (s.max - s.min) * ((i + 0.5) / k));
  svg += nice(P, 5).map(v => `<line x1="${PL}" x2="${W - R}" y1="${P.y(v)}" y2="${P.y(v)}" class="grid"/><text x="${W - R + 5}" y="${P.y(v) + 4}" class="lbl">${fmtMoney(v, P.max)}</text>`).join('');
  let lastLabelX = -99;
  bars.forEach((b, i) => {
    if (i && b.date.slice(5, 7) !== bars[i - 1].date.slice(5, 7) && x(i) - lastLabelX > 42) {
      lastLabelX = x(i);
      const label = new Date(b.date + 'T12:00:00Z').toLocaleDateString(LOC(), { month: 'short', ...(b.date.slice(5, 7) === '01' ? { year: '2-digit' } : {}), timeZone: 'UTC' });
      svg += `<line x1="${x(i)}" x2="${x(i)}" y1="0" y2="${H - axis}" class="vgrid"/><text x="${x(i)}" y="${H - 4}" class="lbl" text-anchor="middle">${label}</text>`;
    }
  });
  if (o.bb) {
    const up = ind.bbUp.map((v, i) => [i, v]).filter(p => isFinite(p[1])), low = ind.bbLow.map((v, i) => [i, v]).filter(p => isFinite(p[1]));
    if (up.length) svg += `<path class="bb-fill" d="M${up.map(([i, v]) => `${x(i).toFixed(1)},${P.y(v).toFixed(1)}`).join('L')}L${low.reverse().map(([i, v]) => `${x(i).toFixed(1)},${P.y(v).toFixed(1)}`).join('L')}Z"/>`;
    svg += line(ind.bbUp, P.y, 'bb') + line(ind.bbLow, P.y, 'bb');
  }
  if (candles) svg += bars.map((b, i) => { const up = b.close >= b.open, top = P.y(Math.max(b.open, b.close)), bottom = P.y(Math.min(b.open, b.close)); return `<g class="${up ? 'c-up' : 'c-down'}"><line x1="${x(i)}" x2="${x(i)}" y1="${P.y(b.high)}" y2="${P.y(b.low)}"/><rect x="${x(i) - cw / 2}" y="${top}" width="${cw}" height="${Math.max(1, bottom - top)}"/></g>`; }).join('');
  else svg += line(ind.close, P.y, 'close');
  [['sma20', 's20'], ['sma50', 's50'], ['sma200', 's200']].forEach(([k, c]) => { if (o[k]) svg += line(ind[k], P.y, c); });
  const vmax = Math.max(...bars.map(b => b.volume || 0)) || 1, [vt, vh] = panels.vol;
  svg += bars.map((b, i) => { const h = (b.volume || 0) / vmax * vh; return `<rect x="${x(i) - Math.max(0.5, cw / 2)}" y="${vt + vh - h}" width="${Math.max(1, cw)}" height="${h}" class="${b.close >= b.open ? 'v-up' : 'v-down'}"/>`; }).join('');
  svg += `<text x="${W - R + 5}" y="${vt + 10}" class="lbl">${L('Volum', 'Volume')}</text>`;
  const [rt, rh] = panels.rsi, ry = v => rt + (1 - v / 100) * rh;
  svg += `<rect x="${PL}" y="${ry(70)}" width="${plotW}" height="${ry(30) - ry(70)}" class="rsi-band"/>` +
    [30, 50, 70].map(v => `<line x1="${PL}" x2="${W - R}" y1="${ry(v)}" y2="${ry(v)}" class="${v === 50 ? 'grid' : 'grid dash'}"/><text x="${W - R + 5}" y="${ry(v) + 4}" class="lbl">${v}</text>`).join('') +
    line(ind.rsi, ry, 'rsi') + `<text x="${PL + 4}" y="${rt + 11}" class="lbl tag">RSI 14</text>`;
  const M = scale([...ind.macd, ...ind.signal, ...ind.hist, 0], panels.macd, 0.08), [mt] = panels.macd;
  svg += `<line x1="${PL}" x2="${W - R}" y1="${M.y(0)}" y2="${M.y(0)}" class="grid"/>` +
    ind.hist.map((v, i) => isFinite(v) ? `<rect x="${x(i) - Math.max(0.5, cw / 2)}" y="${Math.min(M.y(v), M.y(0))}" width="${Math.max(1, cw)}" height="${Math.abs(M.y(v) - M.y(0))}" class="${v >= 0 ? 'h-up' : 'h-down'}"/>` : '').join('') +
    line(ind.macd, M.y, 'macd') + line(ind.signal, M.y, 'signal') + `<text x="${PL + 4}" y="${mt + 11}" class="lbl tag">MACD 12, 26, 9</text>`;
  svg += `<line class="cross" x1="-10" x2="-10" y1="0" y2="${H - axis}"/><rect class="hit" x="${PL}" y="0" width="${plotW}" height="${H - axis}" fill="transparent"/>`;
  host.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${L('Kursgraf med volum, RSI og MACD', 'Price chart with volume, RSI and MACD')}">${svg}</svg>`;
  const cross = host.querySelector('.cross'), hit = host.querySelector('.hit');
  const fmtD = d => new Date(d + 'T12:00:00Z').toLocaleDateString(LOC(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const show = i => {
    if (!readout) return;
    const b = bars[i], v = (val, ref) => isFinite(val) ? fmtMoney(val, ref) : '–';
    readout.innerHTML = `<b>${fmtD(b.date)}</b> ${L('Åpen', 'Open')} ${v(b.open, b.close)} · ${L('Høy', 'High')} ${v(b.high, b.close)} · ${L('Lav', 'Low')} ${v(b.low, b.close)} · ${L('Slutt', 'Close')} <b>${v(b.close, b.close)}</b> · ${L('Volum', 'Volume')} ${fmtVol(b.volume)}` +
      ` · <span class="s50">SMA 50 ${v(ind.sma50[i], b.close)}</span> · <span class="s200">SMA 200 ${v(ind.sma200[i], b.close)}</span> · RSI ${isFinite(ind.rsi[i]) ? nf(0).format(ind.rsi[i]) : '–'} · MACD ${isFinite(ind.macd[i]) ? nf(2).format(ind.macd[i]) : '–'}`;
  };
  hit.addEventListener('mousemove', e => { const rect = hit.ownerSVGElement.getBoundingClientRect(); const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - rect.left - PL) / step))); cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); show(i); });
  hit.addEventListener('mouseleave', () => { cross.setAttribute('x1', -10); cross.setAttribute('x2', -10); show(n - 1); });
  show(n - 1);
}
// Legger dagens kurs til som siste (ikke ferdige) stolpe når historikken bare har fullførte dager.
function barsWithToday(symbol, market) {
  const bars = storedBars(symbol), q = Q.quotes.get(symbol);
  if (q && isFinite(q.time)) {
    const d = tzDate(market?.tz || 'UTC', new Date(q.time * 1000)), last = bars[bars.length - 1];
    if (!last || d > last.date) {
      const open = isFinite(q.prev) ? q.prev : q.price;
      bars.push({ date: d, open, high: isFinite(q.high) ? Math.max(q.high, q.price) : Math.max(open, q.price), low: isFinite(q.low) ? Math.min(q.low, q.price) : Math.min(open, q.price), close: q.price, volume: q.volume || 0, live: true });
    }
  }
  return bars;
}
// ===================== Slutt på felles kode =====================
