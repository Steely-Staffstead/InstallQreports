// ===================== Shared by the training apps (built in front of each app.js) =====================
// All content is rows in embedded tables, so a training is replaced by replacing data, not code:
//   courses     one row per training (title, pass mark, version …)
//   lessons     the pages of a training. body is plain text with a few marks, see renderBody
//   questions   the quiz. lesson_id + section say where the reader can learn about the question
//   activities  interactive exercises (matrix, hotspots, order); config is JSON
//   media       pictures and videos (data URLs) and links to videos on the web
//   log         one row per learner, course and course version: started, completed, score, status
//   events      history: every start, finished lesson and quiz attempt
const SRC = { courses: "training-courses", lessons: "training-lessons", questions: "training-questions", activities: "training-activities", media: "training-media", log: "training-log", events: "training-events" };
const CONTENT = ["courses", "lessons", "questions", "activities", "media"];
const STATUS = { started: "Started", lessons: "Lessons done", failed: "Not passed", approved: "Approved" };

const $ = (selector, root = document) => root.querySelector(selector);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (value, fallback = 0) => Number.isFinite(Number(value)) && value !== "" && value != null ? Number(value) : fallback;
const bySort = (a, b) => num(a.sort) - num(b.sort);
const newId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const now = () => { const d = new Date(), p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };

let DATA = {}, RAW = {}, contentSignature = "";
// Reads the tables from the payload Qanvas sends. Returns true when training content (not only the log) has changed.
function loadData(payload) {
  RAW = Object.fromEntries((payload?.sources || []).map(source => [source.sourceId, source]));
  const rows = id => { const source = RAW[id], columns = source?.schema?.columns || []; return (source?.rows || []).map(row => Array.isArray(row) ? Object.fromEntries(columns.map((name, i) => [name, row[i]])) : row); };
  DATA = Object.fromEntries(Object.entries(SRC).map(([name, id]) => [name, rows(id)]));
  const signature = CONTENT.map(name => RAW[SRC[name]]?.revision ?? 0).join("/");
  const changed = signature !== contentSignature;
  contentSignature = signature;
  return changed;
}
const ofCourse = (name, courseId) => DATA[name].filter(row => row.course_id === courseId).sort(bySort);

// ---------- Media ----------
const blobUrls = new Map();
function mediaUrl(media) {
  const data = String(media?.data || "");
  if (!data.startsWith("data:")) return "";
  if (media.type !== "video") return data;
  // A video plays and seeks better from a blob than from a long data URL
  const key = `${media.id}:${data.length}`;
  if (!blobUrls.has(key)) {
    const [head, body] = [data.slice(5, data.indexOf(";")), atob(data.slice(data.indexOf(",") + 1))], bytes = new Uint8Array(body.length);
    for (let i = 0; i < body.length; i++) bytes[i] = body.charCodeAt(i);
    blobUrls.set(key, URL.createObjectURL(new Blob([bytes], { type: head })));
  }
  return blobUrls.get(key);
}
function mediaHtml(id) {
  const media = DATA.media.find(item => item.id === id);
  if (!media) return `<p class="missing">Picture or video “${esc(id)}” was not found.</p>`;
  const caption = media.title ? `<figcaption>${esc(media.title)}</figcaption>` : "";
  if (media.type === "link") return `<p><button type="button" class="btn" data-act="external" data-url="${esc(media.data)}">▶ ${esc(media.title || "Open the video")} <small>opens in your browser</small></button></p>`;
  if (media.type === "video") return `<figure><video controls preload="metadata" src="${esc(mediaUrl(media))}" aria-label="${esc(media.alt || media.title)}"></video>${caption}<p class="missing" hidden>This version of Qanvas cannot play videos inside an app. Update Qanvas, or read the text below.</p></figure>`;
  return `<figure><img src="${esc(mediaUrl(media))}" alt="${esc(media.alt || media.title)}">${caption}</figure>`;
}
document.addEventListener("error", event => { if (event.target.tagName === "VIDEO") { const note = event.target.closest("figure")?.querySelector(".missing"); if (note) note.hidden = false; } }, true);

// ---------- Lesson text ----------
// Marks: ## heading, - list, 1. numbered list, > tip, **bold**, and on a line of their own:
//   [[media:ID]]  [[activity:ID]]  [[data:SOURCE-ID]]  [[page:PAGE NAME|BUTTON TEXT]]
const inline = text => esc(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
function renderBody(body) {
  const out = []; let list = "";
  const close = () => { if (list) out.push(`</${list}>`); list = ""; };
  const item = (tag, text) => { if (list !== tag) { close(); out.push(`<${tag}>`); list = tag; } out.push(`<li>${inline(text)}</li>`); };
  for (const raw of String(body || "").split(/\r?\n/)) {
    const line = raw.trim(), mark = line.match(/^\[\[(\w+):([^|\]]+)(?:\|([^\]]*))?\]\]$/);
    if (/^- /.test(line)) { item("ul", line.slice(2)); continue; }
    if (/^\d+\. /.test(line)) { item("ol", line.replace(/^\d+\. /, "")); continue; }
    close();
    if (!line) continue;
    if (mark?.[1] === "media") out.push(mediaHtml(mark[2].trim()));
    else if (mark?.[1] === "activity") out.push(`<section class="activity" data-activity="${esc(mark[2].trim())}"></section>`);
    else if (mark?.[1] === "data") out.push(sampleTable(mark[2].trim()));
    else if (mark?.[1] === "page") out.push(`<p><button type="button" class="btn" data-act="page" data-page="${esc(mark[2].trim())}">${esc(mark[3] || mark[2])} →</button></p>`);
    else if (line.startsWith("## ")) out.push(`<h3 data-section="${esc(line.slice(3).trim())}">${inline(line.slice(3))}</h3>`);
    else if (line.startsWith("> ")) out.push(`<p class="tip">${inline(line.slice(2))}</p>`);
    else out.push(`<p>${inline(line)}</p>`);
  }
  close();
  return out.join("");
}
const show = value => typeof value === "number" ? value.toLocaleString("en-GB").replace(/,/g, " ") : esc(value);
function sampleTable(sourceId, count = 6) {
  const source = RAW[sourceId];
  if (!source) return `<p class="missing">Data source “${esc(sourceId)}” is not available to this app.</p>`;
  const columns = source.schema.columns, rows = source.rows.slice(0, count), numeric = columns.map((_, i) => typeof source.rows[0]?.[i] === "number");
  return `<div class="scroll"><table class="data"><thead><tr>${columns.map((name, i) => `<th${numeric[i] ? ' class="n"' : ""}>${esc(name)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${row.map((value, i) => `<td${numeric[i] ? ' class="n"' : ""}>${show(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="note">First ${rows.length} of ${source.totalRows} rows</p>`;
}

// ---------- Activities ----------
const shuffled = list => { const copy = [...list]; for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; } return copy; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function shuffledDifferent(list) { let copy = shuffled(list); for (let i = 0; i < 20 && list.length > 1 && same(copy, list); i++) copy = shuffled(list); return copy; }
const activityConfig = activity => json(activity?.config, {}) || {};
function activityCorrect(activity, state) {
  const config = activityConfig(activity), goal = config.goal || {};
  if (activity?.type === "matrix") return ["rows", "columns", "values"].every(zone => same(state?.[zone] || [], goal[zone] || []));
  if (activity?.type === "order") return same(state?.items, config.items);
  return (config.points || []).every((_, i) => state?.seen?.includes(i));
}
// Draws an activity in an element. In the quiz (quiz: true) there is no Check button; the state is graded at the end.
function mountActivity(element, activity, { quiz = false, state = {}, onChange = () => { } } = {}) {
  if (!activity) { element.innerHTML = '<p class="missing">The exercise was not found.</p>'; return; }
  const config = activityConfig(activity), title = quiz ? "" : `<h4><span class="tag">Try it</span> ${esc(activity.title)}</h4>`;
  let message = "", draw = () => { };
  const changed = () => { message = ""; onChange(state); draw(); };
  const check = () => quiz ? "" : `<div class="row"><button type="button" class="btn primary" data-a="check">Check</button><button type="button" class="btn" data-a="reset">Start again</button><span class="feedback" role="status">${message}</span></div>`;
  const verdict = hint => activityCorrect(activity, state) ? `<b class="ok">✓ ${esc(config.success || "Correct!")}</b>` : `<b class="bad">Not yet.</b> ${esc(hint)}`;
  if (activity.type === "matrix") {
    const source = RAW[config.source], columns = source?.schema?.columns || [], zones = [["rows", "Rows"], ["columns", "Columns"], ["values", "Values"]];
    if (!source) { element.innerHTML = '<p class="missing">The exercise data is not available.</p>'; return; }
    const isValue = name => (config.values || []).includes(name);
    let picked = "";
    const put = (field, zone) => {
      if (zone === "values" && !isValue(field)) { message = `<b class="bad">${esc(field)} is text.</b> Values takes the numbers to add up.`; draw(); return; }
      if (zone !== "values" && isValue(field)) { message = `<b class="bad">${esc(field)} is a number.</b> Put it in Values.`; draw(); return; }
      for (const [name] of zones) state[name] = (state[name] || []).filter(item => item !== field);
      state[zone].push(field); picked = ""; changed();
    };
    for (const [name] of zones) state[name] ||= [];
    draw = () => {
      element.innerHTML = `${title}<p>${inline(config.task || "")}</p><div class="builder"><div class="fields"><b>Fields</b>${[...(config.fields || []), ...(config.values || [])].map(name => `<button type="button" draggable="true" class="chip${picked === name ? " on" : ""}" data-field="${esc(name)}" aria-pressed="${picked === name}">${isValue(name) ? "Σ" : "≡"} ${esc(name)}</button>`).join("")}<small>Drag a field, or click it and then click a box.</small></div><div class="zones">${zones.map(([name, label]) => `<div class="zone${picked ? " ready" : ""}" data-zone="${name}"><button type="button" class="zone-name" data-place="${name}">${label}</button>${state[name].map(field => `<span class="chip">${esc(field)}<button type="button" data-remove="${esc(field)}" data-from="${name}" aria-label="Remove ${esc(field)} from ${label}">×</button></span>`).join("") || "<i>Drop fields here</i>"}</div>`).join("")}</div><div class="scroll preview">${pivot(source, columns, state)}</div></div>${quiz && message ? `<p class="feedback" role="status">${message}</p>` : ""}${check()}`;
    };
    element.onclick = event => {
      const target = event.target.closest("[data-field],[data-remove],[data-zone],[data-a]"); if (!target) return;
      const d = target.dataset;
      if (d.field) { picked = picked === d.field ? "" : d.field; draw(); element.querySelector(`[data-field="${CSS.escape(d.field)}"]`)?.focus(); }
      else if (d.remove) { state[d.from] = state[d.from].filter(item => item !== d.remove); changed(); }
      else if (d.zone && picked) put(picked, d.zone);
      else if (d.a === "reset") { for (const [name] of zones) state[name] = []; changed(); }
      else if (d.a === "check") {
        const wrong = zones.find(([name]) => !same(state[name], config.goal?.[name] || []));
        message = verdict(wrong ? config.hints?.[wrong[0]] || `Look at ${wrong[1]} again.` : ""); draw();
      }
    };
    element.ondragstart = event => { const field = event.target.closest("[data-field]"); if (field) event.dataTransfer.setData("text/plain", field.dataset.field); };
    element.ondragover = event => { if (event.target.closest("[data-zone]")) event.preventDefault(); };
    element.ondrop = event => { const zone = event.target.closest("[data-zone]"), field = event.dataTransfer.getData("text/plain"); if (!zone || !columns.includes(field)) return; event.preventDefault(); put(field, zone.dataset.zone); };
  } else if (activity.type === "order") {
    state.items ||= shuffledDifferent(config.items || []);
    draw = () => { element.innerHTML = `${title}<p>${inline(config.task || "Put the steps in the right order.")}</p><ol class="order">${state.items.map((text, i) => `<li><span>${esc(text)}</span><button type="button" data-move="-1" data-i="${i}" ${i ? "" : "disabled"} aria-label="Move up: ${esc(text)}">↑</button><button type="button" data-move="1" data-i="${i}" ${i < state.items.length - 1 ? "" : "disabled"} aria-label="Move down: ${esc(text)}">↓</button></li>`).join("")}</ol>${check()}`; };
    element.onclick = event => {
      const target = event.target.closest("[data-move],[data-a]"); if (!target) return;
      if (target.dataset.move) { const i = +target.dataset.i, j = i + +target.dataset.move; [state.items[i], state.items[j]] = [state.items[j], state.items[i]]; changed(); (element.querySelector(`[data-i="${j}"][data-move="${target.dataset.move}"]:not(:disabled)`) || element.querySelector(`[data-i="${j}"]:not(:disabled)`))?.focus(); }
      else if (target.dataset.a === "reset") { state.items = shuffledDifferent(config.items || []); changed(); }
      else { message = verdict(config.hint || "Some steps are in the wrong place."); draw(); }
    };
  } else if (activity.type === "hotspots") {
    const media = DATA.media.find(item => item.id === config.media), points = config.points || [];
    state.seen ||= []; let open = -1;
    draw = () => { element.innerHTML = `${title}<p>${inline(config.task || "Click the numbers in the picture.")}</p><div class="hotspots"><img src="${esc(mediaUrl(media))}" alt="${esc(media?.alt || "")}">${points.map((point, i) => `<button type="button" class="spot${state.seen.includes(i) ? " seen" : ""}${open === i ? " on" : ""}" style="left:${num(point.x)}%;top:${num(point.y)}%" data-spot="${i}" aria-label="${i + 1}: ${esc(point.title)}">${i + 1}</button>`).join("")}</div><div class="spot-text" role="status">${open >= 0 ? `<b>${open + 1}. ${esc(points[open].title)}</b> ${inline(points[open].text)}` : ""}<small>${state.seen.length} of ${points.length} opened</small></div>`; };
    element.onclick = event => { const spot = event.target.closest("[data-spot]"); if (!spot) return; open = +spot.dataset.spot; if (!state.seen.includes(open)) state.seen.push(open); changed(); element.querySelector(`[data-spot="${open}"]`)?.focus(); };
  } else { element.innerHTML = `<p class="missing">Unknown exercise type “${esc(activity.type)}”.</p>`; return; }
  draw();
}
// The live result of the matrix exercise: groups the real sample rows the way a matrix tile does
function pivot(source, names, state) {
  const at = name => names.indexOf(name), rowFields = state.rows || [], columnFields = state.columns || [], values = state.values || [];
  if (!rowFields.length && !columnFields.length && !values.length) return '<p class="note">The matrix is shown here as you add fields.</p>';
  const key = (row, fields) => fields.map(name => row[at(name)]), rowKeys = new Map(), columnKeys = new Map(), sums = new Map();
  for (const row of source.rows) {
    const r = key(row, rowFields), c = key(row, columnFields), rk = JSON.stringify(r), ck = JSON.stringify(c);
    rowKeys.set(rk, r); columnKeys.set(ck, c);
    for (const value of values) { const id = `${rk}|${ck}|${value}`; sums.set(id, (sums.get(id) || 0) + num(row[at(value)])); }
  }
  const measures = values.length ? values : [""], columns = [...columnKeys].flatMap(([ck, c]) => measures.map(value => [ck, value, [...c, ...(values.length > 1 || !c.length ? [value] : [])].join(" · ")])), rows = [...rowKeys].slice(0, 24);
  return `<table class="data"><thead><tr>${rowFields.map(name => `<th>${esc(name)}</th>`).join("")}${columns.map(([, , label]) => `<th class="n">${esc(label)}</th>`).join("")}</tr></thead><tbody>${rows.map(([rk, r]) => `<tr>${r.map(value => `<th>${esc(value)}</th>`).join("")}${columns.map(([ck, value]) => `<td class="n">${value ? show(sums.get(`${rk}|${ck}|${value}`) ?? "") : ""}</td>`).join("")}</tr>`).join("")}</tbody></table>${rowKeys.size > 24 ? `<p class="note">First 24 of ${rowKeys.size} rows</p>` : ""}`;
}

// ---------- Questions ----------
// answers: one option per line; correct options start with *. For "order" the lines are the right order.
// For "activity" the field holds the activity's id.
const optionLines = question => String(question.answers || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const questionOptions = question => optionLines(question).map(line => ({ text: line.replace(/^\*\s*/, ""), correct: line.startsWith("*") }));
function questionCorrect(question, answer) {
  if (question.type === "order") return same(answer?.items, optionLines(question));
  if (question.type === "activity") return activityCorrect(DATA.activities.find(item => item.id === question.answers), answer);
  const right = questionOptions(question).map((option, i) => option.correct ? i : -1).filter(i => i >= 0);
  return right.length > 0 && same([...(answer?.chosen || [])].sort((a, b) => a - b), right);
}

function openPage(name) { return qanvas.setup.goToPage(name); }
function start(onInit, onUpdate) {
  let started = false;
  addEventListener("message", event => {
    // Qanvas can send qanvas.init more than once while the page loads; a second one must not undo what the reader typed
    if (event.data?.type === "qanvas.init" && !started) { started = true; onInit(event.data.payload); }
    if (event.data?.type === "qanvas.update") onUpdate(event.data.payload);
  });
  parent.postMessage({ type: "qanvas.ready" }, "*");
}
