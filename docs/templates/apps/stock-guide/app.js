// ===================== Teknisk analyse – forklaring =====================
// Byggeskriptet legger både norsk og engelsk tekst i index.html (<main data-lang='no'> og <main data-lang='en'>).
// Appen viser den som passer språket i tabellen oppsett.
function showLang() {
  for (const el of document.querySelectorAll('main[data-lang]')) el.hidden = el.dataset.lang !== LANG;
  document.title = L('Teknisk analyse – forklaring', 'Technical analysis – guide');
}
function themeVars() {
  const r = Q.theme || {}, st = document.documentElement.style;
  const map = { surface: 'surface', text: 'text', grid: 'grid', accent: 'accent', 'on-accent': 'onAccent', positive: 'positive', negative: 'negative' };
  for (const [css, key] of Object.entries(map)) if (typeof r[key] === 'string' && r[key].trim()) st.setProperty('--qanvas-' + css, r[key].trim());
}
addEventListener('message', e => {
  const t = e.data?.type;
  if ((t === 'qanvas.init' || t === 'qanvas.update') && e.data.payload) { ingestPayload(e.data.payload); themeVars(); readConfig(); showLang(); }
});
addEventListener('qanvas-theme', e => { applyTheme(e.detail?.theme || e.detail || null); themeVars(); });
showLang();
parent.postMessage({ type: 'qanvas.ready' }, '*');
