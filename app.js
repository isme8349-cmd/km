"use strict";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const API = "api.php";

/* ---------- helpers ---------- */

function openDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute("open", "");
  }
}

function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

function fa(value) {
  return Number(value || 0).toLocaleString("fa-IR");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[character]));
}

function notify(text) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
}

const persianDateFormatter = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
  year: "numeric", month: "numeric", day: "numeric"
});

function getPersianDateParts(date) {
  return Object.fromEntries(
    persianDateFormatter.formatToParts(date)
      .filter(part => ["year", "month", "day"].includes(part.type))
      .map(part => [part.type, Number(part.value)])
  );
}

function persianDateToGregorian(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const monthOffset = month <= 6 ? (month - 1) * 31 : 186 + (month - 7) * 30;
  const approximateDate = new Date(year + 621, 2, 20 + monthOffset + day - 1, 12);
  for (let offset = -3; offset <= 3; offset++) {
    const date = new Date(approximateDate);
    date.setDate(date.getDate() + offset);
    const parts = getPersianDateParts(date);
    if (parts.year === year && parts.month === month && parts.day === day) return date;
  }
  return null;
}

function toEnglishDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function formatPersianDateTime(timestamp) {
  if (!Number.isFinite(timestamp)) return "";
  const date = new Date(timestamp);
  const parts = getPersianDateParts(date);
  const pad = value => String(value).padStart(2, "0");
  return `${parts.year}/${pad(parts.month)}/${pad(parts.day)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Persian start date (selects) + manual hour/minute -> timestamp in ms (or null). */
function parseStartInput(year, month, day, hourText, minuteText) {
  const hourRaw = toEnglishDigits(hourText).trim();
  const minuteRaw = toEnglishDigits(minuteText).trim();
  const hasDate = Boolean(year && month && day);
  if (!hasDate && !hourRaw && !minuteRaw) return { ok: true, value: null };
  if (!hasDate) return { ok: false, error: "سال، ماه و روز شروع آزمون را انتخاب کنید." };
  if (!hourRaw) return { ok: false, error: "ساعت شروع آزمون را وارد کنید (۰ تا ۲۳)." };
  if (!minuteRaw) return { ok: false, error: "دقیقه شروع آزمون را وارد کنید (۰ تا ۵۹)." };
  if (!/^\d{1,2}$/.test(hourRaw) || !/^\d{1,2}$/.test(minuteRaw)) {
    return { ok: false, error: "ساعت و دقیقه را به عدد وارد کنید؛ مثلاً ساعت ۱۸ و دقیقه ۳۰." };
  }
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (hour > 23) return { ok: false, error: "ساعت باید بین ۰ تا ۲۳ باشد." };
  if (minute > 59) return { ok: false, error: "دقیقه باید بین ۰ تا ۵۹ باشد." };
  const date = persianDateToGregorian(Number(year), Number(month), Number(day));
  if (!date) return { ok: false, error: "تاریخ شروع معتبر نیست." };
  date.setHours(hour, minute, 0, 0);
  return { ok: true, value: date.getTime() };
}

function fillSelect(select, placeholder, options) {
  if (!select) return;
  select.innerHTML = `<option value="">${placeholder}</option>` + options
    .map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
}

function updateStartDayOptions(selectedDay = "") {
  const year = Number($("#start-year")?.value);
  const month = Number($("#start-month")?.value);
  const daySelect = $("#start-day");
  if (!daySelect) return;
  if (!year || !month) {
    fillSelect(daySelect, "روز", []);
    daySelect.disabled = true;
    return;
  }
  const dayCount = month <= 6 ? 31 : month <= 11 ? 30 : (persianDateToGregorian(year, 12, 30) ? 30 : 29);
  fillSelect(daySelect, "روز", Array.from({ length: dayCount }, (_, index) => [index + 1, fa(index + 1)]));
  daySelect.value = String(selectedDay || "");
  daySelect.disabled = false;
}

function initializeStartSelectors(value = null) {
  const currentYear = getPersianDateParts(new Date()).year;
  const yearSelect = $("#start-year");
  const monthSelect = $("#start-month");
  const daySelect = $("#start-day");
  if (!yearSelect || !monthSelect || !daySelect) return;
  fillSelect(yearSelect, "سال", Array.from({ length: 11 }, (_, index) => {
    const year = currentYear + index;
    return [year, fa(year)];
  }));
  fillSelect(monthSelect, "ماه", [
    [1, "فروردین"], [2, "اردیبهشت"], [3, "خرداد"], [4, "تیر"], [5, "مرداد"], [6, "شهریور"],
    [7, "مهر"], [8, "آبان"], [9, "آذر"], [10, "دی"], [11, "بهمن"], [12, "اسفند"]
  ]);
  if (Number.isFinite(value)) {
    const date = new Date(value);
    const parts = getPersianDateParts(date);
    yearSelect.value = String(parts.year);
    monthSelect.disabled = false;
    monthSelect.value = String(parts.month);
    updateStartDayOptions(parts.day);
    $("#start-hour").value = toEnglishDigits(String(date.getHours()).padStart(2, "0"));
    $("#start-minute").value = toEnglishDigits(String(date.getMinutes()).padStart(2, "0"));
  } else {
    updateStartDayOptions();
  }
  yearSelect.onchange = () => {
    monthSelect.disabled = !yearSelect.value;
    if (!yearSelect.value) monthSelect.value = "";
    updateStartDayOptions();
  };
  monthSelect.onchange = () => updateStartDayOptions();
}

function durationToMinutes(raw) {
  const text = toEnglishDigits(raw).trim();
  if (!text) return null;
  if (!/^\d{1,6}$/.test(text)) return NaN;
  const minutes = Number(text);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return NaN;
  return minutes;
}

/* ---------- api ---------- */

async function apiRequest(action, options = {}) {
  const { method = "GET", query = {}, body } = options;
  const params = new URLSearchParams({ action, ...query });
  const init = { method, headers: { Accept: "application/json" } };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${API}?${params}`, init);
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) {
    const error = new Error(data?.error || "خطا در ارتباط با سرور");
    error.code = data?.code || "error";
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

/* ---------- theme ---------- */

const THEME_KEY = "km-theme";

function applyStoredTheme() {
  try {
    let theme = localStorage.getItem(THEME_KEY);
    if (theme === null) {
      const legacy = localStorage.getItem("exam-theme");
      if (legacy) {
        theme = legacy;
        localStorage.setItem(THEME_KEY, legacy);
        localStorage.removeItem("exam-theme");
      }
    }
    if (theme === "dark") document.documentElement.dataset.theme = "dark";
  } catch {}
}

function setupTheme() {
  applyStoredTheme();
  $$("#theme-toggle").forEach(button => {
    const renderIcon = () => {
      const isDark = document.documentElement.dataset.theme === "dark";
      button.innerHTML = `<span class="feather-icon ${isDark ? "icon-sun" : "icon-moon"}"></span>`;
      button.setAttribute("aria-label", isDark ? "حالت روشن" : "حالت تیره");
      button.title = isDark ? "حالت روشن" : "حالت تیره";
      button.setAttribute("aria-pressed", String(isDark));
    };
    renderIcon();
    button.onclick = () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      if (next === "dark") document.documentElement.dataset.theme = "dark";
      else delete document.documentElement.dataset.theme;
      try { localStorage.setItem(THEME_KEY, next); } catch {}
      renderIcon();
    };
  });
}

/* ---------- profile ---------- */

function getProfile() {
  try { return JSON.parse(localStorage.getItem("km-profile") || "null"); } catch { return null; }
}

function requireTeacher() {
  const profile = getProfile();
  if (!profile || profile.role !== "teacher") {
    location.replace("index.html");
    return false;
  }
  return true;
}

function setupExitRole() {
  $$("#exit-role").forEach(button => {
    button.onclick = event => {
      if (window.studentExamInProgress && !window.confirm("آزمون در حال انجام است. با خروج، پاسخ‌های فعلی از بین می‌رود. خارج می‌شوید؟")) {
        event.preventDefault();
        return;
      }
      localStorage.removeItem("km-profile");
      if (button.tagName === "A") location.href = "index.html";
      else location.href = "index.html";
    };
  });
}

function renderProfileBadge() {
  const profile = getProfile();
  const name = profile?.role === "student"
    ? [profile.firstName, profile.familyName].filter(Boolean).join(" ")
    : profile?.firstName || "";
  const label = $("#profile-name");
  const avatar = $("#profile-avatar");
  if (label) label.textContent = name || (profile?.role === "teacher" ? "معلم" : "دانش‌آموز");
  if (avatar) avatar.innerHTML = '<span class="feather-icon icon-user"></span>';
}

/* ---------- draft (teacher wizard) ---------- */

function createDraft() {
  return {
    title: "", duration: 30, startAt: null, description: "",
    questions: [{ prompt: "", type: "choice", options: ["", ""], correct: 0 }]
  };
}

let draft = null;

async function loadDraft() {
  if (new URLSearchParams(location.search).has("new")) {
    draft = createDraft();
    await apiRequest("draft", { method: "POST", body: { draft } }).catch(() => {});
    history.replaceState(null, "", location.pathname);
    return draft;
  }
  try {
    const data = await apiRequest("draft");
    draft = (data?.draft && Array.isArray(data.draft.questions) && data.draft.questions.length)
      ? data.draft
      : createDraft();
  } catch {
    draft = createDraft();
  }
  return draft;
}

let draftSaveTimer;
let draftSaveChain = Promise.resolve();

function saveDraft() {
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(() => {
    const snapshot = JSON.parse(JSON.stringify(draft));
    draftSaveChain = draftSaveChain.catch(() => {}).then(() =>
      apiRequest("draft", { method: "POST", body: { draft: snapshot } })
    ).catch(error => console.warn("ذخیره پیش‌نویس ناموفق بود:", error));
  }, 300);
}

async function flushDraft() {
  clearTimeout(draftSaveTimer);
  if (!draft) return;
  const snapshot = JSON.parse(JSON.stringify(draft));
  draftSaveChain = draftSaveChain.catch(() => {}).then(() =>
    apiRequest("draft", { method: "POST", body: { draft: snapshot } })
  ).catch(error => console.warn("ذخیره پیش‌نویس ناموفق بود:", error));
  await draftSaveChain;
  draftSaveTimer = undefined;
}

function numberKeysOnly(value) {
  return /^[0-9۰-۹٠-٩\s:/.\-]*$/.test(String(value || ""));
}

/** Keep the inputs of a page in sync with the shared draft before the next page opens. */
function attachDraftSync() {
  if (!draft || attachDraftSync.bound) return;
  attachDraftSync.bound = true;
  const collectInfo = () => {
    if (document.body.dataset.page !== "teacher-info") return;
    const durationInput = $("#duration");
    if (durationInput) {
      const minutes = durationToMinutes(durationInput.value);
      if (Number.isFinite(minutes)) draft.duration = minutes;
    }
    const startYear = $("#start-year");
    if (startYear) {
      const parsed = parseStartInput(startYear.value, $("#start-month")?.value, $("#start-day")?.value, $("#start-hour")?.value, $("#start-minute")?.value);
      if (parsed.ok) draft.startAt = parsed.value;
    }
    const title = $("#title");
    if (title) draft.title = title.value;
    const description = $("#description");
    if (description) draft.description = description.value;
    const questionsTitle = $("#questions-title");
    if (questionsTitle && draft.title) questionsTitle.textContent = draft.title;
  };
  collectInfo();
  const selfHandled = new Set(["next-questions", "next-settings", "publish-exam"]);
  $$(".wizard-progress a, .top-actions a, .page-actions a, #new-exam").forEach(link => {
    if (selfHandled.has(link.id)) return;
    link.addEventListener("click", async event => {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      const href = link.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      if (link.id === "new-exam" && !window.confirm("آزمون جدید ساخته شود؟ پیش‌نویس فعلی جای خودش ذخیره می‌ماند.")) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      collectInfo();
      if (draftSaveTimer) await flushDraft();
      location.href = href;
    });
  });
  window.addEventListener("pagehide", () => {
    collectInfo();
    if (draftSaveTimer) flushDraft();
  });
}

/* ---------- welcome ---------- */

let selectedRole = "";

function initWelcome() {
  const profile = getProfile();
  if (profile?.role === "teacher") { location.replace("teacher-info.html"); return; }
  if (profile?.role === "student") { location.replace("student.html"); return; }

  const continueButton = $("#welcome-continue");
  const syncRole = () => {
    const role = $('.role-card input:checked')?.value || "";
    selectedRole = role;
    $(".welcome-fields").classList.toggle("teacher-mode", role === "teacher");
    continueButton.disabled = !role;
  };
  $(".role-grid").addEventListener("change", syncRole);
  syncRole();

  continueButton.onclick = () => {
    const role = selectedRole;
    if (!role) return;
    const firstName = $("#profile-first-name").value.trim();
    const familyName = role === "student" ? $("#profile-family-name").value.trim() : "";
    if (!/[A-Za-z\u0600-\u06FF]/.test(firstName)) {
      $("#profile-first-name").focus();
      return notify("نام خود را وارد کنید.");
    }
    localStorage.setItem("km-profile", JSON.stringify({ role, firstName, familyName }));
    location.href = role === "teacher" ? "teacher-info.html" : "student.html";
  };
}

/* ---------- teacher: info ---------- */

async function initTeacherInfo() {
  if (!requireTeacher()) return;
  await loadDraft();
  attachDraftSync();
  const title = $("#title");
  const duration = $("#duration");
  const startYear = $("#start-year");
  const startMonth = $("#start-month");
  const startDay = $("#start-day");
  const startHour = $("#start-hour");
  const startMinute = $("#start-minute");
  const description = $("#description");

  if (duration) {
    duration.addEventListener("keydown", event => {
      const allowed = ["Backspace", "Delete", "Tab", "ArrowLeft", "ArrowRight", "Enter", "Home", "End"];
      if (allowed.includes(event.key) || event.ctrlKey || event.metaKey) return;
      if (!/^[0-9۰-۹٠-٩]$/.test(event.key)) event.preventDefault();
    });
    duration.addEventListener("input", () => {
      const cleaned = duration.value.replace(/[^0-9۰-۹٠-٩]/g, "");
      if (cleaned !== duration.value) duration.value = cleaned;
    });
  }

  title.value = draft.title || "";
  duration.value = draft.duration ? toEnglishDigits(draft.duration) : "";
  description.value = draft.description || "";
  initializeStartSelectors(draft.startAt);

  title.oninput = () => { draft.title = title.value; saveDraft(); };
  description.oninput = () => { draft.description = description.value; saveDraft(); };
  duration.onblur = () => {
    const minutes = durationToMinutes(duration.value);
    if (Number.isFinite(minutes)) {
      draft.duration = minutes;
      saveDraft();
      duration.value = toEnglishDigits(minutes);
    } else if (!numberKeysOnly(duration.value)) {
      duration.value = toEnglishDigits(draft.duration || 30);
    }
  };

  const syncStart = () => {
    const parsed = parseStartInput(startYear.value, startMonth.value, startDay.value, startHour.value, startMinute.value);
    if (parsed.ok) {
      draft.startAt = parsed.value;
      saveDraft();
    }
    return parsed;
  };
  [startYear, startMonth, startDay].forEach(select => select.onchange = () => {
    if (select.id === "start-year" || select.id === "start-month") updateStartDayOptions(startDay.value);
    syncStart();
  });
  [startHour, startMinute].forEach(input => {
    input.addEventListener("keydown", event => {
      const allowed = ["Backspace", "Delete", "Tab", "ArrowLeft", "ArrowRight", "Enter", "Home", "End"];
      if (allowed.includes(event.key) || event.ctrlKey || event.metaKey) return;
      if (!/^[0-9۰-۹٠-٩]$/.test(event.key)) event.preventDefault();
    });
    input.oninput = () => {
      const cleaned = input.value.replace(/[^0-9۰-۹٠-٩]/g, "");
      if (cleaned !== input.value) input.value = cleaned;
      syncStart();
    };
    input.onblur = () => {
      const value = toEnglishDigits(input.value).trim();
      if (/^\d{1,2}$/.test(value)) input.value = value.padStart(2, "0");
    };
  });

  const next = $("#next-questions");
  next.onclick = async event => {
    event.preventDefault();
    draft.title = title.value;
    draft.description = description.value;
    if (!draft.title.trim()) {
      title.focus();
      return notify("عنوان آزمون را وارد کنید.");
    }
    const minutes = durationToMinutes(duration.value);
    if (!Number.isFinite(minutes)) {
      duration.focus();
      return notify("مدت آزمون را به دقیقه وارد کنید (۱ تا ۱۴۴۰ دقیقه).");
    }
    draft.duration = minutes;
    const parsed = syncStart();
    if (!parsed.ok) {
      if (!startYear.value) startYear.focus();
      else if (!startMonth.value) startMonth.focus();
      else if (!startDay.value) startDay.focus();
      else if (!toEnglishDigits(startHour.value).trim()) startHour.focus();
      else startMinute.focus();
      return notify(parsed.error);
    }
    await flushDraft();
    location.href = "teacher-questions.html";
  };
}

/* ---------- teacher: questions ---------- */

let questionsActive = 0;

async function initTeacherQuestions() {
  if (!requireTeacher()) return;
  await loadDraft();
  attachDraftSync();
  const title = $("#questions-title");
  if (title) title.textContent = draft.title || "طراحی سوالات";

  $("#add-question").onclick = () => {
    draft.questions.push({ prompt: "", type: "choice", options: ["", ""], correct: 0 });
    questionsActive = draft.questions.length - 1;
    saveDraft();
    renderQuestionEditor();
  };
  $("#next-settings").onclick = event => {
    event.preventDefault();
    const problem = firstQuestionProblem();
    if (problem) {
      const index = problem.index;
      if (index !== questionsActive) {
        questionsActive = index;
        renderQuestionEditor();
      }
      const field = problem.field === "prompt" ? $("#question-prompt") : $(`[data-option-input="${problem.option ?? 0}"]`);
      field?.focus();
      return notify(problem.message);
    }
    flushDraft().then(() => location.href = "teacher-settings.html");
  };
  renderQuestionEditor();
}

function firstQuestionProblem() {
  for (let index = 0; index < draft.questions.length; index++) {
    const question = draft.questions[index];
    const number = fa(index + 1);
    if (!String(question.prompt || "").trim()) {
      return { index, field: "prompt", message: `متن سوال ${number} را وارد کنید.` };
    }
    if (question.type === "choice") {
      if (question.options.some(option => !String(option || "").trim())) {
        return { index, field: "option", message: `گزینه‌های سوال ${number} را کامل کنید.` };
      }
    }
  }
  return null;
}

function renderQuestionEditor() {
  const tabs = $("#question-tabs");
  tabs.innerHTML = draft.questions.map((question, index) => `
    <button class="question-tab ${index === questionsActive ? "active" : ""}" type="button" data-question="${index}">
      <span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt || "بدون متن")}</b>
    </button>`).join("");
  $$("[data-question]").forEach(tab => {
    tab.onclick = () => {
      questionsActive = Number(tab.dataset.question);
      renderQuestionEditor();
    };
  });

  const question = draft.questions[questionsActive];
  if (!question) return;
  $("#question-editor").innerHTML = `
    <div class="q-head"><div class="q-name"><span class="q-num">${fa(questionsActive + 1)}</span><span>ویرایش سوال</span></div>
      <div class="tools"><button class="tool" id="duplicate-question" type="button" title="تکثیر سوال" aria-label="تکثیر سوال"><span class="feather-icon icon-copy"></span></button><button class="tool" id="delete-question" type="button" title="حذف سوال" aria-label="حذف سوال"><span class="feather-icon icon-trash-2"></span></button></div></div>
    <div class="q-body">
      <div class="field"><label class="label" for="question-prompt">متن سوال</label><textarea class="textarea" id="question-prompt" placeholder="متن سوال را بنویسید">${escapeHtml(question.prompt)}</textarea></div>
      <div class="meta"><div class="field"><label class="label" for="question-type">نوع سوال</label><select class="select" id="question-type"><option value="choice" ${question.type === "choice" ? "selected" : ""}>چندگزینه‌ای</option><option value="short" ${question.type === "short" ? "selected" : ""}>پاسخ کوتاه</option></select></div></div>
      <div id="choice-editor" ${question.type === "short" ? "hidden" : ""}><div class="label">گزینه‌ها <span class="muted-text">(گزینه درست را از دایره کنار آن انتخاب کنید)</span></div><div class="options" id="option-list"></div><button class="add-opt" id="add-option" type="button"><span class="feather-icon icon-plus"></span><span>افزودن گزینه</span></button></div>
      <div class="question-page-actions"><button class="btn secondary" id="previous-question" type="button" ${questionsActive === 0 ? "disabled" : ""}><span class="feather-icon icon-arrow-right"></span><span>سوال قبلی</span></button><span>${fa(questionsActive + 1)} از ${fa(draft.questions.length)}</span><button class="btn primary" id="next-question" type="button"><span>${questionsActive === draft.questions.length - 1 ? "اتمام سوالات" : "سوال بعدی"}</span><span class="feather-icon icon-arrow-left"></span></button></div>
    </div>`;

  $("#question-prompt").oninput = event => {
    question.prompt = event.target.value;
    saveDraft();
    const tab = document.querySelector(`[data-question="${questionsActive}"] b`);
    if (tab) tab.textContent = question.prompt || "بدون متن";
  };
  $("#question-type").onchange = event => {
    question.type = event.target.value;
    if (question.type === "choice") {
      if (!Array.isArray(question.options) || question.options.length < 2) question.options = ["", ""];
      if (!Number.isInteger(question.correct) || question.correct >= question.options.length) question.correct = 0;
    }
    saveDraft();
    renderQuestionEditor();
  };
  $("#duplicate-question").onclick = () => {
    draft.questions.splice(questionsActive + 1, 0, JSON.parse(JSON.stringify(question)));
    questionsActive++;
    saveDraft();
    renderQuestionEditor();
  };
  $("#delete-question").onclick = () => {
    if (draft.questions.length === 1) return notify("حداقل یک سوال لازم است.");
    draft.questions.splice(questionsActive, 1);
    questionsActive = Math.max(0, Math.min(questionsActive, draft.questions.length - 1));
    saveDraft();
    renderQuestionEditor();
  };
  $("#previous-question").onclick = () => {
    if (questionsActive > 0) {
      questionsActive--;
      renderQuestionEditor();
    }
  };
  $("#next-question").onclick = async () => {
    if (questionsActive < draft.questions.length - 1) {
      questionsActive++;
      renderQuestionEditor();
    } else {
      const problem = firstQuestionProblem();
      if (problem) return notify(problem.message);
      await flushDraft();
      location.href = "teacher-settings.html";
    }
  };
  if (question.type === "choice") renderOptionEditor(question);
}

function renderOptionEditor(question) {
  const list = $("#option-list");
  if (!list) return;
  list.innerHTML = question.options.map((option, index) => `
    <label class="option"><input class="radio" type="radio" name="correct-option" ${question.correct === index ? "checked" : ""} data-option-radio="${index}" /><input class="opt-input" value="${escapeHtml(option)}" placeholder="گزینه ${fa(index + 1)}" data-option-input="${index}" /><button class="remove" type="button" data-option-remove="${index}" aria-label="حذف گزینه"><span class="feather-icon icon-x"></span></button></label>
  `).join("");
  $$("[data-option-input]").forEach(input => {
    input.oninput = () => {
      question.options[Number(input.dataset.optionInput)] = input.value;
      saveDraft();
    };
  });
  $$("[data-option-radio]").forEach(radio => {
    radio.onchange = () => {
      question.correct = Number(radio.dataset.optionRadio);
      saveDraft();
    };
  });
  $$("[data-option-remove]").forEach(button => {
    button.onclick = event => {
      event.preventDefault();
      if (question.options.length <= 2) return notify("حداقل دو گزینه لازم است.");
      const index = Number(button.dataset.optionRemove);
      question.options.splice(index, 1);
      if (question.correct === index) question.correct = 0;
      else if (question.correct > index) question.correct--;
      saveDraft();
      renderOptionEditor(question);
    };
  });
  $("#add-option").onclick = () => {
    if (question.options.length >= 20) return notify("حداکثر ۲۰ گزینه مجاز است.");
    question.options.push("");
    saveDraft();
    renderOptionEditor(question);
  };
}

/* ---------- teacher: settings & publish ---------- */

async function initTeacherSettings() {
  if (!requireTeacher()) return;
  await loadDraft();
  attachDraftSync();
  $("#review-title").textContent = draft.title || "آزمون بدون عنوان";
  $("#review-count").textContent = `${fa(draft.questions.length)} سوال`;
  $("#review-time").textContent = `${fa(draft.duration || 30)} دقیقه`;
  $("#review-start").textContent = Number.isFinite(draft.startAt) ? formatPersianDateTime(draft.startAt) : "بدون زمان شروع";
  $("#review-questions").innerHTML = draft.questions.map((question, index) => `
    <div class="review-question"><span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt || "متن سوال وارد نشده")}</b>
      <small>${question.type === "choice" ? "چندگزینه‌ای" : "پاسخ کوتاه"}</small></div>`).join("");

  const publishButton = $("#publish-exam");
  const dialog = $("#share-dialog");
  const shareUrl = $("#share-url");

  publishButton.onclick = async () => {
    if (!draft.title.trim()) return notify("عنوان آزمون را وارد کنید.");
    const problem = firstQuestionProblem();
    if (problem) return notify(problem.message);
    publishButton.disabled = true;
    try {
      const payload = {
        title: draft.title.trim(),
        description: draft.description || "",
        duration: Number.isFinite(durationToMinutes(draft.duration)) ? draft.duration : 30,
        startAt: Number.isFinite(draft.startAt) ? draft.startAt : null,
        questions: draft.questions.map(question => question.type === "choice"
          ? { prompt: question.prompt.trim(), type: "choice", options: question.options.map(option => option.trim()), correct: question.correct }
          : { prompt: question.prompt.trim(), type: "short" })
      };
      const { id } = await apiRequest("publish", { method: "POST", body: payload });
      const url = `${location.origin}${location.pathname.replace(/[^/]*$/, "")}student.html?id=${id}`;
      shareUrl.value = url;
      $("#share-dashboard").href = `dashboard.html?exam=${encodeURIComponent(id)}`;
      openDialog(dialog);
      shareUrl.select();
    } catch (error) {
      notify(error.message || "ساخت آزمون ناموفق بود.");
    } finally {
      publishButton.disabled = false;
    }
  };
  $("#copy-share").onclick = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl.value);
      notify("لینک کپی شد.");
    } catch {
      shareUrl.select();
      notify("لینک انتخاب شد؛ با Ctrl+C کپی کنید.");
    }
  };
  $("#close-share").onclick = () => closeDialog(dialog);
}

/* ---------- student ---------- */

function getExamIdFromLocation() {
  return new URLSearchParams(location.search).get("id") || "";
}

function initStudent() {
  const examId = getExamIdFromLocation();
  if (!examId) {
    renderStudentLanding();
    return;
  }
  loadStudentExam(examId);
}

function renderStudentLanding(message = "") {
  const app = $("#student-app");
  app.innerHTML = `
    <div class="student-shell"><section class="card join-card">
      <span class="page-kicker">ورود به آزمون</span>
      <h1>لینک آزمون را وارد کنید</h1>
      <p>${message ? escapeHtml(message) : "لینک یا کد آزمون را از معلم خود گرفته‌اید؟ همین‌جا وارد کنید."}</p>
      <div class="field"><label class="label" for="student-exam-link">لینک یا کد آزمون</label><input class="input" id="student-exam-link" placeholder="مثلاً k7m2qx یا لینک کامل آزمون" autocomplete="off" spellcheck="false" /></div>
      <button class="btn primary" id="student-open-exam" type="button"><span class="feather-icon icon-log-in"></span><span>ورود به آزمون</span></button>
    </section></div>`;
  $("#student-open-exam").onclick = () => {
    const raw = $("#student-exam-link").value.trim();
    if (!raw) return notify("لینک یا کد آزمون را وارد کنید.");
    let id = raw;
    try {
      if (/^https?:\/\//i.test(raw) || raw.includes("?") || raw.includes("student.html")) {
        const url = new URL(raw, location.href);
        id = url.searchParams.get("id") || "";
      }
    } catch { id = ""; }
    id = id.trim();
    if (!/^[a-z0-9]{6}$/i.test(id)) return notify("لینک یا کد آزمون معتبر نیست.");
    location.href = `student.html?id=${encodeURIComponent(id.toLowerCase())}`;
  };
}

function renderStudentMessage(title, text, actionLabel, actionHref) {
  $("#student-app").innerHTML = `
    <div class="student-shell"><section class="card join-card">
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(text)}</p>
      ${actionLabel ? `<a class="btn primary" href="${escapeHtml(actionHref)}"><span>${escapeHtml(actionLabel)}</span></a>` : ""}
    </section></div>`;
}

async function loadStudentExam(examId) {
  window.studentExamInProgress = false;
  const app = $("#student-app");
  app.innerHTML = `<div class="student-shell"><section class="card join-card"><h1 role="status">در حال بارگذاری آزمون…</h1></section></div>`;
  let data;
  try {
    data = await apiRequest("exam", { query: { id: examId } });
  } catch (error) {
    if (error.code === "not_found") {
      renderStudentLanding("این لینک آزمون معتبر نیست یا حذف شده است.");
      return;
    }
    renderStudentMessage("ارتباط با سرور برقرار نشد", "اتصال اینترنت را بررسی کنید و صفحه را دوباره باز کنید.");
    return;
  }
  if (data.status === "submitted") {
    renderStudentMessage("قبلاً در این آزمون شرکت کرده‌اید", "از هر آی‌پی فقط یک بار می‌توان در هر آزمون شرکت کرد.", "بازگشت", "student.html");
    return;
  }
  if (data.status === "active" && data.attempt) {
    showExam(data.exam, data.attempt.name, data.attempt.startedAt, data.now);
    return;
  }
  renderJoinForm(data.exam);
}

function renderJoinForm(exam) {
  const profile = getProfile();
  let suggestedName = profile?.role === "student"
    ? [profile.firstName, profile.familyName].filter(Boolean).join(" ")
    : "";
  if (!suggestedName) {
    try { suggestedName = localStorage.getItem("km-student-name") || ""; } catch {}
  }
  const startsInFuture = Number.isFinite(exam.startAt) && exam.startAt > Date.now();
  $("#student-app").innerHTML = `
    <div class="student-shell"><form class="card join-card" novalidate>
      <span class="page-kicker">ورود به آزمون</span>
      <h1>${escapeHtml(exam.title)}</h1>
      <p>${fa(exam.questions.length)} سوال · ${fa(exam.duration)} دقیقه${startsInFuture ? ` · شروع از ${escapeHtml(formatPersianDateTime(exam.startAt))}` : ""}</p>
      ${exam.description ? `<p class="exam-description">${escapeHtml(exam.description)}</p>` : ""}
      ${startsInFuture ? `<p class="waiting-note" id="waiting-note" role="status"></p>` : ""}
      <label class="student-name">نام و نام خانوادگی
        <input id="student-name" autocomplete="name" maxlength="100" value="${escapeHtml(suggestedName)}" />
      </label>
      <small>پاسخ‌های شما با همین نام برای معلم ثبت می‌شود. از هر آی‌پی یک بار می‌توانید شرکت کنید.</small>
      <button class="btn primary" type="submit" ${startsInFuture ? "disabled" : ""}><span class="feather-icon icon-log-in"></span><span>${startsInFuture ? "هنوز شروع نشده" : "شروع آزمون"}</span></button>
    </form></div>`;
  if (startsInFuture) {
    const note = $("#waiting-note");
    const tickWait = () => {
      const remaining = exam.startAt - Date.now();
      if (remaining <= 0) {
        clearInterval(waitTimer);
        renderJoinForm({ ...exam, startAt: null });
        return;
      }
      const hours = Math.floor(remaining / 3_600_000);
      const minutes = Math.floor((remaining % 3_600_000) / 60_000);
      const seconds = Math.floor((remaining % 60_000) / 1000);
      note.textContent = `آزمون هنوز شروع نشده است؛ مانده تا شروع: ${fa(hours)}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    };
    const waitTimer = setInterval(tickWait, 1000);
    tickWait();
  }
  const form = $(".join-card");
  const input = $("#student-name");
  form.onsubmit = async event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!/[A-Za-z\u0600-\u06FF]/.test(name)) {
      input.focus();
      return notify("نام و نام خانوادگی را وارد کنید.");
    }
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const attempt = await apiRequest("start", { method: "POST", body: { examId: exam.id, name } });
      try { localStorage.setItem("km-student-name", attempt.name); } catch {}
      showExam(exam, attempt.name, attempt.startedAt, attempt.now);
    } catch (error) {
      if (error.code === "already_submitted") {
        renderStudentMessage("قبلاً در این آزمون شرکت کرده‌اید", "از هر آی‌پی فقط یک بار می‌توان در هر آزمون شرکت کرد.", "بازگشت", "student.html");
        return;
      }
      if (error.code === "not_started") {
        button.disabled = false;
        form.querySelector("p")?.insertAdjacentHTML("beforeend", " · هنوز شروع نشده");
        return notify("آزمون هنوز شروع نشده است.");
      }
      button.disabled = false;
      notify(error.message || "ورود به آزمون ناموفق بود.");
    }
  };
  input.focus();
}

function showExam(exam, name, startedAt, serverNow) {
  const clockOffset = (Number.isFinite(serverNow) ? serverNow : Date.now()) - Date.now();
  const endsAt = startedAt + exam.duration * 60_000;
  const app = $("#student-app");
  app.innerHTML = `
    <div class="student-shell"><section class="card student-card">
      <div class="student-head"><div><span>آزمون</span><h1>${escapeHtml(exam.title)}</h1>${exam.description ? `<p>${escapeHtml(exam.description)}</p>` : ""}</div><div class="student-time" id="student-time"><span class="feather-icon icon-clock"></span><span></span></div></div>
      <div class="student-name">شرکت‌کننده: ${escapeHtml(name)}</div>
      <div class="student-questions">${exam.questions.map((question, index) => `
        <article class="student-question">
          <div class="student-q-head"><span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt)}</b></div>
          ${question.type === "choice"
            ? question.options.map((option, optionIndex) => `
              <label class="student-option"><input type="radio" name="answer-${index}" value="${optionIndex}" /><span>${escapeHtml(option)}</span></label>`).join("")
            : `<textarea class="textarea short-answer" data-short-answer="${index}" placeholder="پاسخ خود را بنویسید"></textarea>`}
        </article>`).join("")}</div>
      <div class="student-actions"><span><b id="progress" role="status"></b></span><button class="btn primary" id="submit-exam" type="button"><span class="feather-icon icon-check-circle"></span><span>ثبت و پایان آزمون</span></button></div>
    </section></div>`;

  const alreadyExpired = endsAt - (Date.now() + clockOffset) <= 0;
  const progress = $("#progress");
  const answered = () => exam.questions.map((question, index) => {
    if (question.type === "choice") {
      const checked = document.querySelector(`input[name="answer-${index}"]:checked`);
      return checked ? Number(checked.value) : null;
    }
    const area = document.querySelector(`[data-short-answer="${index}"]`);
    return area ? area.value : "";
  });
  const updateProgress = () => {
    const answeredCount = answered().filter(value => value !== null && String(value).trim() !== "").length;
    progress.textContent = `${fa(answeredCount)} از ${fa(exam.questions.length)} سوال پاسخ داده شده`;
  };

  const answersKey = `km-answers-${exam.id}`;
  const dropSavedAnswers = () => { try { localStorage.removeItem(answersKey); } catch {} };
  if (alreadyExpired) {
    dropSavedAnswers();
  } else {
    try {
      const saved = JSON.parse(localStorage.getItem(answersKey) || "null");
      if (saved && saved.startedAt === startedAt && Array.isArray(saved.answers)) {
        exam.questions.forEach((question, index) => {
          const value = saved.answers[index];
          if (value === null || value === undefined) return;
          if (question.type === "choice") {
            const radio = document.querySelector(`input[name="answer-${index}"][value="${Number(value)}"]`);
            if (radio) radio.checked = true;
          } else {
            const area = document.querySelector(`[data-short-answer="${index}"]`);
            if (area) area.value = String(value);
          }
        });
      } else if (saved) {
        dropSavedAnswers();
      }
    } catch {}
  }
  const saveAnswers = () => {
    try { localStorage.setItem(answersKey, JSON.stringify({ startedAt, answers: answered() })); } catch {}
  };
  $(".student-questions").addEventListener("input", () => { updateProgress(); saveAnswers(); });
  $(".student-questions").addEventListener("change", saveAnswers);
  updateProgress();

  window.studentExamInProgress = true;
  const beforeUnload = event => {
    if (submitted) return;
    event.preventDefault();
    event.returnValue = "";
  };
  window.addEventListener("beforeunload", beforeUnload);

  const timeLabel = $("#student-time span:last-child");
  const renderTime = () => {
    const remaining = Math.max(0, endsAt - (Date.now() + clockOffset));
    const minutes = Math.floor(remaining / 60_000);
    const seconds = Math.floor((remaining % 60_000) / 1000);
    timeLabel.textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    return remaining;
  };
  const timer = setInterval(() => {
    if (renderTime() <= 0) submit(true);
  }, 500);

  let submitted = false;
  const submit = timedOut => {
    if (submitted) return;
    submitted = true;
    window.studentExamInProgress = false;
    clearInterval(timer);
    window.removeEventListener("beforeunload", beforeUnload);
    finishStudentExam(exam, name, answered(), timedOut);
  };
  $("#submit-exam").onclick = () => {
    const unanswered = answered().filter(value => value === null || String(value).trim() === "").length;
    if (unanswered > 0 && !window.confirm(`${fa(unanswered)} سوال بی‌پاسخ مانده است. با این حال آزمون را ثبت می‌کنید؟`)) return;
    submit(false);
  };

  renderTime();
  if (alreadyExpired) submit(true);
}

async function finishStudentExam(exam, name, answers, timedOut) {
  window.studentExamInProgress = false;
  const app = $("#student-app");
  app.innerHTML = `<div class="student-shell"><section class="card join-card"><h1 role="status">در حال ثبت پاسخ‌ها…</h1></section></div>`;
  const statusHeading = $(".join-card h1");
  const retry = document.createElement("button");
  retry.className = "btn primary";
  retry.type = "button";
  retry.hidden = true;
  retry.innerHTML = '<span class="feather-icon icon-rotate-cw"></span><span>تلاش دوباره</span>';
  statusHeading.after(retry);

  const send = async () => {
    retry.hidden = true;
    statusHeading.textContent = "در حال ثبت پاسخ‌ها…";
    try {
      const data = await apiRequest("submit", { method: "POST", body: { examId: exam.id, answers, timedOut } });
      try { localStorage.removeItem(`km-answers-${exam.id}`); } catch {}
      showStudentResult(data.result);
    } catch (error) {
      if (error.code === "already_submitted") {
        renderStudentMessage("قبلاً در این آزمون شرکت کرده‌اید", "پاسخ شما قبلاً ثبت شده است.", "بازگشت", "student.html");
        return;
      }
      statusHeading.textContent = error.message || "ثبت پاسخ‌ها انجام نشد. دوباره تلاش کنید.";
      retry.hidden = false;
      retry.focus();
    }
  };
  retry.onclick = send;
  await send();
}

function showStudentResult(result) {
  const minutes = Math.floor((result.elapsedSeconds || 0) / 60);
  const seconds = (result.elapsedSeconds || 0) % 60;
  $("#student-app").innerHTML = `
    <div class="student-shell"><section class="card result-card">
      <div class="result-success"><span class="feather-icon icon-check-circle"></span><h1 tabindex="-1">پاسخ‌های شما ثبت شد</h1><p>${escapeHtml(result.name)}${result.timedOut ? " · زمان آزمون به پایان رسید" : ""}</p></div>
      <div class="result-score"><strong>${fa(result.correctCount)} از ${fa(result.choiceCount)}</strong><small>پاسخ درست</small></div>
      <p class="result-private">زمان پاسخ‌دهی: ${fa(minutes)} دقیقه و ${fa(seconds)} ثانیه · نتیجه کامل برای معلم ثبت شد.</p>
      <div class="result-actions"><a class="btn secondary" href="student.html">بازگشت</a></div>
    </section></div>`;
  $(".result-success h1")?.focus();
}

/* ---------- teacher: dashboard ---------- */

async function initDashboard() {
  if (!requireTeacher()) return;
  const content = $("#dashboard-content");
  const examId = new URLSearchParams(location.search).get("exam");
  if (examId) {
    await renderExamResults(content, examId);
  } else {
    await renderExamList(content);
  }
}

async function renderExamList(content) {
  content.innerHTML = `<div class="empty-state"><p>در حال بارگذاری…</p></div>`;
  let exams = [];
  try {
    exams = (await apiRequest("exams")).exams || [];
  } catch (error) {
    content.innerHTML = `<div class="empty-state"><p>${escapeHtml(error.message || "خطا در ارتباط با سرور")}</p></div>`;
    return;
  }
  if (!exams.length) {
    content.innerHTML = `<div class="empty-state"><span class="feather-icon icon-file-text"></span><p>هنوز آزمونی نساخته‌اید.</p><a class="btn primary" href="teacher-info.html"><span class="feather-icon icon-plus"></span><span>ساخت آزمون</span></a></div>`;
    return;
  }
  content.innerHTML = `
    <div class="submission-list">${exams.map(exam => `
      <a class="submission-row exam-row" href="dashboard.html?exam=${encodeURIComponent(exam.id)}">
        <div><span class="submission-avatar"><span class="feather-icon icon-file-text"></span></span>
          <div><b>${escapeHtml(exam.title)}</b><small>${fa(exam.questionCount)} سوال · ${fa(exam.duration)} دقیقه · ${fa(exam.submissionCount)} پاسخ ثبت‌شده</small></div></div>
        <span class="exam-code" dir="ltr">${escapeHtml(exam.id)}</span>
        <strong>مشاهده نتیجه‌ها <span class="feather-icon icon-chevron-left"></span></strong>
      </a>`).join("")}</div>`;
}

async function renderExamResults(content, examId) {
  content.innerHTML = `<div class="empty-state"><p>در حال بارگذاری…</p></div>`;
  let data;
  try {
    data = await apiRequest("results", { query: { id: examId } });
  } catch (error) {
    content.innerHTML = `<div class="empty-state"><p>${escapeHtml(error.message || "آزمون پیدا نشد.")}</p><a class="btn secondary" href="dashboard.html"><span>بازگشت به آزمون‌ها</span></a></div>`;
    return;
  }
  const { exam, submissions } = data;
  const link = `${location.origin}${location.pathname.replace(/[^/]*$/, "")}student.html?id=${exam.id}`;
  content.innerHTML = `
    <div class="dashboard-exam-head">
      <div><h2>${escapeHtml(exam.title)}</h2><p>کد آزمون: <b class="exam-code" dir="ltr">${escapeHtml(exam.id)}</b> · ${fa(submissions.length)} پاسخ ثبت‌شده</p></div>
      <div class="dashboard-actions">
        <button class="btn secondary" id="copy-exam-link" type="button"><span class="feather-icon icon-link"></span><span>کپی لینک آزمون</span></button>
        <a class="btn secondary" href="dashboard.html"><span class="feather-icon icon-arrow-right"></span><span>همه آزمون‌ها</span></a>
      </div>
    </div>
    <button type="button" class="btn secondary" id="refresh-results"><span class="feather-icon icon-rotate-cw"></span><span>به‌روزرسانی</span></button>
    ${submissions.length ? `<div class="submission-list">${submissions.map((item, index) => `
      <article class="submission-row">
        <div><span class="submission-avatar"><span class="feather-icon icon-user"></span></span>
          <div><b>${escapeHtml(item.name)}</b><small>${item.timedOut ? "پایان زمان" : "ثبت شده"} · ${escapeHtml(formatPersianDateTime(item.submittedAt))}</small></div></div>
        <strong>${fa(item.correctCount)} از ${fa(item.choiceCount)} پاسخ درست</strong>
        <strong>${fa(Math.floor((item.elapsedSeconds || 0) / 60))} دقیقه</strong>
        <button class="details-button" type="button" data-details-index="${index}"><span>جزئیات</span><span class="feather-icon icon-chevron-left"></span></button>
      </article>`).join("")}</div>`
      : `<div class="empty-state"><span class="feather-icon icon-inbox"></span><p>هنوز پاسخی ثبت نشده است.</p></div>`}`;

  $("#copy-exam-link").onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      notify("لینک آزمون کپی شد.");
    } catch {
      prompt("لینک آزمون:", link);
    }
  };
  $("#refresh-results").onclick = () => renderExamResults(content, examId);
  $$("[data-details-index]").forEach(button => {
    button.onclick = () => showSubmissionDetails(exam, submissions[Number(button.dataset.detailsIndex)]);
  });
}

function showSubmissionDetails(exam, submission) {
  const dialog = $("#submission-dialog");
  const details = $("#submission-details");
  details.innerHTML = `
    <h2>جزئیات پاسخ ${escapeHtml(submission.name)}</h2>
    <p>زمان پاسخ‌دهی: ${fa(Math.floor((submission.elapsedSeconds || 0) / 60))} دقیقه و ${fa((submission.elapsedSeconds || 0) % 60)} ثانیه</p>
    <div class="details-list">${submission.details.map((item, index) => {
      if (item.type === "short") {
        return `<div class="details-row"><span>${fa(index + 1)}</span><b>${escapeHtml(item.prompt)}</b><small>پاسخ: ${escapeHtml(item.answer || "پاسخ داده نشده")}</small></div>`;
      }
      return `<div class="details-row ${item.correct ? "correct" : "wrong"}"><span>${fa(index + 1)}</span><b>${escapeHtml(item.prompt)}</b><small>پاسخ دانش‌آموز: ${escapeHtml(item.options[item.answer] ?? "پاسخ داده نشده")}<br>پاسخ درست: ${escapeHtml(item.options[item.correctIndex])}</small></div>`;
    }).join("")}</div>
    <button class="btn primary" id="close-submission-details" type="button"><span class="feather-icon icon-x"></span><span>بستن</span></button>`;
  openDialog(dialog);
  $("#close-submission-details").onclick = () => closeDialog(dialog);
}

/* ---------- boot ---------- */

function boot() {
  const page = document.body.dataset.page;
  setupTheme();
  setupExitRole();
  renderProfileBadge();
  if (page === "welcome") initWelcome();
  if (page === "teacher-info") initTeacherInfo();
  if (page === "teacher-questions") initTeacherQuestions();
  if (page === "teacher-settings") initTeacherSettings();
  if (page === "student") initStudent();
  if (page === "dashboard") initDashboard();
}

boot();

$(".skip-link")?.addEventListener("click", event => {
  event.preventDefault();
  const main = $("main");
  main.focus({ preventScroll: true });
  main.scrollIntoView();
});
