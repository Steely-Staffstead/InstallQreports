// Fictional sales figures used by the matrix course: 6 cities x 3 products x 4 quarters = 72 rows.
"use strict";
const cities = [["East", "Oslo", 1.5], ["East", "Drammen", 0.8], ["South", "Arendal", 0.6], ["South", "Kristiansand", 0.9], ["West", "Bergen", 1.2], ["West", "Stavanger", 1]];
const products = [["Electrical", 420], ["Plumbing", 310], ["Ventilation", 240]];
const quarters = [["Q1", 0.92], ["Q2", 1.04], ["Q3", 0.88], ["Q4", 1.18]];
const columns = ["Region", "City", "Product", "Quarter", "Sales", "Budget"];
const types = ["System.String", "System.String", "System.String", "System.String", "System.Decimal", "System.Decimal"];
const rows = [];
cities.forEach(([region, city, size], c) => products.forEach(([product, base], p) => quarters.forEach(([quarter, season], q) => {
  const budget = Math.round(base * size * season) * 1000;
  const deviation = ((c * 7 + p * 5 + q * 3) % 11 - 4) / 40; // -10 % .. +15 %, the same every time
  rows.push([region, city, product, quarter, Math.round(budget * (1 + deviation) / 1000) * 1000, budget]);
})));
module.exports = { columns, types, rows };
