// Training: choose a course, read the lessons, pass the quiz and get the training approved.
let view = "home", learner = "", course = null, lessonIndex = 0, reviewQuestion = null, focusSection = "";
let quiz = null;      // { questions, answers, missing }
let problem = "", ready = false;

const key = () => `${learner.trim().toLowerCase()}|${course.id}|${num(course.version, 1)}`;
const recordOf = (who, item) => DATA.log.find(row => row.id === `${who.trim().toLowerCase()}|${item.id}|${num(item.version, 1)}`);
const record = () => recordOf(learner, course);
const lessons = () => ofCourse("lessons", course.id);
const questions = () => ofCourse("questions", course.id);
const doneIds = row => String(row?.lessons_done || "").split(",").filter(Boolean);
const failedIds = row => String(row?.failed_questions || "").split(",").filter(Boolean);
const allRead = () => { const done = doneIds(record()); return lessons().every(item => done.includes(item.id)); };
const statusClass = row => ({ [STATUS.approved]: "approved", [STATUS.failed]: "failed" })[row?.status] || "";

// ---------- Log ----------
async function save(changes, event, detail = "", score = null) {
  const time = now(), old = record() || { id: key(), learner: learner.trim(), course_id: course.id, course: course.title, version: num(course.version, 1), status: STATUS.started, lessons_done: "", progress_pct: 0, score_pct: null, attempts: 0, failed_questions: "", started_at: time, completed_at: "" };
  // Empty text is stored as null: Qanvas tables show an empty string as 0
  const row = Object.fromEntries(Object.entries({ ...old, ...changes, last_activity: time }).map(([name, value]) => [name, value === "" ? null : value]));
  DATA.log = [...DATA.log.filter(item => item.id !== row.id), row];
  try {
    await qanvas.tables.upsert(SRC.log, row, { key: "id" });
    await qanvas.tables.insert(SRC.events, { id: newId("event"), time, learner: row.learner, course: row.course, version: row.version, event, detail: detail || null, score_pct: score });
    problem = "";
  } catch (error) { problem = `This was not saved in the training log: ${error?.message || error}`; }
}
const remember = () => qanvas.setup.state.set({ learner, view: view === "quiz" ? "lesson" : view, course: course?.id || "", lesson: lessonIndex }).catch(() => { });

// ---------- Views ----------
function render(top = true) {
  if (!ready) return;
  const name = course && view !== "home" ? course.title : "Training";
  $("#app").innerHTML = `${problem ? `<p class="banner" role="alert">${esc(problem)}</p>` : ""}<header class="top">${view === "home" ? "" : '<button type="button" class="btn" data-act="home">← All courses</button>'}<h1>${esc(name)}</h1><span class="grow"></span>${view === "home" ? "" : `<span class="who">${esc(learner)}</span>`}</header>${view === "home" ? home() : frame()}`;
  document.querySelectorAll("[data-activity]").forEach(element => mountActivity(element, DATA.activities.find(item => item.id === element.dataset.activity)));
  if (view === "quiz") mountQuiz();
  if (top) { const heading = $(".found") || $("main h2"); if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); if (heading.matches(".found")) heading.scrollIntoView({ block: "center" }); } }
}
function home() {
  const courses = DATA.courses.filter(item => item.active !== false).sort(bySort);
  return `<main class="body"><div class="page"><div class="login"><label><span>Your name or employee number</span><input id="learner" value="${esc(learner)}" maxlength="80" autocomplete="off"></label><small>Used in the training log. Everyone who can open this file can read the log.</small></div><p id="need-name" class="bad" role="alert" hidden>Fill in your name or employee number first.</p>${courses.map(item => {
    const row = learner.trim() ? recordOf(learner, item) : null, count = ofCourse("lessons", item.id).length;
    const text = row ? `<span class="status ${statusClass(row)}">${esc(row.status)}${row.score_pct != null ? ` · ${row.score_pct} %` : ""}</span>${row.completed_at ? ` · ${esc(row.completed_at)}` : ` · ${num(row.progress_pct)} % read`}` : "Not started";
    return `<article class="course"><div><h2>${esc(item.title)}</h2><p>${inline(item.description)}</p><small>${count} lessons · ${ofCourse("questions", item.id).length} questions · about ${num(item.minutes)} min · pass mark ${num(item.pass_pct, 80)} %</small><div class="note">${text}</div></div><button type="button" class="btn primary" data-act="open" data-id="${esc(item.id)}">${!row ? "Start" : row.status === STATUS.approved ? "Open again" : "Continue"}</button></article>`;
  }).join("") || "<p>There are no courses yet. Add one on the Course editor page.</p>"}</div></main>`;
}
function frame() {
  const row = record(), done = doneIds(row), list = lessons(), locked = num(course.require_lessons, 1) && !allRead(), wrong = failedIds(row).length;
  const side = `<nav class="side" aria-label="Lessons"><div class="bar"><i style="width:${num(row?.progress_pct)}%"></i></div><p class="note">${done.length} of ${list.length} lessons read</p><ol>${list.map((item, i) => `<li><button type="button" class="step" data-act="lesson" data-i="${i}" ${view === "lesson" && i === lessonIndex ? 'aria-current="page"' : ""}><span class="${done.includes(item.id) ? "done" : ""}">${done.includes(item.id) ? "✓" : i + 1}</span>${esc(item.title)}</button></li>`).join("")}<li><button type="button" class="step" data-act="quiz" ${view === "quiz" ? 'aria-current="page"' : ""} ${locked ? "disabled" : ""}><span>?</span>Quiz${locked ? " – read all lessons first" : ""}</button></li>${row?.score_pct != null ? `<li><button type="button" class="step" data-act="result" ${view === "result" ? 'aria-current="page"' : ""}><span>${row.status === STATUS.approved ? "★" : "!"}</span>${row.status === STATUS.approved ? "Approved" : `Result – ${wrong} to review`}</button></li>` : ""}</ol></nav>`;
  return `<div class="split">${side}<main class="body"><div class="page">${view === "quiz" ? quizHtml() : view === "result" ? resultHtml() : lessonHtml()}</div></main></div>`;
}
function lessonHtml() {
  const list = lessons(), item = list[lessonIndex];
  if (!item) return "<p>This course has no lessons yet.</p>";
  const last = lessonIndex === list.length - 1;
  let body = renderBody(item.body);
  if (focusSection) body = body.replace(`<h3 data-section="${esc(focusSection)}">`, `<h3 class="found" data-section="${esc(focusSection)}">`);
  const back = reviewQuestion ? `<div class="back"><span>You are reading about: <b>${esc(reviewQuestion.question)}</b></span><button type="button" class="btn primary" data-act="result">Back to my result</button></div>` : "";
  return `${back}<h2>${esc(item.title)}</h2>${body}<div class="row">${lessonIndex ? '<button type="button" class="btn" data-act="lesson" data-i="' + (lessonIndex - 1) + '">← Previous</button>' : ""}<span class="grow"></span>${reviewQuestion ? "" : `<button type="button" class="btn primary" data-act="next">${last ? "Finish the lessons" : "Next lesson"} →</button>`}</div>`;
}
function startQuiz() {
  quiz = { questions: shuffled(questions()).map(question => ({ question, options: ["single", "multiple"].includes(question.type) ? shuffled(questionOptions(question).map((option, i) => ({ text: option.text, i }))) : [] })), answers: {}, missing: [] };
  for (const { question } of quiz.questions) quiz.answers[question.id] = question.type === "order" ? { items: shuffledDifferent(optionLines(question)) } : question.type === "activity" ? {} : { chosen: [] };
}
function quizHtml() {
  if (!quiz.questions.length) return "<h2>Quiz</h2><p>This course has no questions yet.</p>";
  return `<h2>Quiz</h2><p>${quiz.questions.length} questions. You need ${num(course.pass_pct, 80)} % to get the training approved. If you do not pass, you get links to the lessons you should read again.</p>${quiz.questions.map(({ question, options }, n) => `<fieldset class="question${quiz.missing.includes(question.id) ? " empty" : ""}" data-q="${esc(question.id)}"><legend>${n + 1}. ${esc(question.question)}</legend>${question.media_id ? mediaHtml(question.media_id) : ""}<div data-answer>${options.map(option => `<label class="option"><input type="${question.type === "multiple" ? "checkbox" : "radio"}" name="q-${esc(question.id)}" value="${option.i}" ${quiz.answers[question.id].chosen.includes(option.i) ? "checked" : ""}><span>${esc(option.text)}</span></label>`).join("")}</div>${question.type === "multiple" ? "<small>Choose all that are correct.</small>" : ""}</fieldset>`).join("")}<p class="bad" role="alert" ${quiz.missing.length ? "" : "hidden"}>Answer all questions before you send. ${quiz.missing.length} left.</p><button type="button" class="btn primary" data-act="send">Send answers</button>`;
}
function mountQuiz() {
  for (const { question } of quiz.questions) {
    const element = $(`[data-q="${CSS.escape(question.id)}"] [data-answer]`), state = quiz.answers[question.id];
    if (question.type === "order") mountActivity(element, { type: "order", config: JSON.stringify({ items: optionLines(question), task: "Use the arrows to put the steps in the right order." }) }, { quiz: true, state });
    if (question.type === "activity") mountActivity(element, DATA.activities.find(item => item.id === question.answers), { quiz: true, state });
  }
}
const answered = question => question.type === "order" ? true : question.type === "activity" ? Object.values(quiz.answers[question.id]).some(value => value?.length) : quiz.answers[question.id].chosen.length > 0;
async function sendQuiz() {
  quiz.missing = quiz.questions.filter(({ question }) => !answered(question)).map(({ question }) => question.id);
  if (quiz.missing.length) { render(false); $(".question.empty")?.scrollIntoView({ block: "center" }); return; }
  const wrong = quiz.questions.filter(({ question }) => !questionCorrect(question, quiz.answers[question.id])).map(({ question }) => question.id);
  const score = Math.round((quiz.questions.length - wrong.length) / quiz.questions.length * 100), passed = (quiz.questions.length - wrong.length) / quiz.questions.length * 100 >= num(course.pass_pct, 80), old = record(), was = old?.status === STATUS.approved;
  // An approved training stays approved: a later attempt is only added to the history
  const changes = was ? { attempts: num(old.attempts) + 1 } : { attempts: num(old?.attempts) + 1, score_pct: score, failed_questions: wrong.join(","), status: passed ? STATUS.approved : STATUS.failed, completed_at: passed ? now() : "" };
  quiz.last = { score, passed, wrong };
  await save(changes, passed ? "Quiz passed" : "Quiz not passed", wrong.length ? `Wrong: ${wrong.map(id => questions().find(item => item.id === id)?.question).join(" | ")}` : "All answers correct", score);
  view = "result"; remember(); render();
}
function resultHtml() {
  const row = record(), last = quiz?.last || { score: num(row?.score_pct), passed: row?.status === STATUS.approved, wrong: failedIds(row) }, wrong = questions().filter(item => last.wrong.includes(item.id));
  const verdict = last.passed ? `<div class="verdict approved"><h2>Training approved</h2><p><b>${esc(row.learner)}</b> passed <b>${esc(course.title)}</b> (version ${num(row.version, 1)}) with ${last.score} %.${row.completed_at ? ` Approved ${esc(row.completed_at)}.` : ""}</p></div>`
    : `<div class="verdict"><h2>Not passed yet</h2><p>You got ${last.score} % and need ${num(course.pass_pct, 80)} %. Read the lessons below and take the quiz again.${row?.status === STATUS.approved ? " Your earlier approval still counts." : ""}</p></div>`;
  return `${verdict}${wrong.length ? `<h3>${wrong.length === 1 ? "One question to review" : `${wrong.length} questions to review`}</h3>${wrong.map(item => {
    const lesson = lessons().find(entry => entry.id === item.lesson_id);
    return `<div class="review"><p><b>${esc(item.question)}</b></p>${last.passed && item.explanation ? `<p>${inline(item.explanation)}</p>` : ""}${lesson ? `<button type="button" class="btn" data-act="learn" data-id="${esc(item.id)}">Read about this: ${esc(lesson.title)}${item.section ? ` › ${esc(item.section)}` : ""} →</button>` : ""}</div>`;
  }).join("")}` : ""}<div class="row">${last.passed ? '<button type="button" class="btn primary" data-act="home">Back to all courses</button>' : '<button type="button" class="btn primary" data-act="quiz">Take the quiz again</button>'}</div>`;
}

// ---------- Actions ----------
document.addEventListener("click", async event => {
  const target = event.target.closest("[data-act]"); if (!target || target.disabled) return;
  const { act } = target.dataset;
  const go = next => { view = next; remember(); render(); };
  if (act === "home") { reviewQuestion = null; focusSection = ""; course = null; quiz = null; go("home"); }
  else if (act === "open") {
    if (!learner.trim()) { $("#need-name").hidden = false; $("#learner").focus(); return; }
    course = DATA.courses.find(item => item.id === target.dataset.id); quiz = null; reviewQuestion = null; focusSection = "";
    const row = record();
    if (!row) await save({}, "Started");
    const done = doneIds(record()), first = lessons().findIndex(item => !done.includes(item.id));
    lessonIndex = Math.max(0, first);
    go(row && first < 0 && row.score_pct != null ? "result" : "lesson");
  }
  else if (act === "lesson") { lessonIndex = +target.dataset.i; reviewQuestion = null; focusSection = ""; go("lesson"); }
  else if (act === "next") {
    const list = lessons(), current = list[lessonIndex], done = doneIds(record());
    if (!done.includes(current.id)) {
      done.push(current.id);
      const read = list.filter(item => done.includes(item.id)).length, all = read === list.length, status = record()?.status || STATUS.started;
      await save({ lessons_done: done.join(","), progress_pct: Math.round(read / list.length * 100), status: all && status === STATUS.started ? STATUS.lessons : status }, "Lesson read", current.title);
    }
    const unread = list.findIndex(item => !done.includes(item.id));
    if (lessonIndex < list.length - 1) { lessonIndex++; go("lesson"); }
    else if (unread >= 0 && num(course.require_lessons, 1)) { lessonIndex = unread; go("lesson"); }
    else { startQuiz(); go("quiz"); }
  }
  else if (act === "quiz") { reviewQuestion = null; focusSection = ""; if (view !== "quiz") startQuiz(); go("quiz"); }
  else if (act === "send") { target.disabled = true; await sendQuiz(); }
  else if (act === "result") { reviewQuestion = null; focusSection = ""; go("result"); }
  else if (act === "learn") {
    reviewQuestion = questions().find(item => item.id === target.dataset.id); focusSection = reviewQuestion.section || "";
    lessonIndex = Math.max(0, lessons().findIndex(item => item.id === reviewQuestion.lesson_id)); go("lesson");
  }
  else if (act === "page") openPage(target.dataset.page).catch(error => { problem = error.message; render(false); });
  else if (act === "external") qanvas.navigation.openExternal(target.dataset.url).catch(error => { problem = `The link could not be opened: ${error.message}`; render(false); });
});
document.addEventListener("change", event => {
  if (event.target.id === "learner") { learner = event.target.value.trim(); remember(); render(false); return; }
  const field = event.target.closest("[data-q]");
  if (field && event.target.matches(".option input")) quiz.answers[field.dataset.q].chosen = [...field.querySelectorAll(".option input:checked")].map(input => +input.value);
});
document.addEventListener("input", event => { if (event.target.id === "learner") learner = event.target.value; });

start(async payload => {
  loadData(payload);
  const state = await qanvas.setup.state.get().catch(() => null) || {};
  learner = String(state.learner || "");
  course = DATA.courses.find(item => item.id === state.course && item.active !== false) || null;
  view = course && learner && record() ? state.view || "lesson" : "home";
  if (view === "home") course = null;
  lessonIndex = course ? Math.min(num(state.lesson), Math.max(0, lessons().length - 1)) : 0;
  ready = true; render(false);
}, payload => {
  const changed = loadData(payload);
  if (!changed || !ready) return;   // the app's own log writes must not restart a video or clear the quiz
  if (course) course = DATA.courses.find(item => item.id === course.id) || null;
  if (!course) view = "home";
  if (view === "quiz") return;      // finish the attempt with the questions it started with
  render(false);
});
