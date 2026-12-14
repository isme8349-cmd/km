const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const fa = value => Number(value || 0).toLocaleString("fa-IR");
const EXAMS_KEY = "km-exams";
const SUBMISSIONS_KEY = "km-submissions";
const persianDateFormatter = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

let timer;
let currentStep = 1;
let activeQuestion = 0;
let questions = [{ prompt: "", type: "choice", score: 1, options: ["", ""], correct: 0 }];
let studentAnswers = [];
let studentStartedAt = 0;
let studentTimer = null;
let selectedRole = "";
let stepTransitioning = false;
let examCreating = false;

function getProfile() {
  try { return JSON.parse(localStorage.getItem("km-profile") || "null"); } catch { return null; }
}

function applyProfile(profile) {
  if (!profile) return;
  const fullName = profile.role === "student"
    ? [profile.firstName, profile.familyName].filter(Boolean).join(" ")
    : profile.firstName || "";
  $("#profile-name").textContent = fullName || (profile.role === "teacher" ? "معلم" : "دانش‌آموز");
  $("#profile-avatar").innerHTML = '<span class="feather-icon icon-user"></span>';
  document.body.dataset.role = profile.role;
}

function showWelcome() {
  const builder = $("main:not(#welcome-app):not(#student-app):not(#dashboard-app)");
  if (builder) builder.hidden = true;
  $("#student-app").hidden = true;
  $("#dashboard-app").hidden = true;
  $(".liquid-dock").hidden = true;
  $(".topbar").hidden = true;
  $("#exit-role").hidden = true;
  $("#welcome-app").hidden = false;
  $$(".role-card").forEach(card => {
    card.onclick = () => {
      selectedRole = card.dataset.role;
      $$(".role-card").forEach(item => {
        item.classList.toggle("selected", item === card);
        item.setAttribute("aria-checked", String(item === card));
      });
      $(".welcome-fields").classList.toggle("teacher-mode", selectedRole === "teacher");
      $("#welcome-continue").disabled = false;
    };
  });
  $("#welcome-continue").onclick = () => {
    if (!selectedRole) return;
    const firstName = $("#profile-first-name").value.trim();
    const familyName = selectedRole === "student" ? $("#profile-family-name").value.trim() : "";
    const profile = { role: selectedRole, firstName, familyName };
    localStorage.setItem("km-profile", JSON.stringify(profile));
    enterApp(profile);
  };
  const profile = getProfile();
  if (profile) {
    $("#profile-first-name").value = profile.firstName || "";
    $("#profile-family-name").value = profile.familyName || "";
  }
}

function enterApp(profile) {
  applyProfile(profile);
  $("#welcome-app").hidden = true;
  $(".topbar").hidden = false;
  $("#exit-role").hidden = false;
  $(".liquid-dock").hidden = profile.role === "student";
  const builder = $("main:not(#welcome-app):not(#student-app):not(#dashboard-app)");
  if (builder) builder.hidden = false;
  const joinExam = $(".join-exam");
  const wizard = $(".wizard-progress");
  if (profile.role === "student") {
    if (builder) builder.hidden = true;
    if (joinExam) joinExam.hidden = false;
    $("#student-app").hidden = false;
    $("#student-app").className = "route-main";
    $("#student-app").innerHTML = `
      <div class="student-shell">
        <section class="card student-card student-entry">
          <div class="student-head"><div><span>ورود دانش‌آموز</span><h1>لینک آزمون را وارد کنید</h1><p>آزمون معلم‌تان را از لینک وارد کنید.</p></div></div>
          <div class="field"><label class="label" for="student-exam-link">لینک آزمون</label><input class="input" id="student-exam-link" placeholder="لینک آزمون را جای‌گذاری کنید" /></div>
          <button class="btn primary" id="student-open-exam" type="button"><span class="feather-icon icon-log-in"></span><span>ورود به آزمون</span></button>
        </section>
      </div>`;
    $("#student-open-exam").onclick = () => {
      $("#exam-link").value = $("#student-exam-link").value;
      openExamFromLink();
    };
  } else {
    if (builder) builder.hidden = false;
    if (joinExam) joinExam.hidden = true;
    if (wizard) wizard.hidden = false;
    setStep(1);
  }
  if (location.hash) route();
}

function notify(text) {
  const toast = $("#toast");
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const isDark = theme === "dark";
  const themeToggle = $("#theme-toggle");
  themeToggle.innerHTML = `<span class="feather-icon ${isDark ? "icon-sun" : "icon-moon"}"></span>`;
  themeToggle.setAttribute("aria-label", isDark ? "حالت روشن" : "حالت تیره");
  themeToggle.title = isDark ? "فعال کردن حالت روشن" : "فعال کردن حالت تیره";
  themeToggle.setAttribute("aria-pressed", String(isDark));
  document.querySelector('meta[name="theme-color"]').content = isDark ? "#0d1520" : "#f6f9ff";
}

const savedTheme = localStorage.getItem("exam-theme");
setTheme(savedTheme === "dark" || savedTheme === "light" ? savedTheme : (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
$("#theme-toggle").onclick = () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(theme);
  localStorage.setItem("exam-theme", theme);
};

function setStep(step) {
  if (stepTransitioning || step === currentStep) return;
  stepTransitioning = true;
  const navigationButtons = $$("[data-step-button], [data-dock-step], #next, #back, #back-to-info");
  navigationButtons.forEach(button => button.disabled = true);
  currentStep = step;
  $$("[data-step]").forEach(panel => panel.hidden = Number(panel.dataset.step) !== step);
  $$("[data-step-button]").forEach(button => {
    const value = Number(button.dataset.stepButton);
    button.classList.toggle("active", value === step);
    button.classList.toggle("complete", value < step);
  });
  $("#back").hidden = step === 1;
  $("#next").textContent = step === 3 ? "ساخت آزمون" : "ادامه";
  $$("[data-dock-step]").forEach(button => button.classList.toggle("active", Number(button.dataset.dockStep) === step));
  if (step === 2) renderQuestions();
  if (step === 3) {
    updateGradingSettings();
    renderReview();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
  setTimeout(() => {
    stepTransitioning = false;
    navigationButtons.forEach(button => button.disabled = false);
  }, 180);
}

function updateGradingSettings() {
  const thresholdField = $("#pass-threshold-field");
  const thresholdInput = $("#pass-threshold");
  const choiceCount = questions.filter(question => question.type === "choice").length;
  thresholdField.hidden = $("#score-enabled").checked;
  thresholdInput.max = String(choiceCount);
  if (thresholdInput.dataset.customized !== "true") {
    thresholdInput.value = String(Math.ceil(choiceCount / 2));
  }
}

function getPersianDateParts(date) {
  const parts = Object.fromEntries(
    persianDateFormatter.formatToParts(date)
      .filter(part => ["year", "month", "day"].includes(part.type))
      .map(part => [part.type, Number(part.value)])
  );
  return { year: parts.year, month: parts.month, day: parts.day };
}

function persianDateToGregorian(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const monthOffset = month <= 6 ? (month - 1) * 31 : 6 * 31 + (month - 7) * 30;
  const approximateDate = new Date(year + 621, 2, 20 + monthOffset + day - 1, 12);
  for (let offset = -3; offset <= 3; offset++) {
    const date = new Date(approximateDate);
    date.setDate(date.getDate() + offset);
    const parts = getPersianDateParts(date);
    if (parts.year === year && parts.month === month && parts.day === day) return date;
  }
  return null;
}

function fillSelect(select, placeholder, options) {
  select.innerHTML = `<option value="">${placeholder}</option>${options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}`;
}

function updateStartDayOptions() {
  const year = Number($("#start-year").value);
  const month = Number($("#start-month").value);
  const daySelect = $("#start-day");
  const previousDay = daySelect.value;
  if (!year || !month) {
    fillSelect(daySelect, "روز", []);
    daySelect.disabled = true;
    return;
  }
  const dayCount = month <= 6 ? 31 : month <= 11 ? 30 : (persianDateToGregorian(year, 12, 30) ? 30 : 29);
  fillSelect(daySelect, "روز", Array.from({ length: dayCount }, (_, index) => {
    const day = index + 1;
    return [day, fa(day)];
  }));
  daySelect.value = Number(previousDay) <= dayCount ? previousDay : "";
  daySelect.disabled = false;
}

function initializeStartSelectors() {
  const currentYear = getPersianDateParts(new Date()).year;
  fillSelect($("#start-year"), "سال", Array.from({ length: 11 }, (_, index) => {
    const year = currentYear + index;
    return [year, fa(year)];
  }));
  fillSelect($("#start-month"), "ماه", [
    [1, "فروردین"], [2, "اردیبهشت"], [3, "خرداد"], [4, "تیر"], [5, "مرداد"], [6, "شهریور"],
    [7, "مهر"], [8, "آبان"], [9, "آذر"], [10, "دی"], [11, "بهمن"], [12, "اسفند"],
  ]);
  fillSelect($("#start-hour"), "ساعت", Array.from({ length: 24 }, (_, hour) => [hour, fa(hour).padStart(2, "۰")]));
  fillSelect($("#start-minute"), "دقیقه", Array.from({ length: 60 }, (_, minute) => [minute, fa(minute).padStart(2, "۰")]));
  $("#start-year").onchange = () => {
    $("#start-month").disabled = !$("#start-year").value;
    if (!$("#start-year").value) $("#start-month").value = "";
    updateStartDayOptions();
  };
  $("#start-month").onchange = updateStartDayOptions;
}

function getStartAtValue() {
  const values = ["start-year", "start-month", "start-day", "start-hour", "start-minute"]
    .map(id => $(`#${id}`).value);
  if (values.every(value => !value)) return "";
  if (values.some(value => !value)) return null;
  const [year, month, day, hour, minute] = values;
  return `${year}/${month.padStart(2, "0")}/${day.padStart(2, "0")} ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
}

function renderQuestionTabs() {
  $("#question-tabs").innerHTML = questions.map((question, index) => `
    <button class="question-tab ${index === activeQuestion ? "active" : ""}" type="button" data-question-index="${index}">
      <span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt.trim() || "بدون متن")}</b>
    </button>`).join("");
  $$("[data-question-index]").forEach(tab => tab.onclick = () => {
    activeQuestion = Number(tab.dataset.questionIndex);
    renderQuestions();
  });
}

function renderQuestions() {
  renderQuestionTabs();
  const question = questions[activeQuestion];
  $("#question-editor").innerHTML = `
    <div class="q-head">
      <div class="q-name"><span class="q-num">${fa(activeQuestion + 1)}</span><span>ویرایش سوال</span></div>
      <div class="tools">
        <button class="tool" id="duplicate-question" type="button" title="تکثیر سوال" aria-label="تکثیر سوال"><span class="feather-icon icon-copy"></span></button>
        <button class="tool" id="delete-question" type="button" title="حذف سوال" aria-label="حذف سوال"><span class="feather-icon icon-trash-2"></span></button>
      </div>
    </div>
    <div class="q-body">
      <div class="field"><label class="label">متن سوال <span class="req">*</span></label><textarea class="textarea" id="question-prompt" placeholder="سوال خود را اینجا بنویسید...">${escapeHtml(question.prompt)}</textarea></div>
      <div class="meta">
        <div class="field"><label class="label" for="question-type">نوع سوال</label><select class="select" id="question-type"><option value="choice" ${question.type === "choice" ? "selected" : ""}>چندگزینه‌ای</option><option value="short" ${question.type === "short" ? "selected" : ""}>پاسخ کوتاه</option></select></div>
        <div class="field"><label class="label" for="question-score">بارم سوال</label><div class="with-icon"><input class="input" id="question-score" type="number" min="0" step="0.25" value="${question.score}" /><span>نمره</span></div></div>
      </div>
      <div class="choice" ${question.type === "short" ? "hidden" : ""}>
        <div class="label">گزینه‌ها <span class="muted-text">(گزینه صحیح را انتخاب کنید)</span></div>
        <div class="options" id="option-list"></div>
        <button class="add-opt" id="add-option" type="button"><span class="feather-icon icon-plus"></span><span>افزودن گزینه</span></button>
      </div>
      <div class="question-page-actions">
        <button class="btn secondary" id="previous-question" type="button" ${activeQuestion === 0 ? "disabled" : ""}><span class="feather-icon icon-arrow-right"></span><span>سوال قبلی</span></button>
        <span>${fa(activeQuestion + 1)} از ${fa(questions.length)}</span>
        <button class="btn primary" id="next-question" type="button"><span>${activeQuestion === questions.length - 1 ? "اتمام سوالات" : "سوال بعدی"}</span><span class="feather-icon icon-arrow-left"></span></button>
      </div>
    </div>`;

  $("#question-prompt").oninput = event => {
    question.prompt = event.target.value;
    renderQuestionTabs();
  };
  $("#question-type").onchange = event => {
    question.type = event.target.value;
    renderQuestions();
  };
  $("#question-score").oninput = event => question.score = Number(event.target.value) || 0;
  $("#duplicate-question").onclick = () => {
    questions.splice(activeQuestion + 1, 0, JSON.parse(JSON.stringify(question)));
    activeQuestion++;
    renderQuestions();
    notify("سوال تکثیر شد.");
  };
  $("#delete-question").onclick = () => {
    if (questions.length === 1) return notify("حداقل یک سوال باید در آزمون باشد.");
    questions.splice(activeQuestion, 1);
    activeQuestion = Math.max(0, activeQuestion - 1);
    renderQuestions();
  };
  $("#previous-question").onclick = () => {
    if (activeQuestion > 0) { activeQuestion--; renderQuestions(); }
  };
  $("#next-question").onclick = () => {
    if (activeQuestion < questions.length - 1) { activeQuestion++; renderQuestions(); }
    else setStep(3);
  };
  renderOptions();
  setTimeout(() => $("#question-prompt").focus(), 0);
}

function renderOptions() {
  const question = questions[activeQuestion];
  const list = $("#option-list");
  if (!list) return;
  list.innerHTML = question.options.map((option, index) => `
    <label class="option">
      <input class="radio" type="radio" name="correct-option" ${question.correct === index ? "checked" : ""} data-option-radio="${index}" />
      <input class="opt-input" value="${escapeAttr(option)}" placeholder="گزینه ${fa(index + 1)}" data-option-input="${index}" />
      <button class="remove" type="button" aria-label="حذف گزینه" data-option-remove="${index}"><span class="feather-icon icon-x"></span></button>
    </label>`).join("");
  $$("[data-option-input]").forEach(input => input.oninput = () => question.options[Number(input.dataset.optionInput)] = input.value);
  $$("[data-option-radio]").forEach(radio => radio.onchange = () => question.correct = Number(radio.dataset.optionRadio));
  $$("[data-option-remove]").forEach(button => button.onclick = () => {
    if (question.options.length <= 2) return notify("حداقل دو گزینه لازم است.");
    const index = Number(button.dataset.optionRemove);
    question.options.splice(index, 1);
    question.correct = Math.min(question.correct, question.options.length - 1);
    renderOptions();
  });
  $("#add-option").onclick = () => {
    question.options.push("");
    renderOptions();
    document.querySelector(`[data-option-input="${question.options.length - 1}"]`).focus();
  };
}

function renderReview() {
  const duration = Number($("#duration").value) || 0;
  const total = questions.reduce((sum, question) => sum + question.score, 0);
  $("#review-title").textContent = $("#title").value.trim() || "تعیین نشده";
  $("#review-count").textContent = `${fa(questions.length)} سوال`;
  $("#review-total").textContent = `${fa(total)} نمره`;
  $("#review-time").textContent = `${fa(duration)} دقیقه`;
  $("#review-questions").innerHTML = questions.map((question, index) => `
    <button type="button" class="review-question" data-review-index="${index}">
      <span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt.trim() || "متن سوال وارد نشده")}</b>
      <small>${question.type === "choice" ? "چندگزینه‌ای" : "پاسخ کوتاه"} · ${fa(question.score)} نمره</small>
    </button>`).join("");
  $$("[data-review-index]").forEach(button => button.onclick = () => {
    activeQuestion = Number(button.dataset.reviewIndex);
    setStep(2);
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]));
}
function escapeAttr(value) { return escapeHtml(value); }

function encodePayload(payload) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
}
function decodePayload(payload) {
  return JSON.parse(decodeURIComponent(escape(atob(payload))));
}

function getExams() {
  try { return JSON.parse(localStorage.getItem(EXAMS_KEY) || "{}"); } catch { return {}; }
}
function saveExam(exam) {
  const exams = getExams();
  exams[exam.id] = exam;
  localStorage.setItem(EXAMS_KEY, JSON.stringify(exams));
  localStorage.setItem("km-last-exam", exam.id);
}

function makeExam() {
  if (examCreating) return;
  examCreating = true;
  const title = $("#title").value.trim() || "آزمون بدون عنوان";
  const selectedStartAt = getStartAtValue();
  const startAt = selectedStartAt === null ? "" : selectedStartAt;
  const thresholdValue = $("#pass-threshold").value.trim();
  const passThreshold = Number($("#pass-threshold").value);
  const choiceCount = questions.filter(question => question.type === "choice").length;
  if (!$("#score-enabled").checked && (!thresholdValue || !Number.isInteger(passThreshold) || passThreshold < 0 || passThreshold > choiceCount)) {
    $("#pass-threshold").focus();
    examCreating = false;
    return notify(`حدنصاب باید بین صفر تا ${fa(choiceCount)} پاسخ صحیح باشد.`);
  }
  const exam = {
    id: `exam-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    subject: $("#subject").value.trim(),
    grade: $("#grade").value.trim(),
    duration: Number($("#duration").value) || 30,
    startAt,
    description: $("#description").value.trim(),
    showScore: $("#show-score").checked,
    showAnswers: $("#show-answers").checked,
    scoreEnabled: $("#score-enabled").checked,
    passThreshold: $("#score-enabled").checked ? null : passThreshold,
    timeLimit: $("#time-limit").checked,
    questions: JSON.parse(JSON.stringify(questions)),
    createdAt: new Date().toISOString(),
  };
  saveExam(exam);
  renderReview();
  const url = `${location.href.split("#")[0]}#exam=${encodePayload(exam)}`;
  $("#next").dataset.shareUrl = url;
  navigator.clipboard?.writeText(url).catch(() => {});
  notify("آزمون ساخته شد و لینک آن کپی شد.");
  showShareDialog(exam, url);
  setTimeout(() => { examCreating = false; }, 500);
}

function showShareDialog(exam, url) {
  const dialog = document.createElement("dialog");
  dialog.className = "share-dialog";
  dialog.innerHTML = `
    <div class="dialog-card">
      <h2>آزمون آماده است</h2>
      <p>لینک آزمون را در گروه آموزشی ارسال کنید.</p>
      <input class="input share-url" readonly value="${escapeAttr(url)}" />
      <div class="share-actions">
        <button type="button" class="btn secondary share-copy">کپی لینک</button>
        <button type="button" class="btn primary share-dashboard">لیست دانش‌آموزان</button>
        <button type="button" class="btn secondary share-close">بستن</button>
      </div>
    </div>`;
  document.body.append(dialog);
  dialog.querySelector(".share-copy").onclick = async () => {
    await navigator.clipboard?.writeText(url).catch(() => {});
    notify("لینک کپی شد.");
  };
  dialog.querySelector(".share-dashboard").onclick = () => { dialog.close(); openDashboard(exam.id); };
  dialog.querySelector(".share-close").onclick = () => dialog.close();
  dialog.showModal();
  dialog.addEventListener("close", () => dialog.remove());
  dialog.querySelector(".share-url").select();
}

function getSubmissions(examId) {
  try {
    const all = JSON.parse(localStorage.getItem(SUBMISSIONS_KEY) || "{}");
    return all[examId] || [];
  } catch { return []; }
}
function saveSubmission(examId, submission) {
  const all = JSON.parse(localStorage.getItem(SUBMISSIONS_KEY) || "{}");
  all[examId] = all[examId] || [];
  all[examId] = all[examId].filter(item => item.id !== submission.id);
  all[examId].push(submission);
  localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(all));
}

function parsePersianStart(value) {
  if (!value) return null;
  const match = value.replace(/[۰-۹]/g, digit => "۰۱۲۳۴۵۶۷۸۹".indexOf(digit).toString()).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const jy = Number(match[1]), jm = Number(match[2]), jd = Number(match[3]);
  const hour = Number(match[4]), minute = Number(match[5]);
  if (hour > 23 || minute > 59) return null;
  const date = persianDateToGregorian(jy, jm, jd);
  if (!date) return null;
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function getPassStatus(exam, submission) {
  if (exam.scoreEnabled || !Number.isInteger(exam.passThreshold)) return null;
  return submission.correctCount >= exam.passThreshold;
}

function parseHash(hash = location.hash) {
  const value = hash.startsWith("#") ? hash.slice(1) : hash;
  return new URLSearchParams(value.replace(/\+/g, "%2B"));
}

function openExamFromLink() {
  const link = $("#exam-link").value.trim();
  if (!link) return notify("لینک آزمون را وارد کنید.");
  try {
    const url = new URL(link, location.href);
    const payload = parseHash(url.hash).get("exam");
    if (!payload) return notify("لینک آزمون معتبر نیست.");
    const exam = decodePayload(payload);
    if (!exam || !Array.isArray(exam.questions) || exam.questions.length === 0) {
      return notify("لینک آزمون معتبر نیست.");
    }
    const targetHash = `#exam=${payload}`;
    if (location.hash === targetHash) route();
    else location.hash = targetHash;
  } catch {
    notify("لینک آزمون معتبر نیست.");
  }
}

function openStudent(exam) {
  $("main:not(.route-main)")?.setAttribute("hidden", "");
  const builder = $("main:not(#student-app):not(#dashboard-app)");
  if (builder) builder.hidden = true;
  const student = $("#student-app");
  const dashboard = $("#dashboard-app");
  dashboard.hidden = true;
  student.hidden = false;
  student.className = "route-main";
  studentAnswers = exam.questions.map(() => "");
  studentStartedAt = Date.now();
  const profile = getProfile();
  const profileName = profile?.role === "student"
    ? [profile.firstName, profile.familyName].filter(Boolean).join(" ")
    : "";
  let remaining = exam.timeLimit ? exam.duration * 60 : null;

  const scheduledTime = parsePersianStart(exam.startAt);
  if (scheduledTime && Date.now() < scheduledTime) {
    student.hidden = false;
    student.className = "route-main";
    student.innerHTML = `
      <div class="student-shell">
        <section class="card waiting-card">
          <span class="feather-icon icon-clock"></span>
          <h1>آزمون هنوز شروع نشده است</h1>
          <p>زمان شروع: ${escapeHtml(exam.startAt)}</p>
          <b id="start-countdown"></b>
        </section>
      </div>`;
    const countdown = setInterval(() => {
      const diff = scheduledTime - Date.now();
      if (diff <= 0) { clearInterval(countdown); location.reload(); return; }
      const hours = Math.floor(diff / 3600000);
      const minutes = Math.floor((diff % 3600000) / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      $("#start-countdown").textContent = `مانده تا شروع: ${fa(hours)}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    }, 1000);
    return;
  }

  student.innerHTML = `
    <div class="student-shell">
      <section class="card student-card">
        <div class="student-head"><div><span>آزمون</span><h1>${escapeHtml(exam.title)}</h1><p>${escapeHtml(exam.subject || "بدون درس")} · ${escapeHtml(exam.grade || "بدون پایه")}</p></div><div class="student-time" id="student-time">${remaining ? `${fa(Math.ceil(remaining / 60))}:۰۰` : "بدون زمان"}</div></div>
        <label class="student-name">نام و نام خانوادگی<input id="student-name" autocomplete="name" value="${escapeAttr(profileName)}" placeholder="نام خود را وارد کنید" /></label>
        <div class="student-questions">
          ${exam.questions.map((question, index) => `
            <article class="student-question">
              <div class="student-q-head"><span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt)}</b><small>${fa(question.score)} نمره</small></div>
              ${question.type === "choice" ? question.options.map((option, optionIndex) => `
                <label class="student-option"><input type="radio" name="answer-${index}" value="${optionIndex}" /><span>${escapeHtml(option)}</span></label>`).join("") : `
                <textarea class="textarea short-answer" placeholder="پاسخ خود را بنویسید" data-short-answer="${index}"></textarea>`}
            </article>`).join("")}
        </div>
        <div class="student-actions"><span>حریم خصوصی: اطلاعات فقط برای این آزمون استفاده می‌شود.</span><button type="button" class="btn primary" id="submit-exam">ثبت و پایان آزمون</button></div>
      </section>
    </div>`;

  if (remaining) {
    studentTimer = setInterval(() => {
      remaining--;
      const minutes = Math.max(0, Math.floor(remaining / 60));
      const seconds = Math.max(0, remaining % 60);
      $("#student-time").textContent = `${fa(minutes)}:${String(seconds).padStart(2, "0").toLocaleString("fa-IR")}`;
      if (remaining <= 0) { clearInterval(studentTimer); submitStudentExam(exam, true); }
    }, 1000);
  }
  $("#submit-exam").onclick = () => submitStudentExam(exam, false);
}

function submitStudentExam(exam, timedOut) {
  const typedName = $("#student-name")?.value.trim();
  const profile = getProfile();
  const profileName = profile?.role === "student"
    ? [profile.firstName, profile.familyName].filter(Boolean).join(" ")
    : "";
  const name = typedName || profileName;
  const answers = exam.questions.map((question, index) => {
    if (question.type === "choice") {
      const checked = document.querySelector(`input[name="answer-${index}"]:checked`);
      return checked ? Number(checked.value) : null;
    }
    return document.querySelector(`[data-short-answer="${index}"]`)?.value.trim() || "";
  });
  let correctCount = 0;
  let score = 0;
  let total = exam.questions.reduce((sum, question) => sum + (exam.scoreEnabled ? question.score : 0), 0);
  exam.questions.forEach((question, index) => {
    if (question.type === "choice" && answers[index] === question.correct) {
      correctCount++;
      if (exam.scoreEnabled) score += question.score;
    }
  });
  const submission = {
    id: `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: name || "دانش‌آموز ناشناس",
    answers,
    correctCount,
    score,
    total,
    passed: getPassStatus(exam, { correctCount }),
    elapsedSeconds: Math.max(1, Math.floor((Date.now() - studentStartedAt) / 1000)),
    submittedAt: new Date().toISOString(),
    timedOut,
  };
  clearInterval(studentTimer);
  saveSubmission(exam.id, submission);

  const student = $("#student-app");
  const passStatus = getPassStatus(exam, submission);
  const answerDetails = exam.showAnswers ? exam.questions.map((question, index) => {
    if (question.type === "short") return `<div class="result-row"><span>${fa(index + 1)}</span><b>پاسخ کوتاه</b><small>${escapeHtml(answers[index] || "پاسخ داده نشده")}</small></div>`;
    const correct = answers[index] === question.correct;
    return `<div class="result-row ${correct ? "correct" : "wrong"}"><span>${fa(index + 1)}</span><b>${correct ? "پاسخ صحیح" : "پاسخ نادرست"}</b><small>${escapeHtml(question.options[answers[index]] ?? "پاسخ داده نشده")}</small></div>`;
  }).join("") : "";

  student.innerHTML = `
    <div class="student-shell">
      <section class="card result-card">
        <div class="result-success"><span class="feather-icon icon-check-circle"></span><h1>پاسخ‌ها ثبت شد</h1><p>${escapeHtml(submission.name)}</p></div>
        ${exam.showScore ? `<div class="result-score">${exam.scoreEnabled ? `<strong>${fa(score)} از ${fa(total)}</strong><small>نمره</small>` : `<strong>${fa(correctCount)} از ${fa(exam.questions.filter(question => question.type === "choice").length)}</strong><small>پاسخ صحیح</small>${passStatus === null ? "" : `<small class="pass-status ${passStatus ? "passed" : "failed"}">${passStatus ? "قبول شدید" : "مردود شدید"}</small>`}`}</div>` : `<div class="result-private">نتیجه برای شما قابل نمایش نیست.</div>`}
        ${answerDetails}
        <button type="button" class="btn primary" id="copy-submission"><span class="feather-icon icon-copy"></span><span>کپی لینک ارسال پاسخ به معلم</span></button>
      </section>
    </div>`;
  $("#copy-submission").onclick = async () => {
    const payload = encodePayload({ exam, submission });
    const url = `${location.href.split("#")[0]}#submission=${payload}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    notify("لینک پاسخ کپی شد. آن را برای معلم ارسال کنید.");
  };
}

function openDashboard(examId) {
  const builder = $("main:not(#student-app):not(#dashboard-app)");
  if (builder) builder.hidden = true;
  $("#student-app").hidden = true;
  const dashboard = $("#dashboard-app");
  dashboard.hidden = false;
  dashboard.className = "route-main";
  const exams = getExams();
  const exam = exams[examId] || Object.values(exams).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))[0];
  if (!exam) {
    dashboard.innerHTML = `<section class="card route-card"><h1>داشبورد نتایج</h1><p>هنوز آزمونی ساخته نشده است.</p><button type="button" class="btn primary" id="back-builder"><span class="feather-icon icon-arrow-right"></span><span>بازگشت به سازنده</span></button></section>`;
    $("#back-builder").onclick = closeRoutes;
    return;
  }
  const submissions = getSubmissions(exam.id);
  dashboard.innerHTML = `
    <div class="dashboard-shell">
      <section class="card dashboard-head">
        <div><span>داشبورد</span><h1>${escapeHtml(exam.title)}</h1><p>${fa(submissions.length)} دانش‌آموز وارد شده‌اند</p></div>
        <div class="dashboard-actions">
          <button type="button" class="btn secondary" id="import-submission"><span class="feather-icon icon-upload"></span><span>دریافت لینک پاسخ</span></button>
          <button type="button" class="btn secondary" id="copy-exam-link"><span class="feather-icon icon-link"></span><span>کپی لینک آزمون</span></button>
          <button type="button" class="btn secondary" id="exit-dashboard"><span class="feather-icon icon-arrow-right"></span><span>برگشت</span></button>
        </div>
      </section>
      <section class="card dashboard-table">
        <h2>دانش‌آموزان</h2>
        ${submissions.length ? `<div class="submission-list">${submissions.map((submission, index) => `
          <article class="submission-row" data-submission-index="${index}">
            <div><span class="submission-avatar"><span class="feather-icon icon-user"></span></span><div><b>${escapeHtml(submission.name)}</b><small>${submission.timedOut ? "پایان زمان" : "ثبت شده"} · ${new Date(submission.submittedAt).toLocaleString("fa-IR")}</small></div></div>
            <strong>${fa(submission.correctCount)} از ${fa(exam.questions.filter(question => question.type === "choice").length)} پاسخ صحیح</strong>
            ${exam.scoreEnabled ? `<strong>${fa(submission.score)} نمره</strong>` : `<strong class="pass-status ${getPassStatus(exam, submission) === true ? "passed" : getPassStatus(exam, submission) === false ? "failed" : ""}">${getPassStatus(exam, submission) === null ? "—" : getPassStatus(exam, submission) ? "قبول" : "مردود"}</strong>`}
            <button type="button" class="details-button" data-details-index="${index}">جزئیات <span class="feather-icon icon-chevron-left"></span></button>
          </article>`).join("")}</div>` : `<div class="empty-state"><span class="feather-icon icon-inbox"></span><p>هنوز پاسخ دانش‌آموزی ثبت نشده است.</p></div>`}
      </section>
    </div>`;
  $("#copy-exam-link").onclick = async () => {
    const url = `${location.href.split("#")[0]}#exam=${encodePayload(exam)}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    notify("لینک آزمون کپی شد.");
  };
  $("#exit-dashboard").onclick = closeRoutes;
  $("#import-submission").onclick = () => {
    const value = prompt("لینک پاسخ دانش‌آموز را وارد کنید:");
    if (!value) return;
    try {
      const hash = value.includes("#") ? value.split("#")[1] : value;
      const payload = new URLSearchParams(hash).get("submission");
      const packet = decodePayload(payload);
      if (packet.exam.id !== exam.id) return notify("این پاسخ متعلق به آزمون دیگری است.");
      saveSubmission(exam.id, packet.submission);
      notify("پاسخ دانش‌آموز دریافت شد.");
      openDashboard(exam.id);
    } catch { notify("لینک پاسخ معتبر نیست."); }
  };
  $$("[data-details-index]").forEach(button => button.onclick = () => showSubmissionDetails(exam, submissions[Number(button.dataset.detailsIndex)]));
}

function showSubmissionDetails(exam, submission) {
  const dialog = document.createElement("dialog");
  dialog.className = "share-dialog";
  dialog.innerHTML = `
    <div class="dialog-card">
      <h2>جزئیات پاسخ ${escapeHtml(submission.name)}</h2>
      <p>زمان پاسخ: ${Math.floor(submission.elapsedSeconds / 60)} دقیقه و ${submission.elapsedSeconds % 60} ثانیه</p>
      <div class="details-list">${exam.questions.map((question, index) => {
        const answer = submission.answers[index];
        if (question.type === "choice") {
          const correct = answer === question.correct;
          return `<div class="details-row ${correct ? "correct" : "wrong"}"><span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt)}</b><small>پاسخ دانش‌آموز: ${escapeHtml(question.options[answer] ?? "پاسخ داده نشده")}<br>پاسخ صحیح: ${escapeHtml(question.options[question.correct])}</small></div>`;
        }
        return `<div class="details-row"><span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt)}</b><small>پاسخ: ${escapeHtml(answer || "پاسخ داده نشده")}</small></div>`;
      }).join("")}</div>
      <button type="button" class="btn primary details-close"><span class="feather-icon icon-x"></span><span>بستن</span></button>
    </div>`;
  document.body.append(dialog);
  dialog.querySelector(".details-close").onclick = () => dialog.close();
  dialog.showModal();
  dialog.addEventListener("close", () => dialog.remove());
}

function closeRoutes() {
  location.hash = "";
  const profile = getProfile();
  if (!profile) {
    showWelcome();
  } else {
    enterApp(profile);
  }
}

function route() {
  const params = parseHash();
  if (params.has("submission")) {
    try {
      const packet = decodePayload(params.get("submission"));
      saveSubmission(packet.exam.id, packet.submission);
      openDashboard(packet.exam.id);
      return;
    } catch { notify("لینک پاسخ معتبر نیست."); }
  }
  if (params.has("exam")) {
    try { openStudent(decodePayload(params.get("exam"))); return; } catch { notify("لینک آزمون معتبر نیست."); }
  }
  if (params.has("dashboard")) { openDashboard(params.get("dashboard")); return; }
  closeRoutes();
}

$("#add-question").onclick = () => {
  questions.push({ prompt: "", type: "choice", score: 1, options: ["", ""], correct: 0 });
  activeQuestion = questions.length - 1;
  renderQuestions();
};
$$("[data-step-button]").forEach(button => button.onclick = () => setStep(Number(button.dataset.stepButton)));
$$("[data-dock-step]").forEach(button => button.onclick = () => setStep(Number(button.dataset.dockStep)));
$("#back").onclick = () => setStep(currentStep - 1);
$("#back-to-info").onclick = () => setStep(1);
$("#next").onclick = () => {
  if (currentStep < 3) return setStep(currentStep + 1);
  makeExam();
};
$("#draft").onclick = () => notify("پیش‌نویس آزمون ذخیره شد.");
$("#duration").oninput = renderReview;
$("#score-enabled").onchange = updateGradingSettings;
$("#pass-threshold").oninput = event => event.currentTarget.dataset.customized = "true";
$("#join-exam").onclick = openExamFromLink;
$("#exam-link").onkeydown = event => {
  if (event.key === "Enter") openExamFromLink();
};
$("#open-dashboard").onclick = () => openDashboard(localStorage.getItem("km-last-exam"));
$("#exit-role").onclick = () => {
  localStorage.removeItem("km-profile");
  selectedRole = "";
  location.hash = "";
  showWelcome();
};

initializeStartSelectors();
window.addEventListener("hashchange", route);
renderQuestions();
const initialProfile = getProfile();
applyProfile(initialProfile);
if (!initialProfile) showWelcome();
else if (!location.hash) enterApp(initialProfile);
else route();
