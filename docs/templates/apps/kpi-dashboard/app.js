// Management KPI dashboard. Everything is calculated from three tables:
//   main      one row per month, business unit and region (amounts; leave actual figures empty for future months)
//   company   one row per month for the whole company (cash, payment days, sick leave, injuries)
//   settings  company name, currency and limits used under "Needs attention"
const NEED = { main: ["Month", "Business unit", "Region", "Revenue", "Revenue budget", "Direct cost", "Operating cost", "EBIT budget", "Order intake", "Order backlog"], company: ["Month", "Cash balance", "Customer payment days", "Sick leave %", "Injuries"], settings: ["Setting", "Value", "Text"] };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const blank = value => value === null || value === undefined || value === "";
const sum = (rows, field) => rows.reduce((total, row) => total + (Number(row[field]) || 0), 0);
const safe = (a, b) => b ? a / b : null;
let figures = [], company = [], settings = {}, missing = [];
let state = { month: "", scope: "ytd", unit: "", region: "", measure: "ebit" };

function load(payload) {
  missing = [];
  const table = id => {
    const source = (payload.sources || []).find(item => item.sourceId === id), columns = source?.schema?.columns || [], gone = NEED[id].filter(name => !columns.includes(name));
    if (gone.length) missing.push(`${source?.sourceName || id}: ${gone.join(", ")}`);
    return (source?.rows || []).map(row => Array.isArray(row) ? Object.fromEntries(columns.map((name, i) => [name, row[i]])) : row);
  };
  // Months can be text (2026-11) or dates (2026-11-01)
  const month = row => ({ ...row, Month: String(row.Month ?? "").slice(0, 7) });
  figures = table("main").map(month); company = table("company").map(month);
  settings = Object.fromEntries(table("settings").map(row => [row.Setting, blank(row.Text) ? row.Value : row.Text]));
  const actual = months();
  if (!actual.includes(state.month)) state.month = actual.at(-1) || "";
  if (!values("Business unit").includes(state.unit)) state.unit = "";
  if (!values("Region").includes(state.region)) state.region = "";
}
const values = field => [...new Set(figures.map(row => row[field]).filter(value => !blank(value)))];
const months = () => [...new Set(figures.filter(row => !blank(row.Revenue)).map(row => row.Month))].sort();
const limit = (name, fallback) => blank(settings[name]) || !Number.isFinite(Number(settings[name])) ? fallback : Number(settings[name]);
const back = (month, count) => { const [y, m] = month.split("-").map(Number), n = y * 12 + m - 1 - count; return `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, "0")}`; };
const monthName = (month, names = LONG) => `${names[+month.slice(5) - 1]} ${month.slice(0, 4)}`;

// ---------- Calculations ----------
const inFilter = row => (!state.unit || row["Business unit"] === state.unit) && (!state.region || row.Region === state.region);
const inPeriod = (row, month = state.month, scope = state.scope) => scope === "month" ? row.Month === month : row.Month.slice(0, 4) === month.slice(0, 4) && row.Month <= month;
function totals(rows) {
  const revenue = sum(rows, "Revenue"), ebit = revenue - sum(rows, "Direct cost") - sum(rows, "Operating cost"), budget = field => rows.some(row => !blank(row[field])) ? sum(rows, field) : null, revenueBudget = budget("Revenue budget"), ebitBudget = budget("EBIT budget"); // null: no budget, so nothing is compared with it
  return { revenue, ebit, revenueBudget, ebitBudget, gross: revenue - sum(rows, "Direct cost"), margin: safe(ebit * 100, revenue), marginBudget: ebitBudget == null ? null : safe(ebitBudget * 100, revenueBudget), gap: ebitBudget == null ? null : ebit - ebitBudget, backlog: sum(rows, "Order backlog"), orders: sum(rows, "Order intake") };
}
const backlogMonths = (rows, month) => { const from = back(month, 2); return safe(sum(rows.filter(row => row.Month === month), "Order backlog"), sum(rows.filter(row => row.Month >= from && row.Month <= month), "Revenue") / 3); };
const MEASURES = {
  ebit: { name: "EBIT", budget: "ebitBudget", text: money }, revenue: { name: "Revenue", budget: "revenueBudget", text: money },
  margin: { name: "EBIT margin", budget: "marginBudget", text: percent }, orders: { name: "Order intake", budget: "", text: money }, backlog: { name: "Order backlog", budget: "", text: money, stock: true }
};
function money(value, digits) { if (value == null) return "–"; const size = Math.abs(value), d = digits ?? (size >= 1e8 ? 0 : 1); return (size >= 1e6 || size >= 4e5 && digits == null ? `${(size / 1e6).toFixed(d)}m` : size >= 1000 ? `${Math.round(size / 1000)}k` : `${Math.round(size)}`).replace(/^/, value < 0 && Math.round(size) ? "−" : ""); }
function percent(value) { return value == null ? "–" : `${value.toFixed(1).replace("-", "−")} %`; }
const signed = (value, text) => `${value > 0 ? "+" : ""}${text(value)}`;

// ---------- What needs attention ----------
function attention() {
  const items = [], tolerance = limit("Allowed EBIT shortfall %", 10), minimum = limit("Minimum EBIT margin %", 5), scoped = figures.filter(row => inFilter(row) && inPeriod(row));
  for (const unit of values("Business unit")) {
    const rows = scoped.filter(row => row["Business unit"] === unit); if (!rows.length) continue;
    const t = totals(rows), gap = t.gap ?? 0, short = safe(-gap * 100, Math.abs(t.ebitBudget));
    if (short > tolerance || t.margin < minimum) {
      const parts = values("Region").map(region => { const part = totals(rows.filter(row => row.Region === region)); return { region, gap: part.gap ?? 0 }; }).sort((a, b) => a.gap - b.gap), worst = parts[0];
      items.push({ weight: Math.abs(gap) / 1e6 + 1, unit, title: gap < 0 ? `${unit}: EBIT ${money(-gap)} below budget` : `${unit}: low EBIT margin`, text: `Margin ${percent(t.margin)}.${!state.region && gap < 0 && worst.gap < 0 ? ` ${worst.region} accounts for ${money(-worst.gap)} of the shortfall.` : ""}` });
    }
    const cover = backlogMonths(figures.filter(row => inFilter(row) && row["Business unit"] === unit), state.month), least = limit("Minimum backlog months", 4);
    if (cover != null && cover < least) items.push({ weight: 1 + least - cover, unit, title: `${unit}: ${cover.toFixed(1)} months of work in the backlog`, text: `The limit is ${least} months. New orders are needed.` });
  }
  const now = company.find(row => row.Month === state.month);
  if (now) {
    const add = (field, max, bad, title, text) => { if (!blank(now[field]) && bad(Number(now[field]), max)) items.push({ weight: 1.2, title: title(now[field]), text }); };
    add("Customer payment days", limit("Maximum customer payment days", 45), (v, m) => v > m, v => `Customers pay after ${v} days`, `The limit is ${limit("Maximum customer payment days", 45)} days. Follow up overdue invoices.`);
    add("Cash balance", limit("Minimum cash balance", 0), (v, m) => v < m, v => `Cash balance is down to ${money(Number(v))}`, `The limit is ${money(limit("Minimum cash balance", 0))}.`);
    add("Sick leave %", limit("Maximum sick leave %", 6), (v, m) => v > m, v => `Sick leave is ${percent(Number(v))}`, `The limit is ${percent(limit("Maximum sick leave %", 6))}.`);
  }
  return items.sort((a, b) => b.weight - a.weight).slice(0, 4);
}
function headline(t) {
  const share = t.gap == null ? null : safe(t.gap * 100, Math.abs(t.ebitBudget)), revenue = t.revenueBudget == null ? null : safe((t.revenue - t.revenueBudget) * 100, t.revenueBudget);
  const word = value => Math.abs(value) < 1.5 ? "on budget" : `${Math.abs(value).toFixed(0)} % ${value > 0 ? "above" : "below"} budget`;
  if (share == null || revenue == null) return `EBIT is ${money(t.ebit)}`;
  // A percentage says little when EBIT is far from budget or negative, so the amount is used
  const a = word(revenue), b = Math.abs(share) > 50 || t.ebit < 0 ? `${money(Math.abs(t.gap))} ${t.gap > 0 ? "above" : "below"} budget` : word(share);
  return a === b ? `Revenue and EBIT are ${a}` : `Revenue is ${a}, ${(revenue >= -1.5) === (share >= -1.5) ? "and" : "but"} EBIT is ${b}`;
}

// ---------- Drawing ----------
const spark = (points, width = 84, height = 30) => {
  const list = points.map((value, i) => [i, value]).filter(([, value]) => value != null); if (list.length < 2) return "";
  const low = Math.min(...list.map(p => p[1])), high = Math.max(...list.map(p => p[1])), x = i => 5 + i * (width - 10) / (points.length - 1), y = v => height - 5 - (v - low) / (high - low || 1) * (height - 10), last = list.at(-1);
  return `<svg width="${width}" height="${height}" aria-hidden="true"><polyline points="${list.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--quiet)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(last[0])}" cy="${y(last[1])}" r="4" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/></svg>`;
};
const lastTwelve = () => Array.from({ length: 12 }, (_, i) => back(state.month, 11 - i));
const change = (value, text, against, good = value >= 0) => value == null ? "" : `<span class="${good ? "good" : "bad"}">${value >= 0 ? "▲" : "▼"} ${text}</span> <span class="muted">${against}</span>`;
function kpiCards(scoped) {
  const all = figures.filter(inFilter), t = totals(scoped), lastYear = totals(all.filter(row => inPeriod(row, back(state.month, 12)))), trend = key => lastTwelve().map(month => { const rows = all.filter(row => row.Month === month && !blank(row.Revenue)); return rows.length ? totals(rows)[key] : null; });
  const stock = totals(all.filter(row => row.Month === state.month)), stockBefore = totals(all.filter(row => row.Month === back(state.month, 12))).backlog;
  const ratio = (a, b) => b == null ? null : safe((a - b) * 100, Math.abs(b)), pct = value => `${Math.abs(value).toFixed(1)} %`, orderChange = lastYear.orders ? ratio(t.orders, lastYear.orders) : null, stockChange = stockBefore ? ratio(stock.backlog, stockBefore) : null;
  const cards = [
    ["ebit", t.ebit, change(ratio(t.ebit, t.ebitBudget), money(Math.abs(t.ebit - t.ebitBudget)), `vs budget ${money(t.ebitBudget)}`)],
    ["revenue", t.revenue, change(ratio(t.revenue, t.revenueBudget), pct(ratio(t.revenue, t.revenueBudget) ?? 0), "vs budget")],
    ["margin", t.margin, t.margin == null || t.marginBudget == null ? "" : change(t.margin - t.marginBudget, `${Math.abs(t.margin - t.marginBudget).toFixed(1)} pts`, "vs budget")],
    ["orders", t.orders, change(orderChange, orderChange == null ? "" : pct(orderChange), "vs last year")],
    ["backlog", stock.backlog, change(stockChange, stockChange == null ? "" : pct(stockChange), "vs last year")]
  ];
  return cards.map(([key, value, delta], i) => `<button type="button" class="card kpi${i ? "" : " hero"}" data-measure="${key}" aria-pressed="${state.measure === key}" title="Show ${MEASURES[key].name} per month"><span class="name">${MEASURES[key].name}${MEASURES[key].stock ? `, end of ${MONTHS[+state.month.slice(5) - 1]}` : ""}</span><span class="value">${MEASURES[key].text(value)}</span>${spark(trend(key), i ? 84 : 110, i ? 30 : 44)}<span class="delta">${delta}</span></button>`).join("");
}
function niceStep(range) { const raw = range / 4, power = 10 ** Math.floor(Math.log10(raw || 1)); return [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= raw); }
function drawMonths() {
  const box = $("#months"); if (!box) return;
  const W = box.clientWidth, H = box.clientHeight, year = state.month.slice(0, 4), measure = MEASURES[state.measure], all = figures.filter(inFilter);
  const points = MONTHS.map((name, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`, rows = all.filter(row => row.Month === month), before = all.filter(row => row.Month === back(month, 12) && !blank(row.Revenue)), actual = rows.some(row => !blank(row.Revenue));
    return { name, month, actual: actual ? totals(rows)[state.measure] : null, budget: measure.budget && rows.length ? totals(rows)[measure.budget] : null, last: before.length ? totals(before)[state.measure] : null };
  });
  const list = points.flatMap(p => [p.actual, p.budget, p.last]).filter(value => value != null), step = niceStep((Math.max(0, ...list) - Math.min(0, ...list)) || 1), high = Math.ceil(Math.max(0, ...list) / step) * step, low = Math.floor(Math.min(0, ...list) / step) * step;
  const L = 48, B = 24, T = 14, y = value => T + (high - value) / (high - low || 1) * (H - T - B), slot = (W - L) / 12, bar = Math.min(22, slot * .34), thin = Math.min(12, slot * .18);
  const column = (x, width, value, fill, opacity = 1) => { const top = y(Math.max(0, value)), height = Math.abs(y(value) - y(0)), r = Math.min(4, height, width / 2), bottom = top + height; return value >= 0 ? `<path d="M${x} ${bottom}V${top + r}q0-${r} ${r}-${r}h${width - 2 * r}q${r} 0 ${r} ${r}V${bottom}z" fill="${fill}" opacity="${opacity}"/>` : `<path d="M${x} ${top}V${bottom - r}q0 ${r} ${r} ${r}h${width - 2 * r}q${r} 0 ${r}-${r}V${top}z" fill="${fill}" opacity="${opacity}"/>`; };
  let svg = "";
  for (let value = low; value <= high + step / 2; value += step) svg += `<line x1="${L}" x2="${W}" y1="${y(value)}" y2="${y(value)}" stroke="${Math.abs(value) < step / 2 ? "var(--quiet)" : "var(--grid)"}"/><text x="${L - 8}" y="${y(value) + 4}" text-anchor="end">${state.measure === "margin" ? `${+value.toFixed(1)} %` : Math.abs(value) < step / 2 ? 0 : `${value < 0 ? "−" : ""}${+Math.abs(value / 1e6).toFixed(2)}m`}</text>`;
  points.forEach((p, i) => {
    const centre = L + slot * i + slot / 2, x = centre - (bar + thin + 2) / 2, now = p.month === state.month, chosen = state.scope === "ytd" ? p.month <= state.month : now, tip = [`${p.name} ${year}`, `Actual: ${measure.text(p.actual)}`, p.budget != null ? `Budget: ${measure.text(p.budget)}` : "", p.last != null ? `Last year: ${measure.text(p.last)}` : ""].filter(Boolean).join("\n");
    svg += `<g class="col${now ? " now" : ""}" ${p.actual != null ? `tabindex="0" role="button" data-month="${p.month}"` : ""} data-tip="${esc(tip)}" aria-label="${esc(tip.replace(/\n/g, ", "))}"><rect class="hit" x="${L + slot * i}" y="${T}" width="${slot}" height="${H - T}" rx="5"/>${p.last != null ? column(x, thin, p.last, "var(--quiet)") : ""}${p.actual != null ? column(x + thin + 2, bar, p.actual, "var(--accent)", chosen ? 1 : .4) : ""}${p.budget != null ? `<line x1="${x + thin - 2}" x2="${x + thin + bar + 6}" y1="${y(p.budget)}" y2="${y(p.budget)}" stroke="var(--surface)" stroke-width="5"/><line x1="${x + thin - 2}" x2="${x + thin + bar + 6}" y1="${y(p.budget)}" y2="${y(p.budget)}" stroke="var(--text)" stroke-width="2"/>` : ""}<text x="${centre}" y="${H - 6}" text-anchor="middle">${p.name}</text></g>`;
  });
  box.innerHTML = `<svg width="${W}" height="${H}" role="group" aria-label="${measure.name} per month">${svg}</svg>`;
}
function breakdown(scoped) {
  const field = state.unit ? "Region" : "Business unit", key = state.unit ? "region" : "unit", rows = values(field).map(name => ({ name, ...totals(scoped.filter(row => row[field] === name)), any: scoped.some(row => row[field] === name) })).filter(row => row.any).sort((a, b) => a.gap - b.gap || b.ebit - a.ebit), all = totals(scoped), budget = all.gap != null, most = Math.max(...rows.map(row => Math.abs(row.gap)), 1);
  // Bars grow from a common middle line: left is below budget, right is above. The number stands at the end of the bar.
  const bar = gap => { const w = Math.abs(gap) / most * 30, negative = gap < 0; return `<svg viewBox="0 0 100 29" height="29" preserveAspectRatio="none" aria-hidden="true"><rect x="${negative ? 50 - w : 50}" y="7" width="${Math.max(w, .4)}" height="15" fill="${negative ? "var(--bad)" : "var(--accent)"}"/><line x1="50" x2="50" y1="0" y2="29" stroke="var(--quiet)" vector-effect="non-scaling-stroke"/></svg>`; };
  const line = (row, total) => `<tr class="${total ? "total" : ""}"><td>${total ? "Total" : `<button type="button" data-pick="${key}" data-value="${esc(row.name)}">${esc(row.name)}</button>`}</td><td>${money(row.revenue)}</td><td>${money(row.ebit)}</td><td>${percent(row.margin)}</td>${budget ? `<td class="dev">${total || row.gap == null ? "" : bar(row.gap)}</td><td>${row.gap == null ? "–" : signed(row.gap, money)}</td>` : ""}</tr>`;
  return `<div class="head"><h2>${budget ? "EBIT against budget" : "Result"} per ${field.toLowerCase()}</h2>${state.unit || state.region ? '<button type="button" class="link" data-clear>Show the whole company</button>' : '<span class="muted">Click a name to look closer</span>'}</div><div class="scroll"><table><thead><tr><th>${field}</th><th>Revenue</th><th>EBIT</th><th>Margin</th>${budget ? '<th style="text-align:center">Below | above budget</th><th>Difference</th>' : ""}</tr></thead><tbody>${rows.map(row => line(row)).join("")}${line(all, true)}</tbody></table></div>`;
}
function operations() {
  const now = company.find(row => row.Month === state.month), list = lastTwelve(), of = field => list.map(month => { const row = company.find(item => item.Month === month); return row && !blank(row[field]) ? Number(row[field]) : null; });
  if (!now) return "<h2>Cash and people</h2><p class='muted'>There are no company figures for this month.</p>";
  const rows = [["Cash balance", of("Cash balance"), money, limit("Minimum cash balance", 0), false], ["Payment days", of("Customer payment days"), value => `${Math.round(value)} d`, limit("Maximum customer payment days", 45), true], ["Sick leave", of("Sick leave %"), percent, limit("Maximum sick leave %", 6), true], ["Injuries, 12 months", null, value => String(value), limit("Maximum injuries last 12 months", 3), true]];
  return `<div class="head"><h2>Cash and people</h2><span class="muted">Whole company</span></div><div class="scroll"><table class="people"><thead><tr><th></th><th>12 months</th><th>Now</th><th>Limit</th><th>Status</th></tr></thead><tbody>${rows.map(([name, points, text, level, maximum]) => { const value = points ? points.at(-1) : of("Injuries").reduce((a, b) => a + (b || 0), 0), ok = value == null || (maximum ? value <= level : value >= level); return `<tr><td>${name}</td><td>${points ? spark(points, 64, 26) : ""}</td><td><b>${value == null ? "–" : text(value)}</b></td><td class="muted">${maximum ? "max" : "min"} ${text(level)}</td><td class="${ok ? "good" : "bad"}">${ok ? "✓ OK" : "! Check"}</td></tr>`; }).join("")}</tbody></table></div>`;
}
function render() {
  if (missing.length || !state.month) { $("#app").innerHTML = `<div class="problem"><h1>The dashboard needs more data</h1>${missing.length ? `<p>These columns were not found:</p><ul>${missing.map(text => `<li>${esc(text)}</li>`).join("")}</ul>` : "<p>No month has a revenue figure yet.</p>"}<p>See the page “Use your own data” for the columns the tables must have.</p></div>`; return; }
  const scoped = figures.filter(row => inFilter(row) && inPeriod(row) && !blank(row.Revenue)), t = totals(scoped), items = attention(), focus = document.activeElement?.dataset || {}, where = [state.unit, state.region].filter(Boolean).join(", ") || "Whole company";
  const pick = (name, label, list, all) => `<select data-state="${name}" aria-label="${label}">${all ? `<option value="">${all}</option>` : ""}${list.map(([value, text]) => `<option value="${esc(value)}" ${state[name] === value ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>`, same = field => values(field).map(value => [value, value]);
  $("#app").innerHTML = `<header><div><h1>${esc(headline(t))}</h1><p>${[settings["Company name"], where, state.scope === "ytd" ? `January to ${monthName(state.month)}` : monthName(state.month), settings.Currency && `amounts in ${settings.Currency}`].filter(Boolean).map(esc).join(" · ")}</p></div><div class="controls"><div class="seg" role="group" aria-label="Period">${[["ytd", "Year to date"], ["month", "Month"]].map(([id, text]) => `<button type="button" data-scope="${id}" aria-pressed="${state.scope === id}">${text}</button>`).join("")}</div>${pick("month", "Month", months().reverse().map(month => [month, monthName(month, MONTHS)]))}${pick("unit", "Business unit", same("Business unit"), "All business units")}${pick("region", "Region", same("Region"), "All regions")}</div></header>
    <section class="kpis" aria-label="Key figures">${kpiCards(scoped)}</section>
    <div class="split"><section class="card fill"><div class="head"><h2>${MEASURES[state.measure].name} per month, ${state.month.slice(0, 4)}</h2><div class="legend"><span><i></i>Actual</span>${MEASURES[state.measure].budget && totals(figures.filter(row => inFilter(row) && row.Month.slice(0, 4) === state.month.slice(0, 4)))[MEASURES[state.measure].budget] != null ? '<span><i class="tick"></i>Budget</span>' : ""}<span><i class="last"></i>Last year</span></div></div><div class="plot" id="months"></div></section>
    <section class="card fill"><div class="head"><h2>Needs attention</h2></div><ul class="attention">${items.map(item => `<li><button type="button" ${item.unit ? `data-pick="unit" data-value="${esc(item.unit)}"` : "disabled"}><span class="mark" aria-hidden="true">!</span><span><b>${esc(item.title)}</b><span class="muted">${esc(item.text)}</span></span></button></li>`).join("") || '<li><button type="button" class="ok" disabled><span class="mark" aria-hidden="true">✓</span><span><b>Nothing is outside the limits</b></span></button></li>'}</ul></section></div>
    <div class="split"><section class="card fill">${breakdown(scoped)}</section><section class="card fill">${operations()}</section></div>`;
  drawMonths();
  const again = Object.entries(focus)[0]; if (again) [...document.querySelectorAll("button,select,g")].find(element => element.dataset[again[0]] === again[1] && (!focus.value || element.dataset.value === focus.value))?.focus();
}

// ---------- Interaction ----------
function set(changes) { Object.assign(state, changes); $("#tip").hidden = true; render(); qanvas.setup.state.set(state).catch(() => { }); }
const act = target => {
  const d = target.closest("[data-measure],[data-scope],[data-month],[data-pick],[data-clear]")?.dataset; if (!d) return false;
  if (d.measure) set({ measure: d.measure }); else if (d.scope) set({ scope: d.scope }); else if (d.month) set({ month: d.month }); else if (d.pick) set({ [d.pick]: state[d.pick] === d.value ? "" : d.value }); else set({ unit: "", region: "" });
  return true;
};
document.addEventListener("click", event => act(event.target));
document.addEventListener("keydown", event => { if ((event.key === "Enter" || event.key === " ") && event.target.closest("g[data-month]")) { event.preventDefault(); act(event.target); } });
document.addEventListener("change", event => { if (event.target.dataset.state) set({ [event.target.dataset.state]: event.target.value }); });
const showTip = (target, x, y) => { const tip = $("#tip"), column = target.closest?.("[data-tip]"); tip.hidden = !column; if (!column) return; tip.textContent = column.dataset.tip; tip.style.left = `${Math.min(x + 14, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${Math.max(8, y - tip.offsetHeight - 10)}px`; };
document.addEventListener("pointermove", event => showTip(event.target, event.clientX, event.clientY));
document.addEventListener("focusin", event => { if (event.target.matches("g[data-tip]")) { const box = event.target.getBoundingClientRect(); showTip(event.target, box.left, box.top + 40); } });
addEventListener("resize", drawMonths);
let started = false;
addEventListener("message", async event => {
  const { type, payload } = event.data || {};
  if (type === "qanvas.init" && !started) { started = true; load(payload); render(); const saved = await qanvas.setup.state.get().catch(() => null); if (saved) { state = { ...state, ...saved }; if (!MEASURES[state.measure]) state.measure = "ebit"; load(payload); render(); } }
  if (type === "qanvas.update" && started) { load(payload); render(); }
});
parent.postMessage({ type: "qanvas.ready" }, "*");
