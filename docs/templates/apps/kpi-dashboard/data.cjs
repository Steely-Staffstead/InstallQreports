// Fictional figures for the Management KPI template: 4 business units x 3 regions x 24 months, with actual figures to
// November 2026. The same rows come out every time. The story: Electrical and Service do well, Ventilation in West
// loses margin from the summer of 2026, and Plumbing gets fewer new orders.
"use strict";
let seed = 20261;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const jitter = size => 1 + (random() - .5) * 2 * size;
const k = value => Math.round(value / 1000) * 1000;
const months = [2025, 2026].flatMap(year => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`));
const season = [.9, .93, 1.06, .97, 1.0, 1.08, .66, .96, 1.08, 1.1, 1.12, 1.02];
const LAST = "2026-11";
const units = { Electrical: { size: 5.2e6, direct: .665, fixed: .262, growth: .09 }, Plumbing: { size: 3.4e6, direct: .69, fixed: .25, growth: .02 }, Ventilation: { size: 2.6e6, direct: .7, fixed: .245, growth: .06 }, Service: { size: 1.9e6, direct: .57, fixed: .32, growth: .13 } };
const regions = { East: 1.35, South: .8, West: 1.05 };
const figures = [];
for (const [unit, u] of Object.entries(units)) for (const [region, share] of Object.entries(regions)) {
  let backlog = u.size * share * 4.6;
  months.forEach((month, i) => {
    const second = i >= 12, m = i % 12, base = u.size * share * season[m];
    const budget = k(base * (second ? 1.05 + u.growth * .4 : 1)), budgetProfit = k(budget * (1 - u.direct - u.fixed) + (budget - u.size * share) * u.fixed * .55);
    const actual = month <= LAST, trouble = unit === "Ventilation" && region === "West" && second && m >= 5 ? (m - 4) * .017 : 0;
    const drift = unit === "Plumbing" && second ? .965 : unit === "Electrical" && second ? 1.045 : 1.01;
    const revenue = k(budget * drift * jitter(.05) * (trouble ? .94 : 1));
    const direct = k(revenue * (u.direct + trouble + (random() - .5) * .018)), operating = k((budget - budget * (1 - u.direct - u.fixed) - budget * u.direct) * .45 + u.size * share * (second ? 1.05 : 1) * u.fixed * .55 * jitter(.03));
    const orders = k(revenue * (unit === "Plumbing" && second && m >= 3 ? .8 : 1.03) * jitter(.16));
    if (actual) backlog = Math.max(backlog + orders - revenue, revenue);
    figures.push([month, unit, region, actual ? revenue : null, budget, actual ? direct : null, actual ? operating : null, budgetProfit, actual ? orders : null, actual ? k(backlog) : null]);
  });
}
let cash = 31e6;
const company = months.filter(month => month <= LAST).map((month, i) => {
  const rows = figures.filter(row => row[0] === month), profit = rows.reduce((sum, row) => sum + row[3] - row[5] - row[6], 0), m = i % 12;
  cash += profit * .62 - (m === 3 ? 9e6 : 0) - (i > 17 ? 1.1e6 : .35e6);
  return [month, k(cash), Math.round(41 + (i > 14 ? (i - 14) * 1.1 : 0) + random() * 3), Math.round((5.1 + [1.3, 1.5, .8, 0, -.4, -.5, -.9, -.3, .2, .5, .8, 1][m] + random() * .5) * 10) / 10, [2, 7, 13, 16, 21].includes(i) ? 1 : 0, 168 + i];
});
module.exports = {
  figures: { columns: ["Month", "Business unit", "Region", "Revenue", "Revenue budget", "Direct cost", "Operating cost", "EBIT budget", "Order intake", "Order backlog"], types: ["String", "String", "String", ...Array(7).fill("Decimal")], rows: figures },
  company: { columns: ["Month", "Cash balance", "Customer payment days", "Sick leave %", "Injuries", "Employees"], types: ["String", "Decimal", "Int32", "Decimal", "Int32", "Int32"], rows: company },
  settings: { columns: ["Setting", "Value", "Text", "Explanation"], types: ["String", "Decimal", "String", "String"], rows: [
    ["Company name", null, "Nordic Example Group", "Shown at the top of the dashboard"],
    ["Currency", null, "NOK", "Shown after amounts"],
    ["Minimum EBIT margin %", 5, null, "A business unit below this is listed under Needs attention"],
    ["Allowed EBIT shortfall %", 10, null, "A business unit further below its EBIT budget than this is listed under Needs attention"],
    ["Minimum backlog months", 4, null, "Order backlog divided by average revenue in the last three months"],
    ["Minimum cash balance", 30000000, null, "In the full amount, not in millions"],
    ["Maximum customer payment days", 45, null, "Average days before customers pay"],
    ["Maximum sick leave %", 6, null, ""],
    ["Maximum injuries last 12 months", 3, null, ""]] }
};
if (require.main === module) {
  const at = (from, to, filter = () => true) => { const rows = figures.filter(r => r[0] >= from && r[0] <= to && filter(r)), s = i => rows.reduce((a, r) => a + r[i], 0), e = s(3) - s(5) - s(6); return `rev ${(s(3) / 1e6).toFixed(1)} bud ${(s(4) / 1e6).toFixed(1)} ebit ${(e / 1e6).toFixed(1)} bud ${(s(7) / 1e6).toFixed(1)} margin ${(e / s(3) * 100).toFixed(1)}`; };
  console.log("2025", at("2025-01", "2025-11")); console.log("2026", at("2026-01", LAST)); console.log("nov", at(LAST, LAST));
  for (const unit in units) { console.log(unit, at("2026-01", LAST, r => r[1] === unit)); }
  console.log("vent west nov", at(LAST, LAST, r => r[1] === "Ventilation" && r[2] === "West")); console.log(company.slice(-3).join(" / "));
  for (const unit in units) { const r = figures.filter(r => r[1] === unit && r[0] === LAST); console.log(unit, "backlog months", (r.reduce((a, x) => a + x[9], 0) / r.reduce((a, x) => a + x[3], 0)).toFixed(1)); }
}
