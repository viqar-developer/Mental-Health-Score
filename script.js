/* ============================================================
   MindMetrics · script.js
   Vanilla JS · talks to FastAPI  POST /predict
   ============================================================ */

// ---------- CONFIG ----------
const API_BASE = "https://mental-health-score-xnt2.onrender.com";
const PREDICT_URL = `${API_BASE}/predict`;
const TIMEOUT_MS = 20000;
const HISTORY_KEY = "mm-history";
const HISTORY_MAX = 8;

const COUNTRIES = [
  "India", "USA", "Canada", "Australia", "UK", "Germany", "Mexico", "Turkey", "France",
  "Afghanistan", "Albania", "Algeria", "Argentina", "Armenia", "Austria", "Azerbaijan", "Bahrain",
  "Bangladesh", "Belarus", "Belgium", "Bhutan", "Bolivia", "Bosnia", "Brazil", "Bulgaria", "Cambodia",
  "Chile", "China", "Colombia", "Costa Rica", "Croatia", "Cyprus", "Czech Republic", "Denmark",
  "Ecuador", "Egypt", "Estonia", "Ethiopia", "Finland", "Georgia", "Ghana", "Greece", "Hong Kong",
  "Hungary", "Iceland", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy", "Jamaica", "Japan",
  "Jordan", "Kazakhstan", "Kenya", "Kuwait", "Kyrgyzstan", "Latvia", "Lebanon", "Lithuania",
  "Luxembourg", "Malaysia", "Maldives", "Malta", "Moldova", "Monaco", "Montenegro", "Morocco",
  "Nepal", "Netherlands", "New Zealand", "Nigeria", "North Macedonia", "Norway", "Oman", "Pakistan",
  "Panama", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Qatar", "Romania", "Russia",
  "Saudi Arabia", "Serbia", "Singapore", "Slovakia", "Slovenia", "South Africa", "South Korea",
  "Spain", "Sri Lanka", "Sweden", "Switzerland", "Syria", "Taiwan", "Thailand", "Trinidad",
  "Uganda", "Ukraine", "UAE", "Uruguay", "Uzbekistan", "Vatican City", "Venezuela", "Vietnam",
  "Yemen", "Zimbabwe", "Other"
];

// Mirrors the Pydantic StudentData model
const RULES = {
  age:                     { label: "Age",               step: 1, snap: "Age",         type: "int",   min: 10, max: 100, unit: " yrs" },
  gender:                  { label: "Gender",            step: 1, snap: "Gender" },
  country:                 { label: "Country",           step: 1, snap: "Country" },
  academic_level:          { label: "Academic level",    step: 1, snap: "Academic level" },
  most_used_platform:      { label: "Platform",          step: 2, snap: "Top platform" },
  purpose_of_use:          { label: "Purpose",           step: 2, snap: "Purpose" },
  avg_daily_usage_hours:   { label: "Daily usage",       step: 2, snap: "Daily usage",  type: "float", min: 0, max: 24, unit: " h" },
  daily_unlocks:           { label: "Daily unlocks",     step: 2, snap: "Phone unlocks", type: "int",  min: 0,          unit: "×" },
  study_hours:             { label: "Study hours",       step: 3, snap: "Study",        type: "float", min: 0, max: 24, unit: " h" },
  physical_activity_hours: { label: "Physical activity", step: 3, snap: "Activity",     type: "float", min: 0, max: 24, unit: " h" },
  sleep_hours_per_night:   { label: "Sleep",             step: 3, snap: "Sleep",        type: "float", min: 0, max: 24, unit: " h" },
  stress_level:            { label: "Stress level",      step: 3, snap: "Stress" },
};
const FIELD_NAMES = Object.keys(RULES);
const TOTAL_STEPS = 3;

// ---------- HELPERS ----------
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const form = $("#predictForm");
const nextBtn = $("#nextBtn");
const resultPanel = $("#resultPanel");
const isMobile = () => window.matchMedia("(max-width: 1020px)").matches;

function store(key, val) { try { localStorage.setItem(key, val); } catch (_) {} }
function load(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function toast(msg) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), 2900);
}

$("#year").textContent = new Date().getFullYear();
$("#countryList").innerHTML = COUNTRIES.map(c => `<option value="${c}">`).join("");

// ---------- THEME ----------
$("#themeToggle").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  store("mm-theme", next);
});

// ---------- RESULT PANEL STATE ----------
const states = { idle: $("#stateIdle"), loading: $("#stateLoading"), result: $("#stateResult"), error: $("#stateError") };
const chipText = { idle: "Awaiting input", loading: "Processing", result: "Completed", error: "Failed" };
const chipClass = { idle: "", loading: "busy", result: "good", error: "bad" };
const subText = { idle: "Live profile snapshot", loading: "Model is running", result: "Predicted mental health score", error: "Request could not be completed" };

function showState(name) {
  Object.entries(states).forEach(([k, el]) => el.classList.toggle("active", k === name));
  resultPanel.classList.toggle("has-result", name === "result");
  const chip = $("#statusChip");
  chip.textContent = chipText[name];
  chip.className = "status-chip " + chipClass[name];
  $("#panelSub").textContent = subText[name];
}

// ---------- STEPPER ----------
let currentStep = 1;

function goToStep(n) {
  currentStep = n;
  $$(".pane").forEach(p => {
    const on = +p.dataset.pane === n;
    p.hidden = !on;
    p.classList.toggle("active", on);
  });
  $$("#stepper li").forEach(li => {
    const s = +li.dataset.step;
    li.classList.toggle("active", s === n);
    li.classList.toggle("done", s < n);
  });
  $("#progressBar").style.width = (n / TOTAL_STEPS) * 100 + "%";
  $("#stepCount").textContent = `Step ${n} of ${TOTAL_STEPS}`;
  $("#backBtn").disabled = n === 1;
  $(".btn-label", nextBtn).textContent = n === TOTAL_STEPS ? "Run prediction" : "Continue";
  const first = $(".pane.active input, .pane.active select");
  if (first && !isMobile()) setTimeout(() => first.focus({ preventScroll: true }), 60);
}

$$("#stepper button").forEach(btn => {
  btn.addEventListener("click", () => {
    const target = +btn.closest("li").dataset.step;
    if (target < currentStep) return goToStep(target);
    // moving forward: validate everything in between
    for (let s = currentStep; s < target; s++) {
      if (!validate(namesForStep(s))) return goToStep(s);
    }
    goToStep(target);
  });
});
$("#backBtn").addEventListener("click", () => currentStep > 1 && goToStep(currentStep - 1));

// ---------- SLIDERS <-> NUMBER INPUTS ----------
function paintSlider(slider) {
  const p = ((slider.value - slider.min) / (slider.max - slider.min)) * 100;
  slider.style.setProperty("--p", p + "%");
}
$$("[data-slider]").forEach(slider => {
  const name = slider.dataset.slider;
  const num = $(`input[type="number"][name="${name}"]`);
  slider.addEventListener("input", () => {
    num.value = slider.value;
    clearError(name);
    updateSnapshot();
  });
  num.addEventListener("input", () => {
    if (num.value !== "") slider.value = Math.min(Math.max(+num.value, 0), 24);
    paintSlider(slider);
  });
  paintSlider(slider);
});

// ---------- VALIDATION ----------
function namesForStep(s) { return FIELD_NAMES.filter(n => RULES[n].step === s); }
function getField(name) { return form.elements[name]; }
function fieldWrap(name) {
  const el = getField(name);
  return (el instanceof RadioNodeList ? el[0] : el).closest(".field");
}
function setError(name, msg) {
  fieldWrap(name).classList.add("invalid");
  $(`.error[data-for="${name}"]`).textContent = msg;
}
function clearError(name) {
  fieldWrap(name).classList.remove("invalid");
  $(`.error[data-for="${name}"]`).textContent = "";
}
function readValue(name) {
  const el = getField(name);
  return el.value == null ? "" : String(el.value).trim();
}

// returns payload object for names, or null if invalid
function validate(names) {
  const data = {};
  let first = null;
  names.forEach(name => {
    clearError(name);
    const r = RULES[name];
    const raw = readValue(name);
    let err = "";
    if (raw === "") err = "This field is required";
    else if (r.type) {
      const n = Number(raw);
      if (Number.isNaN(n)) err = "Enter a valid number";
      else if (r.type === "int" && !Number.isInteger(n)) err = "Whole numbers only";
      else if (r.min !== undefined && n < r.min) err = `Must be at least ${r.min}`;
      else if (r.max !== undefined && n > r.max) err = `Must be at most ${r.max}`;
      else data[name] = n;
    } else data[name] = raw;
    if (err) { setError(name, err); first = first || name; }
  });
  if (first) {
    const el = getField(first);
    (el instanceof RadioNodeList ? el[0] : el).focus?.({ preventScroll: true });
    fieldWrap(first).scrollIntoView({ behavior: "smooth", block: "center" });
    return null;
  }
  return data;
}

form.addEventListener("input", e => {
  if (e.target.name && RULES[e.target.name]) clearError(e.target.name);
  updateSnapshot();
});
form.addEventListener("change", updateSnapshot);

// ---------- LIVE SNAPSHOT ----------
$("#snapshot").innerHTML = FIELD_NAMES.map(n =>
  `<div><dt>${RULES[n].snap}</dt><dd class="none" data-snap="${n}">—</dd></div>`).join("");

function updateSnapshot() {
  let filled = 0;
  FIELD_NAMES.forEach(n => {
    const v = readValue(n);
    const dd = $(`[data-snap="${n}"]`);
    if (v !== "") {
      filled++;
      dd.textContent = v + (RULES[n].unit || "");
      dd.classList.remove("none");
    } else {
      dd.textContent = "—";
      dd.classList.add("none");
    }
  });
  const pct = Math.round((filled / FIELD_NAMES.length) * 100);
  $("#ring").style.setProperty("--p", pct);
  $("#ringText").textContent = `${filled}/${FIELD_NAMES.length}`;
  $("#ringHint").textContent = filled === FIELD_NAMES.length
    ? "All set. Run the prediction."
    : `${FIELD_NAMES.length - filled} field${FIELD_NAMES.length - filled > 1 ? "s" : ""} remaining.`;
}
updateSnapshot();

// ---------- API ----------
async function predict(payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(PREDICT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      let detail = "";
      try {
        const j = await res.json();
        if (Array.isArray(j.detail)) detail = j.detail.map(d => `• ${(d.loc || []).slice(1).join(".")}: ${d.msg}`).join("\n");
        else if (j.detail) detail = String(j.detail);
      } catch (_) {}
      const e = new Error(detail || `Server responded with status ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return await res.json();
  } finally { clearTimeout(timer); }
}

// ---------- SCORING UI ----------
function band(score) {
  if (score >= 8)   return { key: "excellent", name: "Excellent", title: "Thriving wellbeing", color: "#10b981",
    text: "The model predicts a strong mental health score for this lifestyle and usage profile." };
  if (score >= 6.5) return { key: "good", name: "Good", title: "Healthy balance", color: "#14b8a6",
    text: "Habits look fairly balanced, with a good predicted mental health score." };
  if (score >= 5)   return { key: "moderate", name: "Moderate", title: "Room for improvement", color: "#f59e0b",
    text: "A middling score. Small changes to sleep, activity or screen time may help." };
  return { key: "risk", name: "At risk", title: "Needs attention", color: "#ef4444",
    text: "The model predicts a lower score. Healthier routines and support from someone trusted can help." };
}

function factors(d) {
  const out = [];
  const sleep = d.sleep_hours_per_night;
  out.push({ label: "Sleep", value: `${sleep} h`, pct: Math.min(sleep / 9, 1) * 100,
    cls: sleep >= 7 && sleep <= 9 ? "good" : sleep >= 6 ? "warn" : "bad",
    tag: sleep >= 7 && sleep <= 9 ? "Healthy" : sleep >= 6 ? "Borderline" : "Low", note: "Recommended 7–9 hours per night" });

  const use = d.avg_daily_usage_hours;
  out.push({ label: "Social media usage", value: `${use} h/day`, pct: Math.min(use / 8, 1) * 100,
    cls: use <= 3 ? "good" : use <= 5 ? "warn" : "bad",
    tag: use <= 3 ? "Moderate" : use <= 5 ? "High" : "Very high", note: "Ideal at or below 3 hours per day" });

  const act = d.physical_activity_hours;
  out.push({ label: "Physical activity", value: `${act} h/day`, pct: Math.min(act / 2, 1) * 100,
    cls: act >= 1 ? "good" : act >= 0.5 ? "warn" : "bad",
    tag: act >= 1 ? "Active" : act >= 0.5 ? "Light" : "Low", note: "Aim for at least 1 hour per day" });

  const stressMap = { "Low": 25, "Medium": 50, "High": 75, "Very High": 100 };
  out.push({ label: "Stress level", value: d.stress_level, pct: stressMap[d.stress_level],
    cls: d.stress_level === "Low" ? "good" : d.stress_level === "Medium" ? "warn" : "bad",
    tag: d.stress_level === "Low" ? "Healthy" : d.stress_level === "Medium" ? "Watch" : "Elevated", note: "Self-reported stress" });

  const un = d.daily_unlocks;
  out.push({ label: "Phone unlocks", value: `${un}/day`, pct: Math.min(un / 150, 1) * 100,
    cls: un <= 50 ? "good" : un <= 100 ? "warn" : "bad",
    tag: un <= 50 ? "Mindful" : un <= 100 ? "Frequent" : "Compulsive", note: "Fewer than 50 unlocks is a mindful pattern" });
  return out;
}

function countUp(el, to, ms = 1500) {
  const t0 = performance.now();
  (function tick(now) {
    const t = Math.min((now - t0) / ms, 1);
    el.textContent = (to * (1 - Math.pow(1 - t, 3))).toFixed(2);
    if (t < 1) requestAnimationFrame(tick);
  })(t0);
}

let lastResult = null;

function showResult(score, payload) {
  const b = band(score);
  lastResult = { score, payload, b, time: new Date() };

  resultPanel.style.setProperty("--glow", b.color + "40");
  resultPanel.style.setProperty("--badge", b.color);
  $("#resultBadge").textContent = b.name;
  $("#resultTitle").textContent = b.title;
  $("#resultText").textContent = b.text;

  $("#factors").innerHTML = factors(payload).map((f, i) => `
    <li class="${f.cls}" style="animation-delay:${0.25 + i * 0.1}s">
      <div class="f-top"><b>${f.label} · ${esc(f.value)}</b><span>${f.tag}</span></div>
      <div class="f-bar"><i data-w="${f.pct.toFixed(0)}"></i></div>
      <div class="f-note">${f.note}</div>
    </li>`).join("");

  const needle = $("#needle");
  needle.style.transition = "none";
  needle.style.transform = "rotate(-90deg)";
  $("#scoreValue").textContent = "0.00";

  showState("result");

  requestAnimationFrame(() => requestAnimationFrame(() => {
    needle.style.transition = "";
    const clamped = Math.min(Math.max(score, 0), 10);
    needle.style.transform = `rotate(${-90 + clamped * 18}deg)`;
    countUp($("#scoreValue"), score);
    $$("#factors .f-bar i").forEach(i => (i.style.width = i.dataset.w + "%"));
  }));

  saveHistory(lastResult);
  if (isMobile()) resultPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function showError(err) {
  let title = "Something went wrong", text = err.message || "Unknown error";
  if (err.name === "AbortError") { title = "Request timed out"; text = "The server took too long to respond. Please try again."; }
  else if (err instanceof TypeError) { title = "Can't reach the server"; text = `Make sure the FastAPI backend is running at\n${API_BASE}`; }
  else if (err.status === 422) title = "Invalid input";
  else if (err.status >= 500) title = "Server error";
  $("#errorTitle").textContent = title;
  $("#errorText").textContent = text;
  showState("error");
}

// ---------- RUN ----------
let lastPayload = null;
let busy = false;

async function run(payload) {
  if (busy) return;
  busy = true;
  lastPayload = payload;
  nextBtn.classList.add("loading");
  $(".btn-label", nextBtn).textContent = "Predicting…";
  showState("loading");
  if (isMobile()) resultPanel.scrollIntoView({ behavior: "smooth", block: "start" });

  const msgs = ["Validating input…", "Encoding features…", "Running regression model…"];
  let i = 0;
  $("#loaderMsg").textContent = msgs[0];
  const msgTimer = setInterval(() => { i = Math.min(i + 1, msgs.length - 1); $("#loaderMsg").textContent = msgs[i]; }, 500);

  try {
    const [data] = await Promise.all([predict(payload), new Promise(r => setTimeout(r, 1100))]);
    const score = Number(data.predicted_mental_health_score);
    if (Number.isNaN(score)) throw new Error("Unexpected response from server.");
    showResult(score, payload);
  } catch (err) {
    console.error(err);
    showError(err);
  } finally {
    clearInterval(msgTimer);
    busy = false;
    nextBtn.classList.remove("loading");
    $(".btn-label", nextBtn).textContent = currentStep === TOTAL_STEPS ? "Run prediction" : "Continue";
  }
}

form.addEventListener("submit", e => {
  e.preventDefault();
  if (busy) return;
  if (currentStep < TOTAL_STEPS) {
    if (validate(namesForStep(currentStep))) goToStep(currentStep + 1);
    return;
  }
  // final step: validate everything, jump to the first broken step if any
  for (let s = 1; s <= TOTAL_STEPS; s++) {
    if (!validate(namesForStep(s))) { goToStep(s); validate(namesForStep(s)); return; }
  }
  const payload = validate(FIELD_NAMES);
  if (payload) run(payload);
});

$("#retryBtn").addEventListener("click", () => lastPayload ? run(lastPayload) : showState("idle"));
$("#editBtn").addEventListener("click", () => { showState("idle"); form.scrollIntoView({ behavior: "smooth", block: "start" }); });
$("#newBtn").addEventListener("click", () => {
  resetForm();
  form.scrollIntoView({ behavior: "smooth", block: "start" });
});

function resetForm() {
  form.reset();
  $$("[data-slider]").forEach(s => { s.value = 0; paintSlider(s); });
  FIELD_NAMES.forEach(clearError);
  goToStep(1);
  updateSnapshot();
  showState("idle");
}
$("#resetBtn").addEventListener("click", resetForm);

// ---------- COPY / PRINT ----------
$("#copyBtn").addEventListener("click", async () => {
  if (!lastResult) return;
  const { score, payload: d, b } = lastResult;
  const txt =
`MindMetrics · Mental Health Prediction
Predicted score: ${score.toFixed(2)} / 10 (${b.name})
Profile: ${d.age} yrs, ${d.gender}, ${d.country}, ${d.academic_level}
Platform: ${d.most_used_platform} (${d.purpose_of_use}), ${d.avg_daily_usage_hours} h/day, ${d.daily_unlocks} unlocks
Lifestyle: study ${d.study_hours} h, activity ${d.physical_activity_hours} h, sleep ${d.sleep_hours_per_night} h, stress ${d.stress_level}`;
  try { await navigator.clipboard.writeText(txt); toast("Summary copied to clipboard"); }
  catch (_) {
    const ta = document.createElement("textarea");
    ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Summary copied to clipboard"); } catch (__) { toast("Copy failed"); }
    ta.remove();
  }
});
$("#printBtn").addEventListener("click", () => window.print());

// ---------- HISTORY ----------
function readHistory() {
  try { return JSON.parse(load(HISTORY_KEY) || "[]"); } catch (_) { return []; }
}
function saveHistory({ score, payload: d, b, time }) {
  const list = readHistory();
  list.unshift({
    t: time.toISOString(), age: d.age, gender: d.gender, country: d.country, platform: d.most_used_platform,
    usage: d.avg_daily_usage_hours, sleep: d.sleep_hours_per_night, stress: d.stress_level,
    score, band: b.name, color: b.color,
  });
  store(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX)));
  renderHistory();
}
function renderHistory() {
  const list = readHistory();
  const wrap = $(".table-wrap");
  wrap.classList.toggle("has-rows", list.length > 0);
  $("#historyBody").innerHTML = list.map(r => {
    const dt = new Date(r.t);
    return `<tr>
      <td>${dt.toLocaleDateString(undefined, { day: "2-digit", month: "short" })} · ${dt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</td>
      <td>${r.age} · ${esc(r.gender)} · ${esc(r.country)}</td>
      <td>${esc(r.platform)}</td>
      <td>${r.usage} h</td>
      <td>${r.sleep} h</td>
      <td>${esc(r.stress)}</td>
      <td class="r">${Number(r.score).toFixed(2)}<span class="pill" style="background:${esc(r.color)}">${esc(r.band)}</span></td>
    </tr>`;
  }).join("");
}
$("#clearHistory").addEventListener("click", () => { store(HISTORY_KEY, "[]"); renderHistory(); toast("History cleared"); });
renderHistory();

// ---------- API STATUS ----------
async function checkApi() {
  const box = $("#apiStatus"), txt = $("#apiStatusText");
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(API_BASE + "/", { signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) throw new Error();
    box.className = "api-pill online"; txt.textContent = "API online";
  } catch {
    box.className = "api-pill offline"; txt.textContent = "API offline";
  }
}
checkApi();
setInterval(checkApi, 15000);

goToStep(1);
