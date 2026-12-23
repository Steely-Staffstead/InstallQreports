// Course editor: replaces, copies and creates trainings. Everything is saved as rows in the embedded tables.
let courseId = "", tab = "course", rowId = "", message = "", bad = false, dirty = false, armed = "", ready = false;
const TABS = [["course", "Course"], ["lessons", "Lessons"], ["questions", "Questions"], ["activities", "Exercises"], ["media", "Pictures and videos"], ["copy", "Copy or replace"], ["log", "Training log"]];
const PARTS = ["lessons", "questions", "activities", "media"];
const course = () => DATA.courses.find(item => item.id === courseId);
const say = (text, error = false) => { message = text; bad = error; };
const MAX_VIDEO = 8 * 1024 * 1024;

async function put(name, rows) {
  await qanvas.tables.upsert(SRC[name], rows, { key: "id" });
  const ids = new Set(rows.map(row => row.id));
  DATA[name] = [...DATA[name].filter(row => !ids.has(row.id)), ...rows.map(row => ({ ...DATA[name].find(old => old.id === row.id), ...row }))];
}
async function drop(name, rows) {
  if (!rows.length) return;
  await qanvas.tables.delete(SRC[name], rows.map(row => ({ id: row.id })));
  const ids = new Set(rows.map(row => row.id)); DATA[name] = DATA[name].filter(row => !ids.has(row.id));
}

// ---------- A new course starts with one example of each part ----------
function starter() {
  const id = newId("course"), lesson = newId("lesson"), activity = newId("activity");
  return { course: { id, title: "New training", description: "What the reader can do after this training.", minutes: 10, pass_pct: 80, version: 1, require_lessons: 1, active: false, sort: DATA.courses.length + 1 },
    lessons: [{ id: lesson, course_id: id, sort: 1, title: "First lesson", body: `Write the lesson here. **Bold** marks important words.\n\n## A section\n- Point one\n- Point two\n\n> A tip for the reader.\n\n[[activity:${activity}]]` }],
    questions: [{ id: newId("question"), course_id: id, lesson_id: lesson, sort: 1, type: "single", question: "Write a question about the first lesson", answers: "* The correct answer\nA wrong answer\nAnother wrong answer", section: "A section", explanation: "Why the answer is correct.", media_id: "" }],
    activities: [{ id: activity, course_id: id, sort: 1, type: "order", title: "Put the steps in order", config: JSON.stringify({ task: "Put the steps in the right order.", items: ["First step", "Second step", "Third step"], success: "Correct!", hint: "Some steps are in the wrong place." }, null, 2) }], media: [] };
}
const pack = id => ({ format: "qanvas-training", formatVersion: 1, course: DATA.courses.find(item => item.id === id), ...Object.fromEntries(PARTS.map(name => [name, ofCourse(name, id)])) });
// Gives every part a new id, so that a copy or an imported course never overwrites another course
function renumber(source) {
  const copy = JSON.parse(JSON.stringify(source)), map = new Map([[copy.course.id, newId("course")]]);
  for (const name of PARTS) for (const row of copy[name] || []) map.set(row.id, newId(name.replace(/s$/, "")));
  const swap = value => map.get(value) || value;
  copy.course.id = swap(copy.course.id);
  for (const name of PARTS) copy[name] = (copy[name] || []).map(row => ({ ...row, id: swap(row.id), course_id: copy.course.id }));
  for (const row of copy.lessons) row.body = String(row.body || "").replace(/\[\[(media|activity):([^\]|]+)\]\]/g, (_, kind, id) => `[[${kind}:${swap(id.trim())}]]`);
  for (const row of copy.questions) { row.lesson_id = swap(row.lesson_id); row.media_id = swap(row.media_id); if (row.type === "activity") row.answers = swap(row.answers); }
  for (const row of copy.activities) { const config = json(row.config, null); if (config?.media) row.config = JSON.stringify({ ...config, media: swap(config.media) }, null, 2); }
  return copy;
}
async function store(parts) {
  for (const name of PARTS) if (parts[name]?.length) await put(name, parts[name]);
  await put("courses", [parts.course]);
  courseId = parts.course.id; tab = "course"; rowId = "";
}
function readPack(text) {
  const parts = json(text, null);
  if (parts?.format !== "qanvas-training" || !parts.course?.title) throw new Error("This is not a course copied from the Course editor.");
  for (const name of PARTS) {
    if (!Array.isArray(parts[name])) throw new Error(`The list “${name}” is missing.`);
    const allowed = RAW[SRC[name]].schema.columns; parts[name] = parts[name].map(row => Object.fromEntries(Object.entries(row).filter(([column]) => allowed.includes(column))));
  }
  const allowed = RAW[SRC.courses].schema.columns; parts.course = Object.fromEntries(Object.entries(parts.course).filter(([column]) => allowed.includes(column)));
  return parts;
}
// What must be right before learners can use the course
function problems(id) {
  const parts = pack(id), out = [], ids = name => new Set(parts[name].map(row => row.id));
  if (!parts.lessons.length) out.push("Add at least one lesson.");
  if (!parts.questions.length) out.push("Add at least one question.");
  for (const row of parts.lessons) for (const [, kind, ref] of String(row.body || "").matchAll(/\[\[(media|activity):([^\]|]+)\]\]/g)) if (!ids(kind === "media" ? "media" : "activities").has(ref.trim())) out.push(`Lesson “${row.title}”: ${kind} ${ref} was not found.`);
  for (const row of parts.questions) {
    const lesson = parts.lessons.find(item => item.id === row.lesson_id), name = `Question “${row.question}”`;
    if (!lesson) out.push(`${name}: choose the lesson the reader should go back to.`);
    else if (row.section && !String(lesson.body).split(/\r?\n/).some(line => line.trim() === `## ${row.section}`)) out.push(`${name}: the lesson has no section called “${row.section}”.`);
    if (["single", "multiple"].includes(row.type)) { const right = questionOptions(row).filter(item => item.correct).length; if (!right) out.push(`${name}: mark the correct answer with *.`); if (row.type === "single" && right > 1) out.push(`${name}: only one answer can be correct in this type.`); }
    if (row.type === "order" && optionLines(row).length < 2) out.push(`${name}: write at least two steps.`);
    if (row.type === "activity" && !ids("activities").has(row.answers)) out.push(`${name}: choose an exercise.`);
  }
  for (const row of parts.activities) {
    const config = json(row.config, null); if (!config) { out.push(`Exercise “${row.title}”: the settings are not valid JSON.`); continue; }
    if (row.type === "hotspots" && !ids("media").has(config.media)) out.push(`Exercise “${row.title}”: the picture was not found.`);
    if (row.type === "matrix" && !RAW[config.source]) out.push(`Exercise “${row.title}”: the app cannot read the data source “${config.source}”.`);
  }
  return out;
}

// ---------- Views ----------
const field = (label, name, value, help = "", type = "text") => `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}">${help ? `<small>${help}</small>` : ""}</label>`;
const area = (label, name, value, rows, help = "", code = false) => `<label>${label}<textarea name="${name}" rows="${rows}" ${code ? 'class="code" spellcheck="false"' : ""}>${esc(value)}</textarea>${help ? `<small>${help}</small>` : ""}</label>`;
const choice = (label, name, value, options, help = "") => `<label>${label}<select name="${name}">${options.map(([id, text]) => `<option value="${esc(id)}" ${String(id) === String(value ?? "") ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>${help ? `<small>${help}</small>` : ""}</label>`;
const danger = (id, text) => `<button type="button" class="btn danger" data-act="${id}">${armed === id ? "Click again to delete" : text}</button>`;
function render() {
  if (!ready) return;
  const item = course(), list = [...DATA.courses].sort(bySort);
  $("#app").innerHTML = `<nav class="side" aria-label="Courses"><h1>Course editor</h1>${list.map(entry => `<button type="button" class="item" data-act="course" data-id="${esc(entry.id)}" ${entry.id === courseId ? 'aria-current="true"' : ""}>${esc(entry.title)}<small>${entry.active === false ? "Hidden from learners" : "Visible"} · version ${num(entry.version, 1)}</small></button>`).join("")}<div class="row"><button type="button" class="btn primary" data-act="new">New course</button></div><button type="button" class="btn" data-act="player">Open training →</button></nav><main><p class="message ${bad ? "bad" : "ok"}" role="status">${esc(message)}</p>${item ? `<div class="tabs">${TABS.map(([id, label]) => `<button type="button" data-act="tab" data-id="${id}" ${id === tab ? 'aria-current="true"' : ""}>${label}</button>`).join("")}</div>${body(item)}` : "<p>Choose a course, or click New course.</p>"}</main>`;
  dirty = false;
}
function body(item) {
  if (tab === "course") {
    const list = problems(item.id);
    return `<form data-form="courses" data-id="${esc(item.id)}">${field("Title", "title", item.title)}${area("Description", "description", item.description, 2)}<div class="pair">${field("Minutes", "minutes", item.minutes, "", "number")}${field("Pass mark (%)", "pass_pct", item.pass_pct, "", "number")}${field("Version", "version", item.version, "", "number")}${field("Order", "sort", item.sort, "", "number")}</div><small>Raise the version when everyone must take the training again. Earlier approvals stay in the log with the old version.</small><label class="check"><input type="checkbox" name="require_lessons" ${num(item.require_lessons, 1) ? "checked" : ""}> All lessons must be read before the quiz</label><label class="check"><input type="checkbox" name="active" ${item.active !== false ? "checked" : ""}> Show the course to learners</label><div class="row"><button type="button" class="btn primary" data-act="save">Save</button><button type="button" class="btn" data-act="duplicate">Make a copy</button>${danger("delete-course", "Delete course")}</div></form>${list.length ? `<h3>Fix before you show the course</h3><ul>${list.map(text => `<li>${esc(text)}</li>`).join("")}</ul>` : '<p class="ok">✓ The course is complete.</p>'}`;
  }
  if (tab === "copy") return `<h3>Copy this course</h3><p>The text holds the whole course with pictures and videos. Paste it in another Qanvas file, or edit it (also with an AI assistant) and use it below.</p><textarea class="code" rows="7" readonly id="export">${esc(JSON.stringify(pack(item.id), null, 1))}</textarea><h3>Add or replace from text</h3><textarea class="code" rows="7" id="import" placeholder="Paste the course text here" aria-label="Course text"></textarea><div class="row"><button type="button" class="btn primary" data-act="import-new">Add as a new course</button><button type="button" class="btn" data-act="import-replace">${armed === "import-replace" ? `Click again to replace “${esc(item.title)}”` : `Replace “${esc(item.title)}”`}</button></div>`;
  if (tab === "log") {
    const rows = DATA.log.filter(row => row.course_id === item.id), names = [["learner", "Learner"], ["version", "Version"], ["status", "Status"], ["progress_pct", "Read %"], ["score_pct", "Score %"], ["attempts", "Attempts"], ["started_at", "Started"], ["completed_at", "Approved"]];
    return `<p>${rows.length} ${rows.length === 1 ? "person has" : "people have"} started this training. The log holds personal data: keep it only as long as you need it, and share the file with care.</p>${rows.length ? `<div class="scroll"><table class="data"><thead><tr>${names.map(([, label]) => `<th>${label}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${names.map(([name]) => `<td>${esc(row[name])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : ""}<div class="row"><button type="button" class="btn" data-act="excel" ${rows.length ? "" : "disabled"}>Export to Excel…</button>${rows.length ? danger("clear-log", "Delete the log for this course") : ""}</div>`;
  }
  const rows = ofCourse(tab, item.id), selected = rows.find(row => row.id === rowId) || rows[0], label = { lessons: "lesson", questions: "question", activities: "exercise", media: "picture or video" }[tab];
  rowId = selected?.id || "";
  return `<div class="cols"><div>${rows.map((row, i) => `<button type="button" class="item" data-act="row" data-id="${esc(row.id)}" ${row.id === rowId ? 'aria-current="true"' : ""}>${i + 1}. ${esc(row.title || row.question || "Untitled")}</button>`).join("")}<div class="row"><button type="button" class="btn" data-act="add">Add ${label}</button></div></div>${selected ? form(selected) : `<p>No ${label} yet.</p>`}</div>`;
}
const LINES = { single: "One answer per line. Start the correct answer with *.", multiple: "One answer per line. Start every correct answer with *.", order: "One step per line, in the right order. The quiz shuffles them.", activity: "" };
function form(row) {
  const tools = `<div class="row"><button type="button" class="btn primary" data-act="save">Save</button><button type="button" class="btn" data-act="up">Move up</button>${danger("delete-row", "Delete")}</div>`;
  let content = "";
  if (tab === "lessons") content = `${field("Title", "title", row.title)}${area("Text", "body", row.body, 16)}<div class="pair">${choice("Insert a picture, video or exercise", "", "", [["", "Choose…"], ...ofCourse("media", courseId).map(item => [`[[media:${item.id}]]`, item.title || item.id]), ...ofCourse("activities", courseId).map(item => [`[[activity:${item.id}]]`, `Exercise: ${item.title}`])]).replace("<select", '<select data-insert')}</div><details><summary>How to write the text</summary><pre>## Section heading   (questions can link here)\n- list item\n1. numbered item\n&gt; tip\n**bold**\n[[page:Practice|Open the practice page]]\n[[data:sales]]   (first rows of a data source)</pre></details>`;
  if (tab === "questions") {
    const lessonList = ofCourse("lessons", courseId), sections = lessonList.flatMap(item => [...String(item.body || "").matchAll(/^## (.+)$/gm)].map(match => match[1].trim()));
    content = `${area("Question", "question", row.question, 2)}${choice("Type", "type", row.type, [["single", "One correct answer"], ["multiple", "Several correct answers"], ["order", "Put steps in order"], ["activity", "Do an exercise"]], "Save after you change the type.")}${row.type === "activity" ? choice("Exercise", "answers", row.answers, [["", "Choose…"], ...ofCourse("activities", courseId).filter(item => item.type !== "hotspots").map(item => [item.id, item.title])]) : area("Answers", "answers", row.answers, 5, LINES[row.type] || "")}<div class="pair">${choice("Learn more in lesson", "lesson_id", row.lesson_id, [["", "Choose…"], ...lessonList.map(item => [item.id, item.title])], "Shown when the answer is wrong.")}${choice("Section", "section", row.section, [["", "Top of the lesson"], ...[...new Set([...sections, row.section].filter(Boolean))].map(name => [name, name])])}</div>${area("Explanation", "explanation", row.explanation, 2, "Shown after the reader has passed.")}${choice("Picture", "media_id", row.media_id, [["", "None"], ...ofCourse("media", courseId).map(item => [item.id, item.title || item.id])])}`;
  }
  if (tab === "activities") content = `${field("Title", "title", row.title)}${choice("Type", "type", row.type, [["matrix", "Build a matrix"], ["hotspots", "Numbers on a picture"], ["order", "Put steps in order"]])}${area("Settings (JSON)", "config", row.config, 14, "", true)}<details><summary>Examples of settings</summary><pre>Order:    {"task": "…", "items": ["First", "Second", "Third"], "hint": "…"}\n\nPicture:  {"media": "PICTURE-ID", "points": [{"x": 25, "y": 40, "title": "…", "text": "…"}]}\n          x and y are percent from the left and the top\n\nMatrix:   {"source": "sales", "fields": ["Region"], "values": ["Sales"], "task": "…",\n           "goal": {"rows": ["Region"], "columns": [], "values": ["Sales"]}}</pre></details>`;
  if (tab === "media") content = `${field("Title", "title", row.title, "Shown under the picture or video.")}${field("Description for screen readers", "alt", row.alt)}<div class="preview">${row.data ? mediaHtml(row.id) : ""}</div><label>Upload a file<input type="file" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm" data-upload><small>Pictures are made smaller automatically. Videos: MP4 or WebM, up to ${MAX_VIDEO / 1048576} MB.</small></label>${field("Or link to a video on the web", "link", row.type === "link" ? row.data : "", "https only. The site must be approved under App settings › Advanced settings › Permissions › External resources.")}<small>ID: ${esc(row.id)}</small>`;
  return `<form data-form="${tab}" data-id="${esc(row.id)}">${content}${tools}</form>`;
}

// ---------- Uploads ----------
const readFile = file => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error("The file could not be read.")); reader.readAsDataURL(file); });
async function upload(file) {
  if (file.type.startsWith("video/")) {
    if (file.size > MAX_VIDEO) throw new Error(`The video is ${(file.size / 1048576).toFixed(1)} MB. Use a shorter video (up to ${MAX_VIDEO / 1048576} MB) or link to it.`);
    return { type: "video", data: await readFile(file) };
  }
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Use a PNG, JPG, WebP or GIF picture, or an MP4 or WebM video.");
  const data = await readFile(file), image = new Image();
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error("The picture could not be read.")); image.src = data; });
  const scale = Math.min(1, 1600 / image.width);
  if (file.type === "image/gif" || (scale === 1 && file.size < 400000)) return { type: "image", data };
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return { type: "image", data: canvas.toDataURL("image/webp", .85) };
}

// ---------- Actions ----------
async function run(task) { try { await task(); } catch (error) { say(error?.message || String(error), true); } render(); }
// The app sandbox does not allow form submission, so Save is an ordinary button
function saveForm(form) {
  const name = form.dataset.form, values = Object.fromEntries([...new FormData(form)].filter(([key, value]) => key && typeof value === "string")), old = DATA[name].find(row => row.id === form.dataset.id);
  run(async () => {
    if (name === "courses") {
      for (const key of ["minutes", "pass_pct", "version", "sort"]) values[key] = num(values[key], num(old[key]));
      values.pass_pct = Math.max(1, Math.min(100, values.pass_pct)); values.version = Math.max(1, Math.round(values.version));
      values.require_lessons = form.elements.require_lessons.checked ? 1 : 0; values.active = form.elements.active.checked;
      if (values.active && problems(old.id).length) { values.active = false; await put("courses", [{ ...old, ...values }]); say("Saved, but still hidden from learners. Fix the points below first.", true); return; }
    }
    if (name === "activities" && !json(values.config, null)) { dirty = true; throw new Error("The settings are not valid JSON. Nothing was saved."); }
    if (name === "media") { const link = values.link.trim(); delete values.link; if (link) { if (!/^https:\/\//i.test(link)) throw new Error("The link must start with https://"); values.type = "link"; values.data = link; } }
    await put(name, [{ ...old, ...values }]); say("Saved. Save the Qanvas file to keep it.");
  });
}
document.addEventListener("keydown", event => { if (event.key === "Enter" && event.target.matches("form input:not([type=checkbox]):not([type=file])")) { event.preventDefault(); saveForm(event.target.closest("form")); } });
document.addEventListener("input", () => { dirty = true; });
document.addEventListener("change", event => {
  if (event.target.matches("[data-insert]") && event.target.value) { const text = $("[name=body]"), at = text.selectionStart ?? text.value.length; text.value = `${text.value.slice(0, at).replace(/\n*$/, "\n\n")}${event.target.value}\n\n${text.value.slice(at).replace(/^\n+/, "")}`; event.target.value = ""; text.focus(); }
  if (event.target.matches("[data-upload]") && event.target.files[0]) {
    const file = event.target.files[0], form = event.target.closest("form"), old = DATA.media.find(row => row.id === form.dataset.id), title = form.elements.title.value;
    run(async () => { const data = await upload(file); await put("media", [{ ...old, ...data, title: title || file.name.replace(/\.\w+$/, ""), alt: form.elements.alt.value }]); say("Uploaded. Save the Qanvas file to keep it."); });
  }
});
document.addEventListener("click", event => {
  const target = event.target.closest("[data-act]"); if (!target || target.disabled) return;
  const { act, id } = target.dataset, sure = armed === act;
  if (["course", "tab", "row", "new", "add"].includes(act) && dirty && armed !== "leave") { armed = "leave"; const note = $(".message"); note.className = "message bad"; note.textContent = "You have changes that are not saved. Click again to leave without saving."; return; }
  armed = "";
  if (act === "save") { saveForm(target.closest("form")); return; }
  if (act === "player") { openPage("Training"); return; }
  if (act === "import-replace" && !sure) { armed = act; target.textContent = "Click again to replace this course"; return; }
  if (["delete-course", "delete-row", "clear-log"].includes(act) && !sure) { armed = act; target.textContent = "Click again to delete"; return; }
  run(async () => {
    message = "";
    if (act === "course") { courseId = id; rowId = ""; }
    if (act === "tab") { tab = id; rowId = ""; }
    if (act === "row") rowId = id;
    if (act === "new") { await store(starter()); say("New course added. It is hidden from learners until you show it."); }
    if (act === "duplicate") { const copy = renumber(pack(courseId)); Object.assign(copy.course, { title: `${copy.course.title} (copy)`, version: 1, active: false, sort: DATA.courses.length + 1 }); await store(copy); say("Copy added. It is hidden from learners until you show it."); }
    if (act === "delete-course") { for (const name of PARTS) await drop(name, ofCourse(name, courseId)); await drop("courses", [course()]); courseId = DATA.courses[0]?.id || ""; say("Course deleted. The training log is kept."); }
    if (act === "add") {
      const row = { id: newId(tab.replace(/s$/, "")), course_id: courseId, sort: Math.max(0, ...ofCourse(tab, courseId).map(item => num(item.sort))) + 1 };
      Object.assign(row, { lessons: { title: "New lesson", body: "" }, questions: { type: "single", question: "New question", answers: "* Correct answer\nWrong answer", lesson_id: ofCourse("lessons", courseId)[0]?.id || "", section: "", explanation: "", media_id: "" }, activities: { type: "order", title: "New exercise", config: '{\n  "task": "Put the steps in the right order.",\n  "items": ["First", "Second", "Third"]\n}' }, media: { type: "image", title: "", alt: "", data: "" } }[tab]);
      await put(tab, [row]); rowId = row.id;
    }
    if (act === "up") { const rows = ofCourse(tab, courseId), i = rows.findIndex(row => row.id === rowId); if (i > 0) { [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; await put(tab, rows.map((row, n) => ({ ...row, sort: n + 1 }))); } }
    if (act === "delete-row") { await drop(tab, DATA[tab].filter(row => row.id === rowId)); rowId = ""; say("Deleted."); }
    if (act === "import-new") { const parts = renumber(readPack($("#import").value)); Object.assign(parts.course, { active: false, sort: DATA.courses.length + 1 }); await store(parts); say("Course added. It is hidden from learners until you show it."); }
    if (act === "import-replace") {
      const parts = renumber(readPack($("#import").value)), old = course(), keep = old.id, stale = PARTS.map(name => [name, ofCourse(name, keep)]);
      // The course keeps its id, and the version goes up, so earlier approvals stay in the log for the old content
      Object.assign(parts.course, { id: keep, version: num(old.version, 1) + 1, sort: old.sort, active: old.active }); for (const name of PARTS) for (const row of parts[name]) row.course_id = keep;
      await store(parts); for (const [name, rows] of stale) await drop(name, rows);
      const list = problems(keep); if (list.length) await put("courses", [{ ...course(), active: false }]);
      say(list.length ? "Course replaced, but hidden from learners. Fix the points below first." : `Course replaced. It is now version ${parts.course.version}.`, !!list.length);
    }
    if (act === "clear-log") { const rows = DATA.log.filter(row => row.course_id === courseId), names = new Set(rows.map(row => `${row.learner}|${row.course}`)); await drop("events", DATA.events.filter(row => names.has(`${row.learner}|${row.course}`))); await drop("log", rows); say("The log for this course is deleted."); }
    if (act === "excel") { const columns = ["learner", "course", "version", "status", "progress_pct", "score_pct", "attempts", "started_at", "completed_at"]; const result = await qanvas.export.excel({ fileName: "Training log", sheets: [{ name: "Training log", columns: columns.map(name => ({ name })), rows: DATA.log.filter(row => row.course_id === courseId).map(row => columns.map(name => row[name] ?? null)) }] }); if (!result?.cancelled) say("The log is exported."); }
  });
});
start(payload => { loadData(payload); courseId = [...DATA.courses].sort(bySort)[0]?.id || ""; ready = true; render(); },
  payload => { if (dirty) return; if (loadData(payload) && !$("#import")?.value) { const top = $("main")?.scrollTop || 0; render(); if ($("main")) $("main").scrollTop = top; } });
