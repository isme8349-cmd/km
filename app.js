const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const DRAFTS_KEY = "km-drafts";
const EXAMS_KEY = "km-exams";
const PROFILE_KEY = "km-profile";
const SERVER_KEYS = new Set([DRAFTS_KEY, EXAMS_KEY, "km-submissions", "km-active-draft", "km-last-exam"]);
let stateWriteQueue = Promise.resolve();
const pendingStateWrites = new Map();
let stateFlushTimer;

function flushServerState() {
  clearTimeout(stateFlushTimer);
  if (!pendingStateWrites.size) return stateWriteQueue;
  const writes = [...pendingStateWrites.entries()];
  pendingStateWrites.clear();
  stateWriteQueue = stateWriteQueue.catch(() => {}).then(async () => {
    for (const [key, write] of writes) {
      const response = await fetch("api.php", {
        method: write.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, ...(write.method === "POST" ? { value: write.value } : {}) })
      });
      if (!response.ok) throw new Error("ذخیره‌سازی ناموفق بود");
    }
  }).catch(error => console.warn("ذخیره‌سازی روی سرور انجام نشد:", error));
  return stateWriteQueue;
}

function persistStorage(key, value) {
  localStorage.setItem(key, value);
  if (!SERVER_KEYS.has(key)) return;
  pendingStateWrites.set(key, { method: "POST", value });
  clearTimeout(stateFlushTimer);
  stateFlushTimer = setTimeout(flushServerState, 250);
}

function removePersistedStorage(key) {
  localStorage.removeItem(key);
  if (!SERVER_KEYS.has(key)) return Promise.resolve();
  pendingStateWrites.set(key, { method: "DELETE" });
  return flushServerState();
}

async function hydrateServerState() {
  try {
    const response = await fetch("api.php", { headers: { Accept: "application/json" } });
    if (!response.ok) return;
    const state = await response.json();
    Object.entries(state).forEach(([key, value]) => {
      if (SERVER_KEYS.has(key)) localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
    });
  } catch (error) {
    console.warn("سرور در دسترس نیست؛ از داده‌های محلی استفاده می‌شود:", error);
  }
}
const persianDateFormatter = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
  year: "numeric", month: "numeric", day: "numeric"
});

function notify(text) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function fa(value) {
  return Number(value || 0).toLocaleString("fa-IR");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[character]));
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function getProfile() {
  try { return JSON.parse(localStorage.getItem(PROFILE_KEY) || "null"); } catch { return null; }
}

function saveProfile(profile) {
  persistStorage(PROFILE_KEY, JSON.stringify(profile));
}

function getDrafts() {
  try { return JSON.parse(localStorage.getItem(DRAFTS_KEY) || "{}"); } catch { return {}; }
}

function saveDraft(draft) {
  draft.updatedAt = new Date().toISOString();
  const drafts = getDrafts();
  drafts[draft.id] = draft;
  persistStorage(DRAFTS_KEY, JSON.stringify(drafts));
  persistStorage("km-active-draft", draft.id);
}

function getExams() {
  try { return JSON.parse(localStorage.getItem(EXAMS_KEY) || "{}"); } catch { return {}; }
}

function saveExam(exam) {
  const exams = getExams();
  exams[exam.id] = exam;
  persistStorage(EXAMS_KEY, JSON.stringify(exams));
  persistStorage("km-last-exam", exam.id);
}

function newDraftId() {
  return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function createDraft() {
  return {
    id: newDraftId(),
    title: "",
    subject: "",
    grade: "",
    duration: 30,
    startAt: "",
    description: "",
    showScore: true,
    showResult: true,
    randomOrder: false,
    timeLimit: true,
    showAnswers: true,
    scoreEnabled: true,
    passThreshold: 1,
    questions: [
      { prompt: "", type: "choice", score: 1, options: ["", ""], correct: 0 }
    ],
    updatedAt: new Date().toISOString()
  };
}

function activeDraft() {
  const id = new URLSearchParams(location.search).get("draft")
    || localStorage.getItem("km-active-draft");
  const drafts = getDrafts();
  if (id && drafts[id]) return drafts[id];
  const first = Object.values(drafts).sort((a, b) =>
    (b.updatedAt || "").localeCompare(a.updatedAt || "")
  )[0];
  if (first) return first;
  const draft = createDraft();
  saveDraft(draft);
  return draft;
}

function draftUrl(page, draft) {
  return `${page}?draft=${encodeURIComponent(draft.id)}`;
}

function getPersianDateParts(date) {
  const parts = Object.fromEntries(
    persianDateFormatter.formatToParts(date)
      .filter(part => ["year", "month", "day"].includes(part.type))
      .map(part => [part.type, Number(part.value)])
  );
  return parts;
}

function persianDateToGregorian(year, month, day) {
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

function fillSelect(select, placeholder, options) {
  select.innerHTML = `<option value="">${placeholder}</option>${options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}`;
}

function updateStartDayOptions(selectedDay = "") {
  const year = Number($("#start-year").value);
  const month = Number($("#start-month").value);
  const daySelect = $("#start-day");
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

function initializeStartSelectors(value = "") {
  const currentYear = getPersianDateParts(new Date()).year;
  const [datePart = "", timePart = ""] = value.split(" ");
  const [savedYear, savedMonth, savedDay] = datePart.split("/").map(Number);
  const [savedHour, savedMinute] = timePart.split(":").map(Number);
  fillSelect($("#start-year"), "سال", Array.from({ length: 11 }, (_, index) => {
    const year = currentYear + index;
    return [year, fa(year)];
  }));
  fillSelect($("#start-month"), "ماه", [
    [1, "فروردین"], [2, "اردیبهشت"], [3, "خرداد"], [4, "تیر"], [5, "مرداد"], [6, "شهریور"],
    [7, "مهر"], [8, "آبان"], [9, "آذر"], [10, "دی"], [11, "بهمن"], [12, "اسفند"]
  ]);
  fillSelect($("#start-hour"), "ساعت", Array.from({ length: 24 }, (_, hour) => [hour, fa(hour).padStart(2, "۰")]));
  fillSelect($("#start-minute"), "دقیقه", Array.from({ length: 60 }, (_, minute) => [minute, fa(minute).padStart(2, "۰")]));
  if (savedYear) {
    $("#start-year").value = String(savedYear);
    $("#start-month").disabled = false;
    $("#start-month").value = String(savedMonth);
    updateStartDayOptions(savedDay);
    $("#start-hour").value = String(savedHour);
    $("#start-minute").value = String(savedMinute);
  }
  $("#start-year").onchange = () => {
    $("#start-month").disabled = !$("#start-year").value;
    if (!$("#start-year").value) $("#start-month").value = "";
    updateStartDayOptions();
  };
  $("#start-month").onchange = () => updateStartDayOptions();
}

function getStartAtValue() {
  const values = ["start-year", "start-month", "start-day", "start-hour", "start-minute"]
    .map(id => $(`#${id}`).value);
  if (values.every(value => !value)) return "";
  if (values.some(value => !value)) return "";
  const [year, month, day, hour, minute] = values;
  return `${year}/${month.padStart(2, "0")}/${day.padStart(2, "0")} ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
}

function encodePayload(payload) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
}

function decodePayload(payload) {
  return JSON.parse(decodeURIComponent(escape(atob(payload))));
}

function setupExitRole() {
  $$("#exit-role").forEach(button => {
    button.onclick = async () => {
      await removePersistedStorage(PROFILE_KEY);
      location.href = "index.html";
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

function setupTheme() {
  const savedTheme = localStorage.getItem("exam-theme");
  if (savedTheme === "dark") document.documentElement.dataset.theme = "dark";
  const button = $("#theme-toggle");
  if (!button) return;
  const renderThemeIcon = () => {
    const isDark = document.documentElement.dataset.theme === "dark";
    button.innerHTML = `<span class="feather-icon ${isDark ? "icon-sun" : "icon-moon"}"></span>`;
    button.setAttribute("aria-label", isDark ? "حالت روشن" : "حالت تیره");
    button.title = isDark ? "فعال کردن حالت روشن" : "فعال کردن حالت تیره";
    button.setAttribute("aria-pressed", String(isDark));
  };
  renderThemeIcon();
  button.onclick = () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("exam-theme", theme);
    renderThemeIcon();
  };
}

function setupDraftControls(draft) {
  const select = $("#draft-select");
  if (!select) return;
  const drafts = getDrafts();
  select.innerHTML = Object.values(drafts)
    .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
    .map(item => `<option value="${item.id}" ${item.id === draft.id ? "selected" : ""}>${escapeHtml(item.title || "آزمون بدون عنوان")}</option>`)
    .join("");
  select.onchange = () => location.href = `${location.pathname.split("/").pop()}?draft=${encodeURIComponent(select.value)}`;

  const newDraft = $("#new-draft");
  if (newDraft) {
    newDraft.onclick = async () => {
      const created = createDraft();
      saveDraft(created);
      await flushServerState();
      location.href = draftUrl("teacher-info.html", created);
    };
  }
}
function initWelcome() {
  const legacyHash = new URLSearchParams(location.hash.slice(1).replace(/\+/g, "%2B"));
  if (legacyHash.has("exam")) {
    location.href = `student.html#exam=${legacyHash.get("exam")}`;
    return;
  }
  if (legacyHash.has("dashboard")) {
    location.href = `dashboard.html?exam=${encodeURIComponent(legacyHash.get("dashboard"))}`;
    return;
  }
  const profile = getProfile();
  if (profile?.role === "teacher") {
    location.href = "teacher-info.html";
    return;
  }
  if (profile?.role === "student") {
    location.href = "student.html";
    return;
  }
  const selectedRole = () => $('.role-card input:checked')?.value;
  function syncRole() {
    const role = selectedRole();
    $(".welcome-fields").classList.toggle("teacher-mode", role === "teacher");
    $("#welcome-continue").disabled = !role;
  }
  $(".role-grid").addEventListener("change", syncRole);
  window.addEventListener("pageshow", syncRole);
  syncRole();
  $("#welcome-continue").onclick = async () => {
    const role = selectedRole();
    if (!role) return;
    const firstName = $("#profile-first-name").value.trim();
    const familyName = role === "student" ? $("#profile-family-name").value.trim() : "";
    if (role === "student" && !validStudentName(firstName)) {
      $("#profile-first-name").focus();
      return notify("نام خود را وارد کنید.");
    }
    saveProfile({ role, firstName, familyName });
    await flushServerState();
    location.href = role === "teacher" ? "teacher-info.html" : "student.html";
  };
}

function requireTeacher() {
  const profile = getProfile();
  if (!profile || profile.role !== "teacher") {
    location.href = "index.html";
    return false;
  }
  return true;
}

function initTeacherInfo() {
  if (!requireTeacher()) return;
  const draft = activeDraft();
  setupDraftControls(draft);

  const fields = { title: "title", subject: "subject", grade: "grade", duration: "duration", description: "description" };
  Object.entries(fields).forEach(([key, id]) => {
    const input = $(`#${id}`);
    if (!input) return;
    input.value = draft[key] ?? (key === "duration" ? 30 : "");
    input.oninput = () => {
      draft[key] = key === "duration" ? Number(input.value) || 30 : input.value;
      draft.updatedAt = new Date().toISOString();
      saveDraft(draft);
      if (key === "title" && $("#draft-select")?.selectedOptions[0]) {
        $("#draft-select").selectedOptions[0].textContent = draft.title || "آزمون بدون عنوان";
      }
    };
  });
  initializeStartSelectors(draft.startAt);
  ["start-year", "start-month", "start-day", "start-hour", "start-minute"].forEach(id => {
    $(`#${id}`).addEventListener("change", () => {
      draft.startAt = getStartAtValue();
      draft.updatedAt = new Date().toISOString();
      saveDraft(draft);
    });
  });

  const deleteDraft = $("#delete-draft");
  if (deleteDraft) {
    deleteDraft.onclick = async () => {
      const drafts = getDrafts();
      delete drafts[draft.id];
      persistStorage(DRAFTS_KEY, JSON.stringify(drafts));
      const remaining = Object.values(drafts)[0];
      if (remaining) {
        await flushServerState();
        location.href = draftUrl("teacher-info.html", remaining);
      } else {
        const created = createAndSaveDraft();
        await flushServerState();
        location.href = draftUrl("teacher-info.html", created);
      }
    };
  }

  ["step-questions", "next-questions"].forEach(id => {
    const link = $(`#${id}`);
    if (link) link.href = draftUrl("teacher-questions.html", draft);
  });
  $("#step-settings").href = draftUrl("teacher-settings.html", draft);
}

function createAndSaveDraft() {
  const draft = createDraft();
  saveDraft(draft);
  return draft;
}

let questionsActive = 0;

function initTeacherQuestions() {
  if (!requireTeacher()) return;
  const draft = activeDraft();
  setupDraftControls(draft);
  questionsActive = Math.min(questionsActive, draft.questions.length - 1);

  $("#step-info").href = draftUrl("teacher-info.html", draft);
  $("#step-settings").href = draftUrl("teacher-settings.html", draft);
  $("#back-info").href = draftUrl("teacher-info.html", draft);
  $("#next-settings").href = draftUrl("teacher-settings.html", draft);
  $("#questions-title").textContent = draft.title || "طراحی سوالات";

  $("#add-question").onclick = () => {
    draft.questions.push({ prompt: "", type: "choice", score: 1, options: ["", ""], correct: 0 });
    questionsActive = draft.questions.length - 1;
    draft.updatedAt = new Date().toISOString();
    saveDraft(draft);
    renderQuestionEditor(draft);
  };
  renderQuestionEditor(draft);
}

function renderQuestionEditor(draft) {
  const tabs = $("#question-tabs");
  tabs.innerHTML = draft.questions.map((question, index) => `
    <button class="question-tab ${index === questionsActive ? "active" : ""}" type="button" data-question="${index}">
      <span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt || "بدون متن")}</b>
    </button>`).join("");
  $$("[data-question]").forEach(tab => {
    tab.onclick = () => {
      questionsActive = Number(tab.dataset.question);
      renderQuestionEditor(draft);
    };
  });

  const question = draft.questions[questionsActive];
  if (!question) return;
  $("#question-editor").innerHTML = `
    <div class="q-head"><div class="q-name"><span class="q-num">${fa(questionsActive + 1)}</span><span>ویرایش سوال</span></div>
      <div class="tools"><button class="tool" id="duplicate-question" type="button" title="تکثیر سوال" aria-label="تکثیر سوال"><span class="feather-icon icon-copy"></span></button><button class="tool" id="delete-question" type="button" title="حذف سوال" aria-label="حذف سوال"><span class="feather-icon icon-trash-2"></span></button></div></div>
    <div class="q-body">
      <div class="field"><label class="label" for="question-prompt">متن سوال</label><textarea class="textarea" id="question-prompt">${escapeHtml(question.prompt)}</textarea></div>
      <div class="meta"><div class="field"><label class="label" for="question-type">نوع سوال</label><select class="select" id="question-type"><option value="choice" ${question.type === "choice" ? "selected" : ""}>چندگزینه‌ای</option><option value="short" ${question.type === "short" ? "selected" : ""}>پاسخ کوتاه</option></select></div><div class="field"><label class="label" for="question-score">بارم</label><input class="input" id="question-score" type="number" min="0" step="0.25" value="${question.score}" /></div></div>
      <div id="choice-editor" ${question.type === "short" ? "hidden" : ""}><div class="label">گزینه‌ها</div><div class="options" id="option-list"></div><button class="add-opt" id="add-option" type="button"><span class="feather-icon icon-plus"></span><span>افزودن گزینه</span></button></div>
      <div class="question-page-actions"><button class="btn secondary" id="previous-question" type="button" ${questionsActive === 0 ? "disabled" : ""}><span class="feather-icon icon-arrow-right"></span><span>سوال قبلی</span></button><span>${fa(questionsActive + 1)} از ${fa(draft.questions.length)}</span><button class="btn primary" id="next-question" type="button"><span>${questionsActive === draft.questions.length - 1 ? "اتمام سوالات" : "سوال بعدی"}</span><span class="feather-icon icon-arrow-left"></span></button></div>
    </div>`;

  $("#question-prompt").oninput = event => {
    question.prompt = event.target.value;
    draft.updatedAt = new Date().toISOString();
    saveDraft(draft);
    const tab = document.querySelector(`[data-question="${questionsActive}"] b`);
    if (tab) tab.textContent = question.prompt || "بدون متن";
  };
  $("#question-type").onchange = event => {
    question.type = event.target.value;
    saveDraft(draft);
    renderQuestionEditor(draft);
  };
  $("#question-score").oninput = event => {
    question.score = Number(event.target.value) || 0;
    saveDraft(draft);
  };
  $("#duplicate-question").onclick = () => {
    draft.questions.splice(questionsActive + 1, 0, JSON.parse(JSON.stringify(question)));
    questionsActive++;
    saveDraft(draft);
    renderQuestionEditor(draft);
    notify("سوال تکثیر شد.");
  };
  $("#delete-question").onclick = () => {
    if (draft.questions.length === 1) return notify("حداقل یک سوال لازم است.");
    draft.questions.splice(questionsActive, 1);
    questionsActive = Math.max(0, questionsActive - 1);
    saveDraft(draft);
    renderQuestionEditor(draft);
  };
  $("#previous-question").onclick = () => {
    if (questionsActive > 0) {
      questionsActive--;
      renderQuestionEditor(draft);
    }
  };
  $("#next-question").onclick = () => {
    if (questionsActive < draft.questions.length - 1) {
      questionsActive++;
      renderQuestionEditor(draft);
    } else {
      location.href = draftUrl("teacher-settings.html", draft);
    }
  };
  renderOptionEditor(draft, question);
}

function renderOptionEditor(draft, question) {
  const list = $("#option-list");
  if (!list) return;
  list.innerHTML = question.options.map((option, index) => `
    <label class="option"><input class="radio" type="radio" name="correct-option" ${question.correct === index ? "checked" : ""} data-option-radio="${index}" /><input class="opt-input" value="${escapeAttr(option)}" placeholder="گزینه ${fa(index + 1)}" data-option-input="${index}" /><button class="remove" type="button" data-option-remove="${index}" aria-label="حذف گزینه"><span class="feather-icon icon-x"></span></button></label>
  `).join("");
  $$("[data-option-input]").forEach(input => {
    input.oninput = () => {
      question.options[Number(input.dataset.optionInput)] = input.value;
      saveDraft(draft);
    };
  });
  $$("[data-option-radio]").forEach(radio => {
    radio.onchange = () => {
      question.correct = Number(radio.dataset.optionRadio);
      saveDraft(draft);
    };
  });
  $$("[data-option-remove]").forEach(button => {
    button.onclick = () => {
      if (question.options.length <= 2) return notify("حداقل دو گزینه لازم است.");
      const index = Number(button.dataset.optionRemove);
      question.options.splice(index, 1);
      question.correct = Math.min(question.correct, question.options.length - 1);
      saveDraft(draft);
      renderOptionEditor(draft, question);
    };
  });
  $("#add-option").onclick = () => {
    question.options.push("");
    saveDraft(draft);
    renderOptionEditor(draft, question);
  };
}

function initTeacherSettings() {
  if (!requireTeacher()) return;
  const draft = activeDraft();
  setupDraftControls(draft);
  $("#step-info").href = draftUrl("teacher-info.html", draft);
  $("#step-questions").href = draftUrl("teacher-questions.html", draft);
  $("#back-questions").href = draftUrl("teacher-questions.html", draft);
  const settingKeys = {
    "show-result": "showResult",
    "random-order": "randomOrder",
    "time-limit": "timeLimit",
    "score-enabled": "scoreEnabled",
    "show-score": "showScore",
    "show-answers": "showAnswers"
  };
  Object.entries(settingKeys).forEach(([id, key]) => {
    const input = $(`#${id}`);
    input.checked = draft[key] ?? true;
    input.onchange = () => {
      draft[key] = input.checked;
      saveDraft(draft);
      renderSettingsReview(draft);
      updatePassThreshold(draft);
    };
  });
  $("#pass-threshold").value = String(draft.passThreshold ?? 1);
  $("#pass-threshold").oninput = event => {
    draft.passThreshold = Number(event.target.value) || 0;
    saveDraft(draft);
  };
  $("#score-enabled").addEventListener("change", () => updatePassThreshold(draft));
  renderSettingsReview(draft);
  updatePassThreshold(draft);
  $("#publish-exam").onclick = () => {
    const choiceCount = draft.questions.filter(question => question.type === "choice").length;
    const passThreshold = Number($("#pass-threshold").value);
    if (!draft.scoreEnabled && (!Number.isInteger(passThreshold) || passThreshold < 0 || passThreshold > choiceCount)) {
      $("#pass-threshold").focus();
      return notify(`حدنصاب باید بین صفر تا ${fa(choiceCount)} پاسخ صحیح باشد.`);
    }
    const exam = {
      ...draft,
      passThreshold: draft.scoreEnabled ? null : passThreshold,
      id: draft.publishedId || `exam-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      title: draft.title || "آزمون بدون عنوان",
      publishedAt: new Date().toISOString()
    };
    draft.publishedId = exam.id;
    saveDraft(draft);
    saveExam(exam);
    const url = `${location.href.split("#")[0].replace(/[^/]*$/, "")}student.html#exam=${encodePayload(exam)}`;
    $("#share-url").value = url;
    $("#share-dashboard").href = `dashboard.html?exam=${encodeURIComponent(exam.id)}`;
    $("#share-dialog").showModal();
  };
  $("#share-dashboard").onclick = async event => {
    event.preventDefault();
    await flushServerState();
    location.href = event.currentTarget.href;
  };
  $("#copy-share").onclick = async () => {
    await navigator.clipboard?.writeText($("#share-url").value).catch(() => {});
    notify("لینک کپی شد.");
  };
}

function updatePassThreshold(draft) {
  const field = $("#pass-threshold-field");
  if (!field) return;
  const choiceCount = draft.questions.filter(question => question.type === "choice").length;
  field.hidden = $("#score-enabled").checked;
  $("#pass-threshold").max = String(choiceCount);
  if (draft.passThreshold == null || draft.passThreshold > choiceCount) {
    draft.passThreshold = Math.ceil(choiceCount / 2);
    $("#pass-threshold").value = String(draft.passThreshold);
    saveDraft(draft);
  }
}

function renderSettingsReview(draft) {
  const title = $("#review-title");
  if (!title) return;
  const total = draft.questions.reduce((sum, question) => sum + (Number(question.score) || 0), 0);
  $("#review-title").textContent = draft.title || "آزمون بدون عنوان";
  $("#review-count").textContent = `${fa(draft.questions.length)} سوال`;
  $("#review-total").textContent = `${fa(total)} نمره`;
  $("#review-time").textContent = `${fa(draft.duration)} دقیقه`;
  $("#review-questions").innerHTML = draft.questions.map((question, index) => `
    <div class="review-question"><span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt || "متن سوال وارد نشده")}</b>
      <small>${question.type === "choice" ? "چندگزینه‌ای" : "پاسخ کوتاه"} · ${fa(question.score)} نمره</small></div>
  `).join("");
}

function validStudentName(name) {
  return name.length <= 100 && /\p{L}/u.test(name);
}

function initStudent() {
  setupExitRole();
  if (!window.studentHashListenerAdded) {
    window.studentHashListenerAdded = true;
    window.addEventListener("hashchange", () => {
      const currentParams = new URLSearchParams(location.hash.slice(1).replace(/\+/g, "%2B"));
      if (!currentParams.has("exam")) return;
      try {
        const exam = decodePayload(currentParams.get("exam"));
        if (!exam || !Array.isArray(exam.questions) || !exam.questions.length) throw new Error("invalid exam");
        openStudent(exam);
      } catch {
        notify("لینک آزمون معتبر نیست.");
      }
    });
  }
  const hash = location.hash.startsWith("#") ? location.hash.slice(1) : "";
  const params = new URLSearchParams(hash.replace(/\+/g, "%2B"));
  if (params.has("exam")) {
    try {
      const exam = decodePayload(params.get("exam"));
      if (!exam || !Array.isArray(exam.questions) || !exam.questions.length) throw new Error("invalid exam");
      openStudent(exam);
      return;
    } catch {
      notify("لینک آزمون معتبر نیست.");
    }
  }

  const profile = getProfile();
  const name = profile?.role === "student"
    ? [profile.firstName, profile.familyName].filter(Boolean).join(" ")
    : "";
  $("#student-app").innerHTML = `
    <div class="student-shell"><section class="card student-card student-entry">
      <div class="student-head"><div><span>ورود دانش‌آموز</span><h1>لینک آزمون را وارد کنید</h1></div></div>
      <label class="student-name">نام و نام خانوادگی<input id="student-exam-name" autocomplete="name" required maxlength="100" value="${escapeAttr(name)}" /></label>
      <div class="field"><label class="label" for="student-exam-link">لینک آزمون</label><input class="input" id="student-exam-link" placeholder="لینک آزمون را جای‌گذاری کنید" /></div>
      <button class="btn primary" id="student-open-exam" type="button"><span class="feather-icon icon-log-in"></span><span>ورود به آزمون</span></button>
    </section></div>`;
  $("#student-open-exam").onclick = () => {
    const student = $("#student-exam-name").value.trim();
    if (!validStudentName(student)) {
      $("#student-exam-name").focus();
      return notify("نام خود را وارد کنید.");
    }
    const link = $("#student-exam-link").value.trim();
    if (!link) return notify("لینک آزمون را وارد کنید.");
    try {
      const url = new URL(link, location.href);
      const examPayload = new URLSearchParams(url.hash.slice(1).replace(/\+/g, "%2B")).get("exam");
      const exam = decodePayload(examPayload);
      if (!exam || !Array.isArray(exam.questions) || !exam.questions.length) throw new Error("invalid exam");
      history.replaceState(null, "", `${location.pathname}#exam=${examPayload}`);
      openStudent(exam, student);
    } catch {
      notify("لینک آزمون معتبر نیست.");
    }
  };
}

function parsePersianStart(value) {
  if (!value) return null;
  const normalized = value.replace(/[۰-۹]/g, digit => "۰۱۲۳۴۵۶۷۸۹".indexOf(digit).toString());
  const match = normalized.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const [, jy, jm, jd, hour, minute] = match.map(Number);
  const date = persianDateToGregorian(jy, jm, jd);
  if (!date || hour > 23 || minute > 59) return null;
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function getPassStatus(exam, submission) {
  if (exam.scoreEnabled || !Number.isInteger(exam.passThreshold)) return null;
  return submission.correctCount >= exam.passThreshold;
}

function openStudent(exam, name = "") {
  if (!exam || !Array.isArray(exam.questions) || !exam.questions.length) {
    return notify("لینک آزمون معتبر نیست.");
  }
  clearInterval(window.activeStudentTimer);
  clearInterval(window.startCountdown);
  window.studentSubmitted = false;
  if (!validStudentName(name)) {
    $("#profile-name").textContent = "دانش‌آموز";
    $("#profile-avatar").innerHTML = '<span class="feather-icon icon-user"></span>';
    $("#student-app").innerHTML = `
      <div class="student-shell"><form class="card join-card">
        <span class="page-kicker">ورود به آزمون</span>
        <h1>${escapeHtml(exam.title)}</h1>
        <p>${fa(exam.questions.length)} سؤال · ${exam.timeLimit ? `${fa(Number(exam.duration) || 30)} دقیقه` : "بدون محدودیت زمانی"}</p>
        <label class="student-name">نام و نام خانوادگی
          <input autocomplete="name" required maxlength="100" aria-describedby="name-hint" />
        </label>
        <small id="name-hint">پاسخ‌ها با همین نام برای معلم ثبت می‌شوند.</small>
        <button class="btn primary" type="submit"><span class="feather-icon icon-log-in"></span><span>ورود به آزمون</span></button>
      </form></div>`;
    const input = $(".join-card input");
    input.oninput = () => input.setCustomValidity("");
    $(".join-card").onsubmit = event => {
      event.preventDefault();
      const value = input.value.trim();
      if (validStudentName(value)) return openStudent(exam, value);
      input.setCustomValidity("نام خود را وارد کنید.");
      input.reportValidity();
    };
    input.focus();
    return;
  }
  $("#profile-name").textContent = name;
  $("#profile-avatar").innerHTML = '<span class="feather-icon icon-user"></span>';
  const startedAt = Date.now();
  const scheduledTime = parsePersianStart(exam.startAt);
  if (scheduledTime && startedAt < scheduledTime) {
    $("#student-app").innerHTML = `<div class="student-shell"><section class="card waiting-card"><span class="feather-icon icon-clock"></span><h1>آزمون هنوز شروع نشده است</h1><p>زمان شروع: ${escapeHtml(exam.startAt)}</p><b id="start-countdown"></b></section></div>`;
    window.startCountdown = setInterval(() => {
      const remaining = scheduledTime - Date.now();
      if (remaining <= 0) {
        clearInterval(window.startCountdown);
        openStudent(exam, name);
        return;
      }
      const hours = Math.floor(remaining / 3600000);
      const minutes = Math.floor((remaining % 3600000) / 60000);
      const seconds = Math.floor((remaining % 60000) / 1000);
      $("#start-countdown").textContent = `مانده تا شروع: ${fa(hours)}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    }, 1000);
    return;
  }

  const order = exam.questions.map((_, index) => index);
  if (exam.randomOrder) {
    for (let index = order.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
    }
  }
  const displayOrder = order;
  let remaining = exam.timeLimit ? Math.max(1, Number(exam.duration) || 30) * 60 : null;

  $("#student-app").innerHTML = `
    <div class="student-shell"><section class="card student-card">
      <div class="student-head"><div><span>آزمون</span><h1>${escapeHtml(exam.title)}</h1><p>${escapeHtml(exam.subject || "بدون درس")} · ${escapeHtml(exam.grade || "بدون پایه")}</p></div><div class="student-time" id="student-time"><span class="feather-icon icon-clock"></span>${remaining ? `${fa(Math.ceil(remaining / 60))}:۰۰` : "بدون زمان"}</div></div>
      <div class="student-name">شرکت‌کننده: ${escapeHtml(name)}</div>
      ${exam.description ? `<p class="exam-description">${escapeHtml(exam.description)}</p>` : ""}
      <div class="student-questions">${displayOrder.map((questionIndex, displayIndex) => {
        const question = exam.questions[questionIndex];
        return `
        <article class="student-question">
          <div class="student-q-head"><span>${fa(displayIndex + 1)}</span><b>${escapeHtml(question.prompt)}</b><small>${fa(question.score)} نمره</small></div>
          ${question.type === "choice" ? question.options.map((option, optionIndex) =>
            `<label class="student-option"><input type="radio" name="answer-${questionIndex}" value="${optionIndex}" /><span>${escapeHtml(option)}</span></label>`
          ).join("") : `<textarea class="textarea short-answer" data-short-answer="${questionIndex}" placeholder="پاسخ خود را بنویسید"></textarea>`}
        </article>`;
      }).join("")}</div>
      <div class="student-actions"><span><b id="progress" role="status"></b></span><button class="btn primary" id="submit-exam" type="button"><span class="feather-icon icon-check-circle"></span><span>ثبت و پایان آزمون</span></button></div>
    </section></div>`;

  function updateProgress() {
    const answered = $$(".student-question").filter(row => row.querySelector(":checked") || row.querySelector("textarea")?.value.trim()).length;
    $("#progress").textContent = `${fa(answered)} از ${fa(order.length)} سؤال پاسخ داده شده`;
  }
  $(".student-questions").addEventListener("input", updateProgress);
  updateProgress();
  if (remaining !== null) {
    window.activeStudentTimer = setInterval(() => {
      remaining--;
      const minutes = Math.max(0, Math.floor(remaining / 60));
      const seconds = Math.max(0, remaining % 60);
      $("#student-time").textContent = `${fa(minutes)}:${String(seconds).padStart(2, "0")}`;
      if (remaining <= 0) finishStudentExam(exam, startedAt, name, true);
    }, 1000);
  }
  $("#submit-exam").onclick = () => finishStudentExam(exam, startedAt, name, false);
}

async function finishStudentExam(exam, startedAt, studentName, timedOut) {
  if (window.studentSubmitted) return;
  window.studentSubmitted = true;
  clearInterval(window.activeStudentTimer);

  const answers = exam.questions.map((question, index) => {
    if (question.type === "choice") {
      const checked = document.querySelector(`input[name="answer-${index}"]:checked`);
      return checked ? Number(checked.value) : null;
    }
    return document.querySelector(`[data-short-answer="${index}"]`)?.value.trim() || "";
  });
  let correctCount = 0;
  let score = 0;
  const scoreEnabled = exam.scoreEnabled !== false;
  const total = exam.questions.reduce((sum, question) => sum + (scoreEnabled ? Number(question.score) || 0 : 0), 0);
  exam.questions.forEach((question, index) => {
    if (question.type === "choice" && answers[index] === question.correct) {
      correctCount++;
      if (scoreEnabled) score += Number(question.score) || 0;
    }
  });
  const submission = {
    id: `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    examId: exam.id,
    name: studentName,
    answers,
    correctCount,
    score,
    total,
    passed: getPassStatus(exam, { correctCount }),
    elapsedSeconds: Math.max(1, Math.floor((Date.now() - startedAt) / 1000)),
    submittedAt: new Date().toISOString(),
    timedOut
  };
  const app = $("#student-app");
  app.innerHTML = `<div class="student-shell"><section class="card join-card"><h1 role="status">در حال ارسال پاسخ‌ها…</h1><button class="btn primary" hidden><span class="feather-icon icon-rotate-cw"></span><span>تلاش دوباره</span></button></section></div>`;
  const retry = $(".join-card button");
  const status = $(".join-card h1");
  async function send() {
    retry.hidden = true;
    status.textContent = "در حال ارسال پاسخ‌ها…";
    try {
      const response = await fetch("api.php", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submission }), signal: AbortSignal.timeout(15000)
      });
      if (!response.ok || !(await response.json()).saved) throw new Error("Not saved");
    } catch {
      status.textContent = "ثبت پاسخ‌ها تأیید نشد. صفحه را نبندید و دوباره تلاش کنید.";
      retry.hidden = false;
      retry.focus();
      return;
    }
    if (status.isConnected) showResult();
  }
  retry.onclick = send;
  await send();

  function showResult() {
    const passStatus = getPassStatus(exam, submission);
    const visibleResult = exam.showResult !== false;
    const answerDetails = visibleResult && exam.showAnswers ? exam.questions.map((question, index) => {
      if (question.type === "short") return `<div class="result-row"><span>${fa(index + 1)}</span><b>پاسخ کوتاه</b><small>${escapeHtml(answers[index] || "پاسخ داده نشده")}</small></div>`;
      const correct = answers[index] === question.correct;
      return `<div class="result-row ${correct ? "correct" : "wrong"}"><span>${fa(index + 1)}</span><b>${correct ? "پاسخ صحیح" : "پاسخ نادرست"}</b><small>${escapeHtml(question.options[answers[index]] ?? "پاسخ داده نشده")}</small></div>`;
    }).join("") : "";
    const scoreBlock = !visibleResult
      ? `<div class="result-private">نتیجه پس از پایان آزمون برای شما نمایش داده نمی‌شود.</div>`
      : !exam.showScore ? ""
        : scoreEnabled
          ? `<div class="result-score"><strong>${fa(score)} از ${fa(total)}</strong><small>نمره</small></div>`
          : `<div class="result-score"><strong>${fa(correctCount)} از ${fa(exam.questions.filter(question => question.type === "choice").length)}</strong><small>پاسخ صحیح</small>${passStatus === null ? "" : `<small class="pass-status ${passStatus ? "passed" : "failed"}">${passStatus ? "قبول شدید" : "مردود شدید"}</small>`}</div>`;
    $("#student-app").innerHTML = `
      <div class="student-shell"><section class="card result-card">
        <div class="result-success"><span class="feather-icon icon-check-circle"></span><h1>پاسخ‌ها ثبت شد</h1><p>${escapeHtml(studentName)}${timedOut ? " · زمان آزمون به پایان رسید" : ""}</p></div>
        ${scoreBlock}${answerDetails}
      </section></div>`;
    const heading = $(".result-success h1");
    heading.tabIndex = -1;
    heading.focus();
  }
}

function initDashboard() {
  setupExitRole();
  const back = $("#back-builder");
  if (back) back.onclick = () => location.href = "teacher-info.html";

  const content = $("#dashboard-content");
  const exams = getExams();
  const drafts = getDrafts();
  const examId = new URLSearchParams(location.search).get("exam");
  const exam = examId ? exams[examId] : null;
  if (!exam) {
    const examList = Object.values(exams).sort((a, b) =>
      (b.publishedAt || b.createdAt || "").localeCompare(a.publishedAt || a.createdAt || "")
    );
    const draftList = Object.values(drafts).filter(item => !item.publishedId);
    content.innerHTML = `
      ${examList.length ? `<h2>آزمون‌های منتشرشده</h2><div class="submission-list">${examList.map(item =>
        `<a class="submission-row" href="dashboard.html?exam=${encodeURIComponent(item.id)}"><div><span class="submission-avatar"><span class="feather-icon icon-file-text"></span></span><div><b>${escapeHtml(item.title)}</b><small>${fa(item.questions?.length || 0)} سوال · منتشرشده</small></div></div><strong>مشاهده پاسخ‌ها <span class="feather-icon icon-chevron-left"></span></strong></a>`
      ).join("")}</div>` : ""}
      ${draftList.length ? `<h2 class="dashboard-section-title">پیش‌نویس‌ها</h2><div class="submission-list">${draftList.map(item =>
        `<a class="submission-row" href="${draftUrl("teacher-info.html", item)}"><div><span class="submission-avatar"><span class="feather-icon icon-edit-3"></span></span><div><b>${escapeHtml(item.title || "آزمون بدون عنوان")}</b><small>${fa(item.questions?.length || 0)} سوال · پیش‌نویس</small></div></div><strong>ادامه طراحی <span class="feather-icon icon-chevron-left"></span></strong></a>`
      ).join("")}</div>` : ""}
      ${!examList.length && !draftList.length ? `<div class="empty-state"><span class="feather-icon icon-file-text"></span><p>هنوز آزمونی ساخته نشده است.</p><a class="btn primary" href="teacher-info.html"><span class="feather-icon icon-plus"></span><span>ساخت آزمون</span></a></div>` : ""}`;
    return;
  }

  let submissions;
  try { submissions = JSON.parse(localStorage.getItem("km-submissions") || "{}")[exam.id] || []; } catch { submissions = []; }
  content.innerHTML = `
    <div class="dashboard-exam-head"><div><h2>${escapeHtml(exam.title)}</h2><p>${fa(submissions.length)} پاسخ ثبت‌شده</p></div>
      <div class="dashboard-actions"><button class="btn secondary" id="copy-exam-link" type="button"><span class="feather-icon icon-link"></span><span>کپی لینک آزمون</span></button><a class="btn secondary" href="dashboard.html"><span class="feather-icon icon-arrow-right"></span><span>بازگشت به همه آزمون‌ها</span></a></div>
    </div>
    <button type="button" class="btn secondary" id="refresh-results"><span class="feather-icon icon-rotate-cw"></span><span>به‌روزرسانی پاسخ‌ها</span></button>
    ${submissions.length ? `<div class="submission-list">${submissions.map((item, index) => `
      <article class="submission-row"><div><span class="submission-avatar"><span class="feather-icon icon-user"></span></span><div><b>${escapeHtml(item.name || "دانش‌آموز")}</b><small>${item.timedOut ? "پایان زمان" : "ثبت شده"} · ${new Date(item.submittedAt).toLocaleString("fa-IR")}</small></div></div>
        <strong>${fa(item.correctCount)} از ${fa(exam.questions.filter(question => question.type === "choice").length)} پاسخ صحیح</strong>
        ${exam.scoreEnabled ? `<strong>${fa(item.score)} نمره</strong>` : `<strong class="pass-status ${getPassStatus(exam, item) === true ? "passed" : getPassStatus(exam, item) === false ? "failed" : ""}">${getPassStatus(exam, item) === null ? "—" : getPassStatus(exam, item) ? "قبول" : "مردود"}</strong>`}
        <button class="details-button" type="button" data-details-index="${index}"><span>جزئیات</span><span class="feather-icon icon-chevron-left"></span></button>
      </article>
    `).join("")}</div>` : `<div class="empty-state"><span class="feather-icon icon-inbox"></span><p>هنوز پاسخی ثبت نشده است.</p></div>`}`;

  $("#refresh-results").onclick = () => location.reload();
  $("#copy-exam-link").onclick = async () => {
    const url = new URL("student.html", location.href);
    url.hash = `exam=${encodePayload(exam)}`;
    await navigator.clipboard?.writeText(url.href).catch(() => {});
    notify("لینک آزمون کپی شد.");
  };
  $$("[data-details-index]").forEach(button => button.onclick = () => {
    showSubmissionDetails(exam, submissions[Number(button.dataset.detailsIndex)]);
  });
}

function showSubmissionDetails(exam, submission) {
  const dialog = $("#submission-dialog");
  const details = $("#submission-details");
  details.innerHTML = `
    <h2>جزئیات پاسخ ${escapeHtml(submission.name || "دانش‌آموز")}</h2>
    <p>زمان پاسخ: ${Math.floor((submission.elapsedSeconds || 0) / 60)} دقیقه و ${(submission.elapsedSeconds || 0) % 60} ثانیه</p>
    <div class="details-list">${exam.questions.map((question, index) => {
      const answer = submission.answers?.[index];
      if (question.type === "choice") {
        const correct = answer === question.correct;
        return `<div class="details-row ${correct ? "correct" : "wrong"}"><span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt)}</b><small>پاسخ دانش‌آموز: ${escapeHtml(question.options[answer] ?? "پاسخ داده نشده")}<br>پاسخ صحیح: ${escapeHtml(question.options[question.correct])}</small></div>`;
      }
      return `<div class="details-row"><span>${fa(index + 1)}</span><b>${escapeHtml(question.prompt)}</b><small>پاسخ: ${escapeHtml(answer || "پاسخ داده نشده")}</small></div>`;
    }).join("")}</div>
    <button class="btn primary" id="close-submission-details" type="button"><span class="feather-icon icon-x"></span><span>بستن</span></button>`;
  dialog.showModal();
  $("#close-submission-details").onclick = () => dialog.close();
}

async function startApp() {
  const page = document.body.dataset.page;
  if (page !== "student" && page !== "welcome") await hydrateServerState();
  setupExitRole();
  renderProfileBadge();
  setupTheme();
  const dashboardButton = $("#open-dashboard");
  if (dashboardButton) dashboardButton.onclick = () => location.href = "dashboard.html";
  if (page === "welcome") initWelcome();
  if (page === "teacher-info") initTeacherInfo();
  if (page === "teacher-questions") initTeacherQuestions();
  if (page === "teacher-settings") initTeacherSettings();
  if (page === "student") initStudent();
  if (page === "dashboard") initDashboard();
}
startApp();

// Preserve exam and submission payloads in the URL fragment.
$(".skip-link")?.addEventListener("click", event => {
  event.preventDefault();
  const main = $("main");
  main.focus({ preventScroll: true });
  main.scrollIntoView();
});
