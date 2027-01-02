// Maddagbog — a tiny food diary backed by a Home Assistant to-do list.
// Each meal (or stomach symptom) is one to-do item:
//   summary     = what you ate/drank, or how the stomach feels
//   due         = date and (optionally) time
//   description = meal type on the first line ("Helbred · kraftig" for symptoms), note after
// One extra item without a date holds the settings (own foods, quick drinks) as JSON.
// Storage and sync are handled entirely by Home Assistant over its WebSocket API.

import { PRESET_DRINKS } from "./presets.js?v=108";
import { savedFoods, searchSaved, getUsdaKey, setUsdaKey } from "./online.js?v=108";
import {
  getAuth,
  createConnection,
  createLongLivedTokenAuth,
  ERR_HASS_HOST_REQUIRED,
  ERR_INVALID_AUTH,
  ERR_CANNOT_CONNECT,
} from "https://cdn.jsdelivr.net/npm/home-assistant-js-websocket@9/+esm";
import { assessDay, patterns, matchText } from "./fructose.js?v=108";
import { builtinMatches, searchProducts, fmtKcal, estimateKcal } from "./calories.js?v=108";
import * as PB from "./pb.js?v=108";
import { initTools } from "./tools.js?v=108";
import { loadFoods, searchFoods } from "./foods.js?v=108";
import { initWeek } from "./week.js?v=108";
import { detectGarmin, daySummary, addHydration, fmtSleep, activitiesFor, activityType, fluidNeedMl, sweatOverride, setSweatOverride, tempOf, fetchTemps, learnedCount, fluidOf, hydrationGoal, goalHistory, runDays, runOf, walkOf } from "./garmin.js?v=108";
import {
  MEALS, SEVERITIES, mealOf, sevName, isSymptom, sortEntries,
  ymd, parseYmd, shiftDay, dayText,
} from "./diary.js?v=108";

// ---------- look: new design on top of the classic one; one switch in Indstillinger ----------
// Classic is kept intact: the new look is only CSS and extra rows behind body.ui-new.
const uiNew = () => localStorage.getItem("md.ui") !== "klassisk";
const applyUi = () => document.body.classList.toggle("ui-new", uiNew());
applyUi();

// ---------- local settings (per device) ----------
const LS = {
  tokens: "md.tokens",       // OAuth tokens from HA login
  llt: "md.llt",             // { hassUrl, token } when using a long-lived token
  hassUrl: "md.hassUrl",
  entity: "md.entity",
};
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const el = {
  setup: $("setup"), main: $("main"),
  setupForm: $("setup-form"), hassUrl: $("hass-url"), hassToken: $("hass-token"),
  tokenLogin: $("token-login"), setupError: $("setup-error"),
  status: $("status"), menuBtn: $("menu-btn"),
  prev: $("prev"), next: $("next"), today: $("today"), dayname: $("dayname"), week: $("week"),
  form: $("entry-form"), meals: $("meals"), time: $("time"), what: $("what"), note: $("note"),
  save: $("save"), cancelEdit: $("cancel-edit"),
  count: $("count"), copyDay: $("copy-day"), entries: $("entries"), empty: $("empty"),
  menu: $("menu"), connectedTo: $("connected-to"),
  logout: $("logout"), menuClose: $("menu-close"),
  sevRow: $("sev-row"), sevs: $("sevs"),
  ownForm: $("own-form"), ownWord: $("own-word"), ownLevel: $("own-level"), ownList: $("own-list"),
  quickDrinks: $("quick-drinks"), quickNew: $("quick-new"), quickNewName: $("quick-new-name"),
  quickNewCancel: $("quick-new-cancel"), quickNewSize: $("quick-new-size"), quickTotal: $("quick-total"),
  quickEdit: $("quick-edit"), quickEditor: $("quick-editor"), quickEditList: $("quick-edit-list"),
  quickEditDone: $("quick-edit-done"), quickNewKcal: $("quick-new-kcal"),
  kcal: $("kcal"), kcalHint: $("kcal-hint"), kcalRow: $("kcal-row"), kcalFind: $("kcal-find"), kcalPanel: $("kcal-panel"),
  kcalGo: $("kcal-go"), kcalQ: $("kcal-q"), kcalStatus: $("kcal-status"),
  kcalResults: $("kcal-results"), kcalClose: $("kcal-close"),
  toast: $("toast"), toastMsg: $("toast-msg"), toastUndo: $("toast-undo"),
};

// ---------- state ----------
let conn = null;
let auth = null;
let entries = [];        // parsed items: { uid, text, date, time, meal, note }
let unsubscribe = null;
let day = ymd(new Date());
let meal = guessMeal();
let editing = null;      // entry being edited
let undoFn = null;       // what "Fortryd" does for the current toast
let sev = "let";         // severity for stomach-symptom entries
let own = [];            // own foods: [{ word, level }]
let products = {};       // own products by barcode: { code: { name, kcal100, unit, size, ingredients } }
let recipes = [];        // saved recipes: [{ name, rows, portions }]
let goals = {};          // hydration goal per day from Garmin: { "YYYY-MM-DD": ml }
const DEFAULT_DRINKS = [{ name: "Vand", ml: 250, kcal: 0 }, { name: "Kaffe", ml: 200, kcal: 2 }, { name: "Te", ml: 250, kcal: 2 }];
let drinks = DEFAULT_DRINKS; // quick-add drinks: [{ name, ml, kcal }]
let hydrationSync = false;   // send quick-drink ml to Garmin
let garminReady = false;     // Home Assistant has the Garmin Connect integration

function guessMeal() {
  const h = new Date().getHours();
  return h < 10 ? "morgen" : h < 14 ? "frokost" : h < 17 ? "snack" : h < 21 ? "aften" : "snack";
}
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

// ---------- auth & connection ----------
const normalizeUrl = (u) => u.trim().replace(/\/+$/, "");

function authOptions(hassUrl) {
  return {
    hassUrl,
    saveTokens: (t) => store.set(LS.tokens, t),
    loadTokens: async () => store.get(LS.tokens) || undefined,
  };
}

async function start() {
  try {
    const isCallback = location.search.includes("auth_callback=1");
    const llt = store.get(LS.llt);

    if (isCallback) {
      auth = await getAuth(authOptions(undefined));
      history.replaceState(null, "", location.pathname); // drop ?code=… from URL
    } else if (llt) {
      auth = createLongLivedTokenAuth(llt.hassUrl, llt.token);
    } else if (store.get(LS.tokens)) {
      auth = await getAuth(authOptions(store.get(LS.hassUrl)));
    } else {
      return showSetup();
    }
    store.set(LS.hassUrl, auth.data.hassUrl);
    await connect();
  } catch (err) {
    handleAuthError(err);
  }
}

async function connect() {
  conn = await createConnection({ auth });
  conn.addEventListener("ready", () => setStatus("online"));
  conn.addEventListener("disconnected", () => setStatus("offline"));
  conn.addEventListener("reconnect-error", (_c, err) => {
    if (err === ERR_INVALID_AUTH) handleAuthError(err);
  });
  setStatus("online");
  showMain();
  // The diary lives in PocketBase; Home Assistant is only used for login and Garmin.
  if (await PB.ready().catch(() => false)) await subscribe();
  else askPbLogin();
  detectGarmin(conn).then((ok) => {
    garminReady = ok;
    $("garmin-settings").hidden = !ok;
    $("tile-burned").hidden = $("tile-pulse").hidden = uiNew() && !ok;
    renderGarmin();
    if (ok) syncGoals();
  });
}

function handleAuthError(err) {
  console.error(err);
  const msg =
    err === ERR_INVALID_AUTH ? "Login er udløbet eller token er ugyldigt. Log ind igen." :
    err === ERR_CANNOT_CONNECT ? "Kunne ikke nå Home Assistant. Tjek adressen, og at den er online." :
    err === ERR_HASS_HOST_REQUIRED ? "" :
    "Noget gik galt med forbindelsen til Home Assistant.";
  if (err === ERR_INVALID_AUTH) { store.set(LS.tokens, null); store.set(LS.llt, null); }
  showSetup(msg);
}

// ---------- screens ----------
function showSetup(error = "") {
  el.main.hidden = true;
  el.setup.hidden = false;
  el.hassUrl.value = store.get(LS.hassUrl) || "";
  el.setupError.textContent = error;
  el.setupError.hidden = !error;
}
function showMain() {
  el.setup.hidden = true;
  el.main.hidden = false;
  render();
}

el.setupForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const hassUrl = normalizeUrl(el.hassUrl.value);
  store.set(LS.hassUrl, hassUrl);
  store.set(LS.llt, null);
  try {
    // Redirects to Home Assistant's login page, then back here.
    await getAuth(authOptions(hassUrl));
  } catch (err) { handleAuthError(err); }
});

el.tokenLogin.addEventListener("click", async () => {
  const hassUrl = normalizeUrl(el.hassUrl.value);
  const token = el.hassToken.value.trim();
  if (!hassUrl || !token) return showSetup("Udfyld både adresse og token.");
  store.set(LS.hassUrl, hassUrl);
  store.set(LS.llt, { hassUrl, token });
  auth = createLongLivedTokenAuth(hassUrl, token);
  try { await connect(); } catch (err) { handleAuthError(err); }
});

// One place where loaded data becomes app state, whichever backend it came from.
function applyData(list, settings) {
  own = Array.isArray(settings.foods) ? settings.foods : [];
  products = settings.products && typeof settings.products === "object" ? settings.products : {};
  recipes = Array.isArray(settings.recipes) ? settings.recipes : [];
  goals = settings.goals && typeof settings.goals === "object" ? settings.goals : {};
  hydrationSync = !!settings.hydrationSync;
  $("hydration-sync").checked = hydrationSync;
  drinks = Array.isArray(settings.drinks)
    ? settings.drinks.map((d) => (typeof d === "string" ? { name: d, ml: null } : d)).filter((d) => d && d.name)
    : DEFAULT_DRINKS;
  entries = list;
  render();
  renderOwn();
}

async function subscribe() {
  if (unsubscribe) { try { await unsubscribe(); } catch {} unsubscribe = null; }
  await PB.start(({ entries: list, settings }) => applyData(list, settings));
  unsubscribe = async () => PB.stop();
}

// No (valid) PocketBase login on this device: open the menu at the login form.
function askPbLogin() {
  toast("Log ind på PocketBase under ⋯ for at se dagbogen");
  renderDbSettings();
  el.menu.showModal();
}

// ---------- actions ----------
const saveNew = (entry) => PB.add(entry);

async function addEntry(entry) {
  try { await saveNew(entry); toast("Gemt"); }
  catch (err) { fail(err); }
}

async function updateEntry(old, entry) {
  entries = entries.map((e) => (e.uid === old.uid ? { ...entry, uid: old.uid, photoThumb: old.photoThumb, photoUrl: old.photoUrl } : e)); render();
  try {
    await PB.update(old.uid, entry);
    toast("Rettet");
  } catch (err) { fail(err); }
}

async function removeEntry(entry) {
  entries = entries.filter((e) => e.uid !== entry.uid); render();
  try {
    await PB.remove(entry.uid);
    toast("Slettet", () => addEntry(entry));
  } catch (err) { fail(err); }
}

function fail(err) {
  console.error(err);
  toast(err?.message || "Kunne ikke gemme – tjek forbindelsen");
  subscribe().catch(() => {});
}

// ---------- time picker ----------
// Two selects (hour, minute in 5-min steps) + quick buttons instead of the
// phone's own clock dialog. The value lives in the hidden #time ("HH:MM" or "").
const pad = (n) => String(n).padStart(2, "0");
const tH = $("t-h"), tM = $("t-m");
tH.innerHTML = '<option value="">–</option>' + Array.from({ length: 24 }, (_, h) => `<option value="${pad(h)}">${pad(h)}</option>`).join("");
const MIN5 = Array.from({ length: 12 }, (_, i) => pad(i * 5));
function fillMinutes(extra) {
  const mins = extra && !MIN5.includes(extra) ? [...MIN5, extra].sort() : MIN5;
  tM.innerHTML = mins.map((m) => `<option value="${m}">${m}</option>`).join("");
}
function setTime(v) {
  el.time.value = v || "";
  queueMicrotask(updateOpts);
  const [h, m] = (v || "").split(":");
  fillMinutes(m);
  tH.value = v ? h : "";
  tM.value = v ? m : "00";
  tM.disabled = !v;
}
function syncTime() {
  if (!tH.value) { el.time.value = ""; tM.disabled = true; updateOpts(); return; }
  tM.disabled = false;
  el.time.value = `${tH.value}:${tM.value || "00"}`;
  updateOpts();
}
tH.addEventListener("change", syncTime);
tM.addEventListener("change", syncTime);
document.querySelector(".tchips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-dt]");
  if (!b) return;
  const d = new Date(Date.now() + Number(b.dataset.dt) * 60000);
  setTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
});

// ---------- form ----------
var mealManual = false, autoSize = false; // var: renderMeals/resetForm may run before these lines
function renderMeals() {
  el.meals.replaceChildren(...MEALS.map((m) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.style.setProperty("--c", m.color);
    b.textContent = m.name;
    b.setAttribute("aria-pressed", String(m.key === meal));
    b.addEventListener("click", () => { meal = m.key; mealManual = true; renderMeals(); if (uiNew()) updateSuggest(); });
    return b;
  }));
  const isSymptom = meal === "mave";
  el.sevRow.hidden = !isSymptom;
  el.kcalRow.hidden = isSymptom;
  $("opt-size").hidden = meal !== "drikke";
  if (meal !== "drikke") toggleOpt("size", false);
  if (isSymptom) el.kcalPanel.hidden = true;
  el.sevs.replaceChildren(...SEVERITIES.map((s) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = s.name;
    b.dataset.sev = s.key;
    b.setAttribute("aria-pressed", String(s.key === sev));
    b.addEventListener("click", () => { sev = s.key; renderMeals(); });
    return b;
  }));
  document.querySelector('label[for="what"]').textContent = isSymptom ? "Hvordan har du det?" : "Hvad spiste eller drak du?";
  el.what.placeholder = isSymptom ? "F.eks. god, oppustet, ondt" : "Hvad spiste eller drak du?";
  updateKcalHint();
  const on = el.meals.querySelector('[aria-pressed="true"]');
  if (on) el.meals.scrollLeft = Math.max(0, on.offsetLeft - el.meals.offsetLeft - (el.meals.clientWidth - on.offsetWidth) / 2);
  updateVerdict();
  renderMaveExtra();
  if (typeof updateOpts === "function") updateOpts();
}

function resetForm() {
  if (editing) { meal = guessMeal(); renderMeals(); }
  editing = null;
  mealManual = false; autoSize = false;
  document.getElementById("composer")?.classList.remove("is-edit");
  symSel = new Set(); symWc = null; $("sym-bristol").value = ""; $("sym-temp").value = ""; // TEMP-FEATURE
  el.what.value = "";
  el.what.style.height = "";
  if (typeof hideSuggest === "function") hideSuggest();
  el.note.value = "";
  el.kcal.value = "";
  $("size").value = "";
  el.kcalPanel.hidden = true;
  updateKcalHint();
  setTime(day === ymd(new Date()) ? nowHM() : "");
  el.save.textContent = "Gem";
  $("composer-title").textContent = "Ny registrering";
  $("quick").hidden = false;
  $("write-head").hidden = false;
  $("tool-row").hidden = false;
  for (const k of ["time", "size", "kcal", "note"]) toggleOpt(k, false);
  updateOpts();
  updateVerdict();
}

function startEdit(entry) {
  editing = entry;
  meal = entry.meal;
  sev = entry.sev || "let";
  renderMeals();
  setTime(entry.time);
  el.what.value = entry.text;
  requestAnimationFrame(fitWhat);
  el.note.value = entry.note;
  el.kcal.value = entry.kcal ?? "";
  $("size").value = "";
  updateKcalHint();
  el.save.textContent = "Gem ændring";
  document.getElementById("composer").classList.add("is-edit");
  $("composer-title").textContent = "Ret registrering";
  $("quick").hidden = true;
  $("write-head").hidden = true;
  $("tool-row").hidden = true;
  for (const k of ["time", "size", "kcal", "note"]) toggleOpt(k, false);
  updateOpts();
  openComposer();
}

el.form.addEventListener("submit", (e) => {
  e.preventDefault();
  let text = el.what.value.trim();
  if (meal === "mave" && uiNew()) text = symExtraText(text);
  if (!text) { el.what.focus(); return toast(meal === "mave" ? "Skriv hvordan du har det" : "Skriv hvad du spiste"); }
  // A typed drink size goes into the text as "(X ml)" and replaces a size already written there.
  const sizeMl = meal === "drikke" ? parseMl($("size").value) : null;
  if (sizeMl) {
    const vol = "(?:\\d+\\s*x\\s*)?\\d+(?:[.,]\\d+)?\\s*(?:ml|cl|dl|l)\\b";
    const stripped = text.replace(new RegExp(`[\\s,]*\\(?${vol}\\)?\\s*$`, "i"), "").trim();
    text = volumeOf(stripped) > 0 ? stripped.replace(new RegExp(vol, "i"), `${sizeMl} ml`) : `${stripped} (${sizeMl} ml)`;
  }
  const entry = { text, meal, time: el.time.value, note: el.note.value.trim(), date: editing ? editing.date : day };
  const kcal = parseFloat(String(el.kcal.value).replace(",", "."));
  entry.kcal = meal !== "mave" && kcal >= 0 ? Math.round(kcal) : null;
  if (meal === "mave") entry.sev = sev;
  if (editing) updateEntry(editing, entry); else addEntry(entry);
  resetForm();
  closeComposer();
});
// Live calorie estimate while typing: shown as the field's placeholder.
function updateKcalHint() {
  const est = meal === "mave" ? null : kcalOf({ text: el.what.value, meal, kcal: null });
  el.kcal.placeholder = est ? `ca. ${est.kcal}` : "–";
  el.kcalHint.textContent = est && !el.kcal.value
    ? `Udfyldes automatisk: ${est.parts.map((p) => `${p.name} ${p.kcal}`).join(" + ")}`
    : "";
  if (typeof updateOpts === "function") updateOpts();
}
el.what.addEventListener("input", updateKcalHint);
// The text field starts as one line and grows with the text.
function fitWhat() { el.what.style.height = "auto"; el.what.style.height = `${el.what.scrollHeight + 2}px`; }
el.what.addEventListener("input", fitWhat);
el.kcal.addEventListener("input", updateKcalHint);
el.what.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") el.form.requestSubmit();
  // New look: Enter saves (Shift+Enter makes a line break), unless a suggestion is highlighted.
  else if (e.key === "Enter" && !e.shiftKey && !e.isComposing && uiNew() && !(sugActive >= 0)) { e.preventDefault(); el.form.requestSubmit(); }
});
el.cancelEdit.addEventListener("click", () => { closeComposer(); resetForm(); });
// ---------- autocomplete from earlier entries ----------
// One suggestion per distinct text; most used and most recent first. Picking one fills text, kcal, meal and note.
var sugBox = document.getElementById("suggest");
var sugList = [], sugActive = -1; // var: resetForm may run before this line
const sugKey = (t) => t.trim().toLowerCase().replace(/\s+/g, " ");
function sugIndex() {
  const map = new Map();
  for (const e of entries) {
    if ((e.meal === "mave") !== (meal === "mave")) continue;
    const k = sugKey(e.text);
    const at = `${e.date} ${e.time || "00:00"}`;
    const cur = map.get(k);
    if (!cur) map.set(k, { e, n: 1, at });
    else { cur.n++; if (at > cur.at) { cur.e = e; cur.at = at; } }
  }
  if (meal !== "mave") for (const f of savedFoods()) {
    const k = sugKey(f.n);
    if (map.has(k)) continue;
    const nums = f.fru != null ? `Fruktose ${String(f.fru).replace(".", ",")} g og glukose ${String(f.glu ?? 0).replace(".", ",")} g pr. 100 g (${(f.src || "").replace(" (gemt)", "")}).` : `Fra ${(f.src || "mine fund").replace(" (gemt)", "")}${f.ing ? `: ${f.ing.slice(0, 200)}` : ""}`;
    map.set(k, { e: { text: f.n, meal, note: nums, kcal: null, date: "", time: "" }, n: 0, at: "" });
  }
  if (meal !== "mave") for (const e of PRESET_DRINKS) { const k = sugKey(e.text); if (!map.has(k)) map.set(k, { e, n: 0, at: "" }); }
  return [...map.values()];
}
function updateSuggest() {
  const q = sugKey(el.what.value);
  sugActive = -1;
  setTyping(q.length > 0);
  if (q.length < 2 || editing) { hideSuggest(); autoFill(); return; }
  const words = q.split(" ");
  const scored = [];
  for (const s of sugIndex()) {
    const t = sugKey(s.e.text);
    if (t === q) continue;
    const tw = t.split(/[\s,()–-]+/);
    if (!words.every((w) => tw.some((x) => x.startsWith(w)))) continue;
    const prefix = t.startsWith(q) ? 2 : tw.some((x) => x.startsWith(words[0])) ? 1 : 0;
    scored.push([prefix, s.n, s.at, s]);
  }
  scored.sort((a, b) => b[0] - a[0] || b[1] - a[1] || (b[2] > a[2] ? 1 : -1));
  sugList = scored.slice(0, 6).map((x) => x[3]);
  if (autoFill()) return updateSuggest();
  drawSuggest();
  if (meal !== "mave" && q.length >= 2) addFoodSuggest(q);
}
// Smart fill while typing: pick the meal (earlier entry with the same name, else key words, else the clock)
// and, for drinks, the size you had last time. Returns true when the meal switched between stomach and food,
// because the suggestion list is built per kind.
const wordRx = (list) => new RegExp(`(?<![\\p{L}])(?:${list.join("|")})(?![\\p{L}])`, "iu");
const DRINK_RX = wordRx(["øl", "ol", "cola", "coca", "pepsi", "fanta", "sprite", "kaffe", "latte", "cappuccino", "espresso", "te", "vand", "danskvand", "sprudelwasser", "sprudelvand", "juice", "saft", "vin", "cider", "sodavand", "smoothie", "kombucha", "mælk", "tonic", "shake", "ipa", "lager", "ale", "bock", "stout", "beer", "wine", "water", "coffee", "tea", "kakao", "cacao", "lemonade", "limonade", "energidrik"]);
const VOL_RX = /\d\s*(?:ml|cl|dl|l)\b/i;
const MAVE_RX = wordRx(["ondt", "smerte", "smerter", "mave", "maven", "oppustet", "oppustethed", "luft", "løs", "diarré", "diarre", "kvalme", "hovedpine", "forstoppet", "forstoppelse", "opkast", "krampe", "kramper", "svimmel", "toilet", "afføring"]);
const stripVol = (t) => t.replace(/[\s,]*\(?(?:\d+\s*x\s*)?\d+(?:[.,]\d+)?\s*(?:ml|cl|dl|l)\b\)?\s*$/i, "").trim();
function autoFill() {
  if (editing || !uiNew()) return false;
  const t = el.what.value.trim();
  const q = sugKey(t);
  const before = meal;
  if (!mealManual) {
    let m = null;
    if (q.length >= 2) {
      const hit = [...entries].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)).find((e) => sugKey(stripVol(e.text)) === sugKey(stripVol(t)));
      if (hit) m = hit.meal;
      else if (MAVE_RX.test(t)) m = "mave";
      else if (DRINK_RX.test(t) || VOL_RX.test(t)) m = "drikke";
      else if (sugList[0] && !sugList[0].tag) m = sugList[0].e.meal; // best match from the diary or the drink presets
    }
    m = m || guessMeal();
    if (m !== meal) { meal = m; renderMeals(); }
  }
  // Same drink as before: use the size from last time until the size is typed by hand.
  const sizeEl = $("size");
  if (meal === "drikke" && (sizeEl.value === "" || autoSize)) {
    let ml = 0;
    if (q.length >= 2 && !VOL_RX.test(t)) {
      const k = sugKey(stripVol(t));
      const hit = [...entries].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)).find((e) => e.meal === "drikke" && sugKey(stripVol(e.text)) === k && volumeOf(e.text) > 0);
      if (hit) ml = volumeOf(hit.text);
    }
    sizeEl.value = ml || "";
    autoSize = !!ml;
    updateOpts();
  }
  return (before === "mave") !== (meal === "mave");
}
// Rows from Frida (at once) and, after a typing pause, USDA / Open Food Facts are added below the diary's own suggestions.
const foodSug = (f, tag) => ({ e: { text: f.n, meal, kcal: null, date: "", time: "",
  note: f.fru != null ? `Fruktose ${String(f.fru).replace(".", ",")} g og glukose ${String(f.glu ?? 0).replace(".", ",")} g pr. 100 g (${tag}).` : `Fra ${tag}${f.ing ? `: ${f.ing.slice(0, 200)}` : ""}` }, n: 0, tag });
var sugSeq = 0;
async function addFoodSuggest(q) {
  const my = ++sugSeq;
  const have = new Set(sugList.map((s) => sugKey(s.e.text)));
  const add = (rows, tag) => {
    if (my !== sugSeq || sugKey(el.what.value) !== q) return;
    for (const f of rows) { const k = sugKey(f.n); if (!have.has(k) && sugList.length < 8) { have.add(k); sugList.push(foodSug(f, tag)); } }
    drawSuggest();
  };
  add(searchSaved(q), "Mine fund");
  add(await searchFoods(q, 4), "Frida");
  if (q.length < 3) return;
  await new Promise((r) => setTimeout(r, 700));
  if (my !== sugSeq || sugKey(el.what.value) !== q) return;
  const { rows } = await fetchOnline(q);
  add(rows.map((f) => ({ ...f, n: f.n })), "online");
}
// A tap within a moment of the list changing was aimed at the old list (the list reorders while typing), so it is ignored.
var sugSig = "", sugChangedAt = 0, sugPickedAt = 0;
// The list disappears on pickup, so the click that follows the tap would land on whatever is underneath
// (a quick-drink button, or the dialog backdrop which closes the form). Swallow it.
window.addEventListener("click", (ev) => { if (Date.now() - sugPickedAt < 600) { ev.stopPropagation(); ev.preventDefault(); } }, true);
function drawSuggest() {
  if (!sugList.length) return hideSuggest();
  const sig = sugList.map((s) => s.e.text).join("|");
  if (sig !== sugSig) { sugSig = sig; sugChangedAt = Date.now(); }
  sugBox.replaceChildren(...sugList.map((s, i) => {
    const li = document.createElement("li");
    li.role = "option";
    li.id = `sug-${i}`;
    const t = document.createElement("span");
    t.textContent = s.e.text;
    const m = document.createElement("small");
    const bits = [s.tag || mealOf(s.e.meal).name];
    if (s.n > 1) bits.push(`${s.n}×`);
    m.textContent = bits.join(" · ");
    li.append(t, m);
    li.addEventListener("pointerdown", (ev) => { ev.preventDefault(); if (Date.now() - sugChangedAt < 400) return; sugPickedAt = Date.now(); pickSuggest(i); });
    return li;
  }));
  sugBox.hidden = false;
  document.getElementById("composer")?.classList.add("has-sug");
}
// While typing a new entry the quick buttons are hidden, so a mistimed tap cannot hit them and the list gets the room.
function setTyping(on) {
  if (editing) return;
  $("quick").hidden = on;
  $("tool-row").hidden = on;
  if (uiNew()) { if (on) $("recent").hidden = true; else renderRecent(); }
}
function hideSuggest() { sugSeq++; document.getElementById("composer")?.classList.remove("has-sug"); if (!sugBox) return; sugBox.hidden = true; sugList = []; sugActive = -1; }
function pickSuggest(i) {
  const s = sugList[i];
  if (!s) return;
  const e = s.e;
  el.what.value = e.text;
  if (e.meal !== meal) { meal = e.meal; if (e.sev) sev = e.sev; renderMeals(); }
  el.kcal.value = e.kcal ?? "";
  el.note.value = e.note || "";
  mealManual = true;
  $("size").value = ""; autoSize = false;
  hideSuggest();
  fitWhat();
  updateKcalHint();
  updateOpts();
  el.save.focus({ preventScroll: true });
}
el.what.addEventListener("input", updateSuggest);
el.what.addEventListener("blur", () => setTimeout(hideSuggest, 120));
el.what.addEventListener("keydown", (e) => {
  if (sugBox.hidden) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    sugActive = (sugActive + (e.key === "ArrowDown" ? 1 : -1) + sugList.length) % sugList.length;
    [...sugBox.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === sugActive)));
  } else if (e.key === "Enter" && sugActive >= 0) { e.preventDefault(); pickSuggest(sugActive); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hideSuggest(); }
});


// ---------- composer (bottom sheet) ----------
const composer = $("composer");
// New entry: the drink buttons are at the top, so the keyboard stays down until the text field is tapped.
// Editing: straight into the text.
function openComposer() {
  if (!composer.open) composer.showModal();
  renderRecent();
  renderMaveExtra();
  // The meals are one sideways row: bring the chosen one into view.
  const on = el.meals.querySelector('[aria-pressed="true"]');
  if (on) el.meals.scrollLeft = Math.max(0, on.offsetLeft - el.meals.offsetLeft - 16);
  fitViewport();
  if (editing || uiNew()) setTimeout(() => { el.what.focus(); fitViewport(); }, 60);
  else { composer.scrollTop = 0; document.activeElement?.blur(); }
}
// The sheet always fits the part of the screen that is visible (the keyboard takes the rest), so the text field
// and Gem stay put and only the suggestions scroll.
function fitViewport() {
  const v = window.visualViewport;
  composer.style.setProperty("--vvh", `${Math.round(v ? v.height : window.innerHeight)}px`);
  composer.style.setProperty("--vvt", `${Math.round(v ? v.offsetTop : 0)}px`);
  if (composer.open && uiNew()) composer.scrollTop = 0;
}
window.visualViewport?.addEventListener("resize", fitViewport);
window.visualViewport?.addEventListener("scroll", fitViewport);
window.addEventListener("orientationchange", fitViewport);
function closeComposer() { if (composer.open) composer.close(); }
$("fab").addEventListener("click", () => {
  resetForm();
  if (uiNew()) { meal = guessMeal(); mealManual = false; renderMeals(); }
  openComposer();
});
$("ui-new").checked = uiNew();
$("ui-new").addEventListener("change", (e) => {
  try { localStorage.setItem("md.ui", e.target.checked ? "ny" : "klassisk"); } catch {}
  applyUi();
  render();
});
$("bottomnav").addEventListener("click", (e) => {
  const b = e.target.closest("[data-nav]");
  if (!b) return;
  const k = b.dataset.nav;
  if (k === "today") { goDay(ymd(new Date())); window.scrollTo({ top: 0, behavior: "smooth" }); }
  else if (k === "patterns") {
    if (openPanel !== "fructose") $("tile-fx").click();
    const d = $("fx-patterns"); if (d) d.open = true;
    $("fructose").scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (k === "week") $("week-btn").click();
  else $("menu-btn").click();
});
composer.addEventListener("click", (e) => { if (e.target === composer) { closeComposer(); } }); // tap outside
composer.addEventListener("close", () => { if (editing) resetForm(); });

// Option chips: time, kcal and note open their own small box.
function toggleOpt(k, force) {
  const box = $(`${k}-box`), btn = $(`opt-${k}`);
  const open = force ?? box.hidden;
  box.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (open && k === "note") el.note.focus();
}
for (const k of ["time", "size", "kcal", "note"]) $(`opt-${k}`).addEventListener("click", () => toggleOpt(k));
function updateOpts() {
  const t = el.time.value;
  $("opt-time-text").textContent = !t ? "Uden tid" : (day === ymd(new Date()) && t === nowHM() ? "Nu" : t.replace(":", "."));
  const typed = el.kcal.value !== "";
  const est = !typed && meal !== "mave" ? kcalOf({ text: el.what.value, meal, kcal: null }) : null;
  $("opt-kcal-text").textContent = typed ? `${el.kcal.value} kcal` : est ? `ca. ${est.kcal} kcal` : "kcal";
  $("opt-kcal").hidden = true;
  const sz = parseMl($("size").value);
  $("opt-size-text").textContent = sz ? `${sz} ml` : "Størrelse";
  $("opt-note-text").textContent = el.note.value.trim() ? "Note ✓" : "Note";
  if (uiNew() && !editing) el.save.textContent = `Gem · ${mealOf(meal).name}${t ? ` · ${t.replace(":", ".")}` : ""}`;
}
el.note.addEventListener("input", updateOpts);
$("size").addEventListener("input", () => { autoSize = false; updateOpts(); });
for (const b of $("size-box").querySelectorAll("[data-ml]")) b.addEventListener("click", () => { $("size").value = b.dataset.ml; updateOpts(); });

// ---------- overview tiles ----------
function tileSet(k, value, sub) {
  $(`t-${k}`).textContent = value;
  $(`t-${k}-sub`).textContent = sub;
}
function pulseView(g, acts) {
  const hrs = (acts || []).map((a) => a.hr).filter(Boolean);
  const avg = hrs.length ? Math.round(hrs.reduce((s, x) => s + x, 0) / hrs.length) : null;
  return { pulse: g?.rhr != null ? `${g.rhr} bpm` : "–", pulseSub: avg ? `Aktivitet gns. ${avg} bpm` : "" };
}
function tileFx(level, text, sub) {
  $("tile-fx").dataset.level = level;
  $("t-fx-text").textContent = text;
  $("t-fx-sub").textContent = sub;
}
let openPanel = null;
document.querySelector(".tiles").addEventListener("click", (e) => {
  const t = e.target.closest(".tile");
  if (!t) return;
  openPanel = openPanel === t.dataset.panel ? null : t.dataset.panel;
  for (const p of document.querySelectorAll(".panel")) p.hidden = p.dataset.panel !== openPanel;
  for (const x of document.querySelectorAll(".tile")) x.classList.toggle("active", x.dataset.panel === openPanel);
});

// ---------- rendering ----------
const fLong = new Intl.DateTimeFormat("da-DK", { weekday: "long", day: "numeric", month: "long" });
const fWdLong = new Intl.DateTimeFormat("da-DK", { weekday: "long" });
const fDate = new Intl.DateTimeFormat("da-DK", { day: "numeric", month: "long", year: "numeric" });
const fWd = new Intl.DateTimeFormat("da-DK", { weekday: "short" });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function goDay(d) {
  day = d;
  if (!editing) setTime(day === ymd(new Date()) ? nowHM() : "");
  render();
}

function render() {
  const today = ymd(new Date());
  // Always one line of title and one of date, so the page doesn't jump between days.
  const dd = parseYmd(day);
  const rel = day === today ? "I dag" : day === shiftDay(today, -1) ? "I går" : day === shiftDay(today, 1) ? "I morgen" : "";
  el.dayname.textContent = rel || cap(fWdLong.format(dd));
  $("daydate").textContent = rel ? cap(fLong.format(dd)) : fDate.format(dd);

  // Week strip (Monday–Sunday around the selected day)
  const counts = {};
  const symDays = new Set();
  for (const e of entries) { counts[e.date] = (counts[e.date] || 0) + 1; if (e.meal === "mave" && e.sev !== "god") symDays.add(e.date); }
  const monday = shiftDay(day, -((parseYmd(day).getDay() + 6) % 7));
  el.week.replaceChildren(...Array.from({ length: 7 }, (_, i) => {
    const s = shiftDay(monday, i), d = parseYmd(s), n = counts[s] || 0;
    const b = document.createElement("button");
    b.type = "button";
    if (s === today) b.classList.add("is-today");
    if (s === day) b.setAttribute("aria-current", "date");
    b.setAttribute("aria-label", `${fLong.format(d)}, ${n} registreringer`);
    const wd = document.createElement("small"); wd.textContent = fWd.format(d).replace(".", "");
    const num = document.createElement("b"); num.textContent = d.getDate();
    const dots = document.createElement("i");
    for (let k = 0; k < Math.min(n, uiNew() ? 1 : 4); k++) dots.append(document.createElement("span"));
    if (uiNew() && symDays.has(s) && dots.firstChild) dots.firstChild.className = "p";
    b.append(wd, num, dots);
    b.dataset.day = s;
    b.addEventListener("click", () => goDay(s));
    return b;
  }));
  markRuns();

  // Timeline for the day
  const list = sortEntries(entries.filter((e) => e.date === day));
  el.count.textContent = list.length ? `${list.length} ${list.length === 1 ? "registrering" : "registreringer"}` : "";
  // Show the last known Garmin numbers for this day at once, so the tiles don't flash while they load.
  const gv = gView.get(day);
  if (gv) {
    tileSet("burned", gv.burned, gv.burnedSub);
    if (gv.burnedHtml) $("t-burned-sub").innerHTML = gv.burnedHtml;
  } else if (garminReady) tileSet("burned", "…", "");
  if (gv) tileSet("pulse", gv.pulse || "–", gv.pulseSub || "");
  else tileSet("pulse", "–", "");
  el.copyDay.hidden = !list.length;
  el.empty.hidden = list.length > 0;
  el.entries.replaceChildren(...(uiNew() ? groupedRows(list) : list.map(entryRow)));
  // New look: Garmin tiles only when Garmin is connected
  $("tile-burned").hidden = $("tile-pulse").hidden = uiNew() && !garminReady;
  renderFructose(list);
  renderQuick();
  renderFluid();
  renderGarmin();
}

const FX_ICON = { lav: "✓", middel: "!", høj: "!!" };
function renderFructose(list) {
  const foods = list.filter((e) => e.meal !== "mave");
  const symptoms = list.filter((e) => e.meal === "mave");
  const box = $("fructose");
  box.hidden = !list.length;
  if (!list.length) { tileFx("ingen", "–", ""); return; }
  const a = assessDay(foods, own);
  tileFx(a.level, { lav: "Lav", middel: "Middel", høj: "Høj", ingen: "–" }[a.level] || "–",
    a.meals.length ? `${a.meals.length} ${a.meals.length === 1 ? "kilde" : "kilder"}` : "ingen kilder");
  box.dataset.level = a.level;
  $("fx-badge").textContent = FX_ICON[a.level] || "";
  $("fx-title").textContent = a.title;
  $("fx-text").textContent = a.text;

  $("fx-items").replaceChildren(...a.meals.map((m) => {
    const li = document.createElement("li");
    const head = document.createElement("strong");
    head.textContent = `${m.entry.time || mealOf(m.entry.meal).name} · ${m.entry.text}`;
    li.append(head);
    if (m.stacked) li.append(fxLine("middel", "Stabling", "Flere kilder i samme måltid lægger sig oven i hinanden."));
    for (const h of m.hits) li.append(fxLine(h.level, h.factor, h.why + (h.portion ? ` (${h.portion})` : "")));
    for (const h of m.small) li.append(fxLine("lav", h.factor, `${cap(h.word)} i lille portion – går ofte fint.`));
    return li;
  }));

  const safe = $("fx-safe");
  safe.hidden = !a.safe.length;
  safe.textContent = a.safe.length ? `Fruktose-venligt: ${a.safe.join(", ")}` : "";

  const sym = $("fx-symptoms");
  sym.hidden = !symptoms.length;
  sym.textContent = symptoms.length
    ? `Helbred: ${symptoms.map((e) => `${e.time ? e.time + " " : ""}${sevName(e.sev).toLowerCase()} – ${e.text}`).join("; ")}`
    : "";

  renderPatterns();
}

function fxLine(level, factor, why) {
  const p = document.createElement("p");
  p.dataset.level = level;
  const tag = document.createElement("span");
  tag.className = "fx-tag";
  tag.textContent = factor;
  p.append(tag, " ", why);
  return p;
}

function renderPatterns() {
  if ($("fx-patterns").open) renderGarminPatterns();
  const p = patterns(entries, day, own);
  const sum = $("fx-pat-sum");
  const list = $("fx-pat-list");
  if (!p.symptomCount) {
    sum.textContent = "Ingen mavesymptomer noteret de sidste 30 dage. Vælg \"Helbred\" når maven driller – så kan appen se, hvilke fødevarer der går forud.";
    list.replaceChildren();
    return;
  }
  sum.textContent = `Mavesymptomer på ${p.symptomDays} af ${p.loggedDays} dage med registreringer. ` +
    "Viser hvor tit en fødevare blev fulgt af symptomer inden for et døgn.";
  const rows = p.list.filter((s) => s.eaten >= 1).slice(0, 8);
  list.replaceChildren(...rows.map((s) => {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = cap(s.word);
    const bar = document.createElement("span");
    bar.className = "bar";
    const fill = document.createElement("i");
    fill.style.width = `${Math.round(s.rate * 100)}%`;
    bar.append(fill);
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = `${s.followed}/${s.eaten}`;
    li.append(name, bar, num);
    li.title = `${s.followed} af ${s.eaten} gange fulgt af mavesymptomer`;
    return li;
  }));
  if (!rows.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "Ingen af dine fruktose-flaggede fødevarer går forud for symptomerne endnu.";
    list.append(li);
  }
}

// ---------- fluid summary ----------
// Groups the day's drinks and adds up the volume written in them ("(330 ml)", "2x750ml").
const FLUID_GROUPS = [
  ["Vand", /\bvand\b|danskvand|sprudelwasser|sprudelvand|sodavand uden/i],
  ["Kaffe og te", /kaffe|\bte\b|latte|cappuccino|espresso/i],
  ["Alkoholfri øl", /øl\b|blå ring|bla ring|leffe|warsteiner|tuborg|carlsberg|alkoholfri|alkofri|pilsner/i],
  ["Sodavand og juice", /sodavand|cola|juice|orangina|tonic|lemonade|saft/i],
];
function fluidGroup(text) {
  for (const [name, re] of FLUID_GROUPS) if (re.test(text)) return name;
  return "Andet";
}

function renderFluid() {
  const drinksToday = entries.filter((e) => e.date === day && e.meal === "drikke");
  const box = $("fluid");
  box.hidden = !drinksToday.length;
  if (!drinksToday.length) { tileSet("fluid", "–", ""); $("t-fluid-bar").style.width = "0"; return; }
  const groups = new Map();
  const missing = [];
  let total = 0;
  for (const e of drinksToday) {
    const ml = volumeOf(e.text);
    if (!ml) { missing.push(e.text); continue; }
    total += ml;
    const g = fluidGroup(e.text);
    const cur = groups.get(g) || { ml: 0, n: 0 };
    cur.ml += ml; cur.n++;
    groups.set(g, cur);
  }
  $("fl-total").textContent = fmtMl(total);
  const need = fluidOf(dayActs);
  $("fl-kcal").textContent = need ? `Aktivitet i dag: ca. +${fmtL(need)} væskebehov (skøn). Garmin-målet tager allerede en del med.` : "";
  const goal = goalFor(day);
  tileSet("fluid", fmtMl(total), goal ? `${Math.round((total / goal) * 100)} % af ${fmtMl(goal)}` : `${drinksToday.length} drikke`);
  $("t-fluid-bar").style.width = goal ? `${Math.min(100, (total / goal) * 100)}%` : "0";
  $("fl-bar").hidden = !goal;
  $("fl-goal").textContent = goal ? `${Math.round((total / goal) * 100)} % af dit mål på ${fmtMl(goal)} fra Garmin` : "";
  if (goal) $("fl-fill").style.width = `${Math.min(100, (total / goal) * 100)}%`;
  $("fl-list").replaceChildren(...[...groups.entries()]
    .sort((a, b) => b[1].ml - a[1].ml)
    .map(([name, g]) => {
      const li = document.createElement("li");
      const n = document.createElement("span");
      n.textContent = name;
      const c = document.createElement("small");
      c.textContent = `${g.n}×`;
      const v = document.createElement("b");
      v.textContent = fmtMl(g.ml);
      li.append(n, c, v);
      return li;
    }));
  const m = $("fl-missing");
  m.hidden = !missing.length;
  m.textContent = missing.length ? `Uden mængde (tælles ikke med): ${missing.join(", ")}` : "";
}

// ---------- Garmin ----------
let garminToken = 0;
let dayActs = [];        // the shown day's Garmin activities (for the fluid panel)
const fmtL = (ml) => `${(ml / 1000).toLocaleString("da-DK", { maximumFractionDigits: 1 })} l`;
// Activity tile: active minutes, distance of run/walk and the estimated extra fluid need.
function activityTile(acts, isToday) {
  const min = acts.reduce((s, a) => s + (a.min || 0), 0);
  const need = fluidOf(acts);
  const dist = runHtml(runOf(acts), walkOf(acts));
  const html = acts.length ? `${dist}${need ? ` <span class="fl-need">+${fmtL(need)} væske</span>` : ""}` : "";
  return { value: min ? `${min} min` : "–", sub: acts.length ? "" : (isToday ? "ingen aktivitet endnu" : "ingen aktivitet"), html };
}
const gView = new Map(); // day -> what the Garmin part of the tiles last showed
function saveGView() {
  gView.set(day, {
    burned: $("t-burned").firstChild?.textContent?.trim() || "–",
    burnedSub: $("t-burned-sub").textContent,
    burnedHtml: $("t-burned-sub").querySelector("em, .fl-need") ? $("t-burned-sub").innerHTML : "",
    pulse: $("t-pulse").textContent, pulseSub: $("t-pulse-sub").textContent,
  });
}

// "Ran this day" line for the burned tile: runner icon, distance and the run's own calories.
const RUN_ICON = '<svg class="run-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.49 5.48c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm-3.6 13.9 1-4.4 2.1 2v6h2v-7.5l-2.1-2 .6-3c1.3 1.5 3.3 2.5 5.5 2.5v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1l-5.2 2.2v4.7h2v-3.4l1.8-.7-1.6 8.1-4.9-1-.4 2 7 1.4z"/></svg>';
const WALK_ICON = '<svg class="run-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7"/></svg>';
const fmtKm = (km) => `${km.toLocaleString("da-DK", { maximumFractionDigits: 1 })} km`;
// Run and walk of the day for the burned tile. One of them: icon, distance and its own kcal.
// Both: icon and distance for each, to fit on one line.
function runHtml(run, walk) {
  const part = (a, icon, label, withKcal) => {
    const bits = [];
    if (a.km) bits.push(fmtKm(a.km));
    if (withKcal && a.kcal != null) bits.push(`${a.kcal.toLocaleString("da-DK")} kcal`);
    const aria = [label, ...bits].join(" ");
    return `<em class="run" aria-label="${aria}">${icon}${bits.join(" · ") || label}</em>`;
  };
  if (run && walk) return `${part(run, RUN_ICON, "Løb", false)} ${part(walk, WALK_ICON, "Gåtur", false)}`;
  if (run) return part(run, RUN_ICON, "Løb", false);
  if (walk) return part(walk, WALK_ICON, "Gåtur", false);
  return "";
}

// Fetch the Garmin numbers for a day the user is about to swipe to, so they are ready.
async function prefetchGarmin(d) {
  const today = ymd(new Date());
  if (!garminReady || !conn || d > today || gView.has(d)) return;
  try {
    const [g, acts] = await Promise.all([daySummary(conn, d, today), activitiesFor(conn, d)]);
    if (!g || gView.has(d)) return;
    const at = activityTile(acts, d === today);
    gView.set(d, { burned: at.value, burnedSub: at.sub, burnedHtml: at.html, ...pulseView(g, acts) });
  } catch {}
}

async function renderGarmin(force = false) {
  const box = $("garmin");
  if (!garminReady || !conn) { box.hidden = true; tileSet("burned", "–", "Garmin ikke forbundet"); return; }
  const today = ymd(new Date());
  if (day > today) { box.hidden = true; tileSet("burned", "–", ""); return; }
  const token = ++garminToken;
  const list = entries.filter((e) => e.date === day);
  box.hidden = false;
  const [g, acts] = await Promise.all([daySummary(conn, day, today, { force }), activitiesFor(conn, day, { force })]);
  if (token !== garminToken) return; // a newer render took over
  dayActs = acts;
  fetchTemps(acts).then((ch) => { if (ch && token === garminToken) renderGarmin(); });
  renderActivities(acts);
  renderFluid();
  markRuns();
  const set = (id, v) => { $(id).textContent = v; };
  const at = activityTile(acts, day === today);
  tileSet("burned", at.value, at.sub);
  if (at.html) $("t-burned-sub").innerHTML = at.html;
  { const pv = pulseView(g, acts); tileSet("pulse", pv.pulse, pv.pulseSub); }
  if (!g) {
    ["g-sleep", "g-stress", "g-bb", "g-rhr", "g-steps"].forEach((id) => set(id, "–"));
    set("g-note", "Ingen Garmin-data for denne dag endnu.");
    saveGView();
    return;
  }
  const isToday = day === today;
  saveGView();
  prefetchGarmin(shiftDay(day, -1)); prefetchGarmin(shiftDay(day, 1));
  if (g.lastSync) {
    const d = new Date(g.lastSync);
    const hm = d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
    const sameDay = ymd(d) === today;
    set("g-sync", `Uret synkroniseret ${sameDay ? "" : d.toLocaleDateString("da-DK", { day: "numeric", month: "short" }) + " "}kl. ${hm}`);
  } else set("g-sync", "");
  set("g-sleep", fmtSleep(g.sleepMin));
  set("g-stress", g.stress != null ? `${g.stress}${g.stressMax != null ? ` (maks ${g.stressMax})` : ""}` : "–");
  set("g-bb", g.bbLow != null && g.bbHigh != null ? `${g.bbLow}–${g.bbHigh}` : "–");
  set("g-rhr", g.rhr != null ? `${g.rhr} bpm` : "–");
  set("g-steps", g.steps != null ? g.steps.toLocaleString("da-DK") : "–");
  set("g-note", `Fra Garmin Connect. Væskebehov ved aktivitet er et skøn ud fra type og varighed (Garmin giver ikke svedtab videre). Tryk på tallet ved en aktivitet for at skrive Garmins eget “Forv. svedtab”. Skønnet lærer af dine tal${learnedCount() ? ` (${learnedCount()} indtastet)` : ""} og tager højde for temperaturen.${isToday ? " Tallene er kun så nye som urets seneste synkronisering – åbn Garmin Connect-appen for at synkronisere nu." : ""}`);
}

// A small runner on the days in the week strip where Garmin has a run.
function markRuns() {
  if (!garminReady) return;
  const runs = runDays();
  for (const b of el.week.children) {
    const km = runs.get(b.dataset.day);
    b.classList.toggle("ran", km != null);
    if (km != null) b.title = `Løb${km ? ` ${km.toLocaleString("da-DK", { maximumFractionDigits: 1 })} km` : ""}`;
    else b.removeAttribute("title");
  }
}

function renderActivities(acts) {
  $("g-acts").hidden = !acts.length;
  $("g-act-list").replaceChildren(...acts.map((a) => {
    const li = document.createElement("li");
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = a.name;
    const sub = document.createElement("small");
    sub.textContent = [a.time, activityType(a.type),
      a.km != null ? `${a.km.toLocaleString("da-DK", { maximumFractionDigits: 2 })} km` : "",
      a.min != null ? `${a.min} min` : "",
      tempOf(a) != null ? `${String(tempOf(a)).replace(".", ",")} °C` : ""].filter(Boolean).join(" · ");
    info.append(name, sub);
    const k = document.createElement("b");
    const need = fluidNeedMl(a);
    const own = sweatOverride(a) != null;
    k.textContent = need ? `+${fmtL(need)}${own ? " ✓" : ""}` : "–";
    k.title = own ? "Dit eget tal fra Garmin Connect" : "Skønnet ekstra væskebehov. Tryk for at skrive Garmins “Forv. svedtab”.";
    k.className = "sweat-edit";
    k.addEventListener("click", () => {
      const v = window.prompt("Garmin Connect “Forv. svedtab” i ml (tom = brug skøn):", sweatOverride(a) ?? "");
      if (v === null) return;
      const n = parseFloat(v.replace(",", "."));
      setSweatOverride(a, Number.isFinite(n) && n > 0 ? n : null);
      renderGarmin();
      renderFluid();
    });
    li.append(info, k);
    return li;
  }));
  if (acts.length > 1) {
    const li = document.createElement("li");
    li.className = "g-act-sum";
    const t = document.createElement("span"); t.textContent = "I alt (væskebehov, skøn)";
    const k = document.createElement("b");
    k.textContent = `+${fmtL(fluidOf(acts))}`;
    li.append(t, k);
    $("g-act-list").append(li);
  }
}

// Sleep and stress on days with and without stomach symptoms (last 30 days).
let garminPatToken = 0;
async function renderGarminPatterns() {
  const wrap = $("fx-pat-garmin");
  if (!garminReady || !$("fx-patterns").open) { wrap.hidden = !garminReady; return; }
  wrap.hidden = false;
  const token = ++garminPatToken;
  const today = ymd(new Date());
  const start = shiftDay(day, -29);
  const days = [...new Set(entries.filter((e) => e.date >= start && e.date <= day && e.date <= today).map((e) => e.date))].sort();
  const symptomDays = new Set(entries.filter((e) => isSymptom(e) && e.date >= start && e.date <= day).map((e) => e.date));
  const text = $("fx-pat-garmin-text");
  const table = $("fx-pat-garmin-table");
  if (!symptomDays.size) { text.textContent = "Når du har noteret mavesymptomer, sammenlignes søvn og stress på dage med og uden symptomer."; table.hidden = true; return; }
  text.textContent = `Henter Garmin-data for ${days.length} dage…`;
  // Symptoms often follow the night before, so a symptom day is compared with that day's sleep (Garmin puts last night's sleep on the day you wake up).
  const rows = [];
  for (const d of days) {
    const g = await daySummary(conn, d, today);
    if (token !== garminPatToken) return;
    if (g) rows.push({ d, g, sym: symptomDays.has(d) });
  }
  const avg = (arr, f) => { const v = arr.map(f).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const A = rows.filter((r) => r.sym), B = rows.filter((r) => !r.sym);
  if (!A.length || !B.length) { text.textContent = "Der skal være både dage med og uden symptomer med Garmin-data, før der kan sammenlignes."; table.hidden = true; return; }
  const metrics = [
    ["Søvn", (r) => r.g.sleepMin, (v) => fmtSleep(Math.round(v))],
    ["Gns. stress", (r) => r.g.stress, (v) => Math.round(v)],
    ["Laveste Body Battery", (r) => r.g.bbLow, (v) => Math.round(v)],
    ["Hvilepuls", (r) => r.g.rhr, (v) => `${Math.round(v)} bpm`],
  ];
  table.tBodies[0].replaceChildren(...metrics.map(([name, f, fmt]) => {
    const tr = document.createElement("tr");
    const a = avg(A, f), b = avg(B, f);
    for (const v of [name, a == null ? "–" : fmt(a), b == null ? "–" : fmt(b)]) {
      const td = document.createElement(tr.children.length ? "td" : "th");
      td.textContent = v;
      tr.append(td);
    }
    return tr;
  }));
  table.hidden = false;
  text.textContent = `Gennemsnit over ${A.length} dage med og ${B.length} dage uden mavesymptomer. Få dage giver usikre tal.`;
}
$("fx-patterns").addEventListener("toggle", renderGarminPatterns);

$("g-refresh").addEventListener("click", async () => {
  const b = $("g-refresh");
  b.disabled = true; b.textContent = "Henter…";
  try { await renderGarmin(true); } finally { b.disabled = false; b.textContent = "Opdater"; }
});

{ const k = $("usda-key"); k.value = getUsdaKey(); k.addEventListener("change", () => { setUsdaKey(k.value); toast(k.value.trim() ? "USDA-nøgle gemt" : "USDA-nøgle fjernet"); }); }
$("hydration-sync").addEventListener("change", (e) => { hydrationSync = e.target.checked; saveSettings(); });

// ---------- own foods (settings stored in Home Assistant) ----------
async function saveOwn(next) {
  own = next; renderOwn(); render();
  await saveSettings();
}

async function saveSettings() {
  const data = { foods: own, drinks, hydrationSync, products, recipes, goals };
  try {
    await PB.saveSettings(data);
  } catch (err) { fail(err); }
}

function renderOwn() {
  const label = { høj: "Tåler ikke", middel: "Tåler lidt", ok: "Tåler fint" };
  el.ownList.replaceChildren(...own.map((o, i) => {
    const li = document.createElement("li");
    li.dataset.level = o.level;
    const w = document.createElement("span");
    w.textContent = o.word;
    const l = document.createElement("small");
    l.textContent = label[o.level] || o.level;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "icon-btn";
    del.setAttribute("aria-label", `Fjern ${o.word}`);
    del.textContent = "✕";
    del.addEventListener("click", () => saveOwn(own.filter((_, k) => k !== i)));
    li.append(w, l, del);
    return li;
  }));
}

el.ownForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const word = el.ownWord.value.trim().toLowerCase();
  if (!word) return;
  const next = own.filter((o) => o.word !== word);
  next.push({ word, level: el.ownLevel.value });
  el.ownWord.value = "";
  saveOwn(next);
});

const ICON = {
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
  del: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};

function iconButton(kind, label, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `icon-act ${kind}`;
  b.innerHTML = ICON[kind];
  b.setAttribute("aria-label", label);
  b.title = label;
  b.addEventListener("click", onClick);
  return b;
}

// ---------- new look: grouped day list, flags, recent, live verdict, stomach details ----------
const FRUCTAN = /(?:^|[^a-zæøå])(hvidløg|forårsløg|rødløg|løg|porre|hvidkål|rødkål|spidskål|grønkål|blomkål|kål|linser|linse|bønner|artiskok|asparges)/i;
const GROUP_ORDER = ["morgen", "frokost", "aften", "snack", "drikke", "mave"];
let drinksOpen = false;

// What a text means for the stomach: worst fructose/sorbitol level plus a short label, and fructan words (onion, cabbage …).
function flagsOf(e) {
  const r = matchText(`${e.text} ${e.note || ""}`, own);
  const rank = { høj: 2, middel: 1 };
  const worst = r.hits.reduce((m, h) => Math.max(m, rank[h.level] || 0), 0);
  const first = r.hits[0];
  const fr = e.text.match(FRUCTAN);
  return { lvl: worst === 2 ? "høj" : worst === 1 ? "middel" : "ok", label: first ? (first.factor || first.word) : "", fructan: fr ? fr[1].toLowerCase() : "" };
}

function pill(text, cls = "") {
  const s = document.createElement("span");
  s.className = `pill ${cls}`.trim();
  s.textContent = text;
  return s;
}

function groupedRows(list) {
  const out = [];
  const by = (k) => list.filter((e) => (GROUP_ORDER.includes(e.meal) ? e.meal : "snack") === k);
  for (const k of GROUP_ORDER) {
    const g = by(k);
    if (!g.length) continue;
    const m = mealOf(k);
    const head = document.createElement("li");
    head.className = "grp-head";
    const name = document.createElement("span");
    name.className = "grp-name";
    name.style.setProperty("--c", m.color);
    name.textContent = m.name;
    head.append(name);
    if (k === "drikke") {
      const ml = g.reduce((s, e) => s + volumeOf(e.text), 0);
      const sum = document.createElement("span");
      sum.className = "grp-sum";
      sum.textContent = `${g.length} stk.${ml ? ` · ${ml >= 1000 ? `${(ml / 1000).toFixed(1).replace(".", ",")} L` : `${ml} ml`}` : ""}`;
      const tog = document.createElement("button");
      tog.type = "button";
      tog.className = "link-btn grp-tog";
      tog.textContent = drinksOpen ? "Skjul ▴" : "Vis alle ▾";
      tog.addEventListener("click", () => { drinksOpen = !drinksOpen; render(); });
      head.append(sum, tog);
    }
    out.push(head);
    for (const e of g) {
      const li = entryRow(e);
      if (k !== "mave") {
        const f = flagsOf(e);
        li.dataset.lvl = f.lvl;
        const body = li.querySelector(".body");
        if (f.lvl !== "ok") body.append(pill(f.label, f.lvl === "høj" ? "hi" : "mid"));
        if (f.fructan) body.append(pill(f.fructan, "fructan"));
        if (f.lvl !== "ok") li.classList.add("flag");
        const dot = document.createElement("i");
        dot.className = "lvl-dot";
        li.insertBefore(dot, li.querySelector(".acts"));
        if (k === "drikke" && !drinksOpen && f.lvl === "ok" && !f.fructan) li.hidden = true;
      }
      out.push(li);
    }
  }
  return out;
}

// One-tap "recent": the last different things you logged (not stomach entries).
// What you usually have around this time of day comes first, then the most recent.
function renderRecent() {
  const box = $("recent");
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const near = (t) => { if (!t) return false; const [h, m] = t.split(":").map(Number); const d = Math.abs(h * 60 + m - nowMin); return Math.min(d, 1440 - d) <= 90; };
  const groups = new Map();
  for (const e of [...entries].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))) {
    if (e.meal === "mave" || !e.text) continue;
    const k = norm(e.text);
    const g = groups.get(k);
    if (!g) groups.set(k, { e, n: near(e.time) ? 1 : 0, i: groups.size });
    else if (near(e.time)) g.n++;
  }
  const items = [...groups.values()].sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 12).map((g) => g.e);
  box.hidden = !uiNew() || !!editing || !items.length;
  $("recent-chips").replaceChildren(...items.map((e) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "rchip";
    b.textContent = e.text.length > 30 ? `${e.text.slice(0, 29)}…` : e.text;
    b.title = e.text;
    b.addEventListener("click", () => recentAdd(e));
    return b;
  }));
}
async function recentAdd(src) {
  const before = new Set(entries.map((x) => x.uid));
  const date = day;
  const entry = { text: src.text, meal: src.meal, time: date === ymd(new Date()) ? nowHM() : "", note: src.note || "", date, kcal: src.kcal ?? null };
  setTimeout(closeComposer, 180);
  try {
    await saveNew(entry);
    toast(`${src.text} +1`, () => {
      const added = entries.find((x) => !before.has(x.uid) && x.date === date && norm(x.text) === norm(src.text));
      if (added) removeEntry(added); else toast("Kunne ikke fortryde – slet den i listen");
    });
  } catch (err) { fail(err); }
}

// Live verdict while typing, from the same rules as the rest of the app.
function updateVerdict() {
  const v = $("verdict");
  const text = el.what.value.trim();
  if (!uiNew() || meal === "mave" || text.length < 3) { v.hidden = true; return; }
  const r = matchText(`${text} ${el.note.value}`, own);
  v.hidden = false;
  if (r.hits.length) {
    v.className = "verdict warn";
    const words = r.hits.map((h) => `${h.word}${h.factor ? ` (${h.factor.toLowerCase()})` : ""}`).join(", ");
    v.textContent = `⚠ ${words}`;
  } else {
    v.className = "verdict ok";
    v.textContent = "✓ Ingen kendte fruktosekilder i teksten";
  }
}
el.what.addEventListener("input", updateVerdict);
el.note.addEventListener("input", updateVerdict);

// Stomach entries: what you feel, toilet visits and what you ate the last 24 hours.
const SYM_TYPES = ["Smerte", "Luft", "Løs mave", "Hård mave", "Kvalme", "Hovedpine"];
let symSel = new Set();
let symWc = null;
function renderMaveExtra() {
  const box = $("mave-extra");
  box.hidden = !(uiNew() && meal === "mave");
  if (box.hidden) return;
  const chip = (label, on, fn) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "rchip"; b.textContent = label;
    b.setAttribute("aria-pressed", String(on));
    b.addEventListener("click", fn);
    return b;
  };
  $("sym-types").replaceChildren(...SYM_TYPES.map((t) => chip(t, symSel.has(t), () => { symSel.has(t) ? symSel.delete(t) : symSel.add(t); renderMaveExtra(); })));
  $("sym-wc").replaceChildren(...[0, 1, 2, 3].map((n) => chip(n === 3 ? "3+" : String(n), symWc === n, () => { symWc = symWc === n ? null : n; renderMaveExtra(); })));
  // TEMP-FEATURE: hurtige temperaturvalg
  $("temp-chips").replaceChildren(...["36,5", "37,0", "37,5", "38,0", "38,5", "39,0"].map((t) => chip(t, tempNum() === parseFloat(t.replace(",", ".")), () => { $("sym-temp").value = t; renderMaveExtra(); })));
  const ref = new Date(`${day}T${el.time.value || nowHM()}:00`).getTime();
  const rows = entries
    .filter((e) => e.meal !== "mave")
    .map((e) => ({ e, ts: new Date(`${e.date}T${e.time || "12:00"}:00`).getTime() }))
    .filter((x) => x.ts <= ref && ref - x.ts <= 24 * 3600 * 1000)
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 8);
  $("lookback").replaceChildren(...(rows.length ? rows : []).map(({ e }) => {
    const li = document.createElement("li");
    const t = document.createElement("time"); t.textContent = e.time || "–";
    const w = document.createElement("span"); w.className = "lb-text"; w.textContent = e.text;
    li.append(t, w);
    const f = flagsOf(e);
    if (f.lvl !== "ok") li.append(pill(f.label, f.lvl === "høj" ? "hi" : "mid"));
    if (f.fructan) li.append(pill(f.fructan, "fructan"));
    return li;
  }));
  if (!rows.length) { const li = document.createElement("li"); li.className = "muted-line"; li.textContent = "Intet registreret det seneste døgn."; $("lookback").append(li); }
}
// TEMP-FEATURE: kropstemperatur (midlertidig). Gyldigt 34–43 °C, komma eller punktum.
function tempNum() {
  const v = parseFloat(($("sym-temp").value || "").replace(",", "."));
  return v >= 34 && v <= 43 ? Math.round(v * 10) / 10 : null;
}
$("sym-temp").addEventListener("input", renderMaveExtra);
function symExtraText(text) {
  const types = [...symSel].map((t) => t.toLowerCase()).join(", ");
  const wc = symWc === null ? "" : `${symWc === 3 ? "3+" : symWc} toiletbesøg`;
  const br = $("sym-bristol").value ? `Bristol ${$("sym-bristol").value}` : "";
  const t = tempNum();
  const temp = t === null ? "" : `Temperatur ${t.toFixed(1).replace(".", ",")} °C`;
  return [text || (types ? types.charAt(0).toUpperCase() + types.slice(1) : ""), text && types ? types : "", wc, br, temp].filter(Boolean).join(" · ");
}

function entryRow(e) {
  const li = document.createElement("li");
  if (e.meal === "mave") li.className = `symptom sev-${e.sev}`;
  const t = document.createElement("time");
  t.textContent = e.time || "–";

  const body = document.createElement("div");
  body.className = "body";
  const text = document.createElement("p");
  text.className = "what";
  text.textContent = e.text;
  // One small line under the text: meal · note
  const meta = document.createElement("p");
  meta.className = "meta";
  const m = mealOf(e.meal);
  const tag = document.createElement("span");
  tag.className = "meal";
  tag.style.setProperty("--c", m.color);
  tag.textContent = e.meal === "mave" ? `${m.name} · ${sevName(e.sev).toLowerCase()}` : m.name;
  meta.append(tag);
  if (e.note) {
    const n = document.createElement("span");
    n.className = "note";
    n.textContent = e.note;
    meta.append(n);
  }
  body.append(text, meta);
  body.classList.add("tappable");
  body.tabIndex = 0;
  body.setAttribute("role", "button");
  body.setAttribute("aria-label", `Vis info om ${e.text}`);
  body.addEventListener("click", (ev) => { if (!ev.target.closest("a")) showInfo(e); });
  body.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); showInfo(e); } });
  if (e.photoThumb) {
    const a = document.createElement("a");
    a.href = e.photoUrl; a.target = "_blank"; a.rel = "noopener";
    const img = document.createElement("img");
    img.className = "thumb"; img.loading = "lazy"; img.alt = "Foto af måltidet"; img.src = e.photoThumb;
    a.append(img);
    body.append(a);
  }

  const acts = document.createElement("div");
  acts.className = "acts";
  acts.append(
    iconButton("edit", `Ret ${e.text}`, () => startEdit(e)),
    iconButton("del", `Slet ${e.text}`, () => removeEntry(e)),
  );
  li.append(t, body, acts);
  return li;
}


// ---------- entry info: tap an entry to see what the app made of it ----------
// Estimates written in the note ("Skøn: ca. 7 g fruktose og 7 g glukose").
function fxNumbers(note) {
  const m = String(note || "").match(/(under|ca\.?|omkring)?\s*([\d.,–-]+)\s*g\s+(?:fri\s+)?fruktose(?:\s+og\s+(?:ca\.?\s*)?([\d.,–-]+)\s*g\s+glukose)?/i);
  if (!m) return {};
  const pre = m[1] ? `${m[1].replace(/\.$/, "").toLowerCase() === "ca" ? "ca." : m[1].toLowerCase()} ` : "";
  return { fru: `${pre}${m[2].replace(/[.,]$/, "")} g`, glu: m[3] ? `ca. ${m[3].replace(/[.,]$/, "")} g` : "" };
}
function showInfo(e) {
  $("info-title").textContent = e.text;
  const body = $("info-body");
  const rows = document.createElement("dl");
  rows.className = "info-rows";
  const add = (k, v) => {
    if (!v) return;
    const d = document.createElement("div"), dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = k; dd.textContent = v;
    d.append(dt, dd); rows.append(d);
  };
  const m = mealOf(e.meal);
  add("Tid", `${cap(fLong.format(parseYmd(e.date)))}${e.time ? ` kl. ${e.time}` : ""}`);
  add("Måltid", e.meal === "mave" ? `${m.name} · ${sevName(e.sev).toLowerCase()}` : m.name);
  const vol = e.meal === "drikke" ? volumeOf(e.text) : 0;
  add("Mængde", vol ? fmtMl(vol) : "");
  const n = fxNumbers(e.note);
  add("Fruktose (skøn)", n.fru);
  add("Glukose (skøn)", n.glu);
  add("Note", e.note);
  const parts = [rows];

  if (e.meal !== "mave") {
    const r = matchText(`${e.text}\n${e.note || ""}`, own);
    const h = document.createElement("h4");
    h.textContent = "Fruktosevurdering";
    parts.push(h);
    if (!r.hits.length && !r.small.length) {
      const p = document.createElement("p");
      p.className = "muted-line";
      p.textContent = "Ingen fruktosekilder fundet i teksten.";
      parts.push(p);
    }
    for (const x of r.hits) parts.push(fxLine(x.level, x.factor, x.why + (x.portion ? ` (${x.portion})` : "")));
    for (const x of r.small) parts.push(fxLine("lav", x.factor, `${cap(x.word)} i lille portion – går ofte fint.`));
    if (r.safe.length) {
      const p = document.createElement("p");
      p.className = "fx-safe";
      p.textContent = `Fruktose-venligt: ${r.safe.join(", ")}`;
      parts.push(p);
    }
  }

  const acts = document.createElement("div");
  acts.className = "info-acts";
  const ed = document.createElement("button");
  ed.type = "button"; ed.textContent = "Ret";
  ed.addEventListener("click", () => { $("info-dlg").close(); startEdit(e); });
  const del = document.createElement("button");
  del.type = "button"; del.textContent = "Slet";
  del.addEventListener("click", () => { $("info-dlg").close(); removeEntry(e); });
  acts.append(ed, del);
  parts.push(acts);

  body.replaceChildren(...parts);
  if (!$("info-dlg").open) $("info-dlg").showModal();
}
$("info-close").addEventListener("click", () => $("info-dlg").close());
$("info-dlg").addEventListener("click", (ev) => { if (ev.target === $("info-dlg")) $("info-dlg").close(); });

// ---------- UI wiring ----------
// The arrows in the header move a whole week (same weekday); swiping and the weekday strip move by day.
el.prev.addEventListener("click", () => goDay(shiftDay(day, -7)));
el.next.addEventListener("click", () => { const t = shiftDay(day, 7), today = ymd(new Date()); goDay(t > today ? (day < today ? today : t) : t); });
el.today.addEventListener("click", () => goDay(ymd(new Date())));

el.copyDay.addEventListener("click", async () => {
  const list = sortEntries(entries.filter((e) => e.date === day));
  try { await navigator.clipboard.writeText(dayText(cap(fLong.format(parseYmd(day))), list.map((e) => ({ ...e, kcal: null })))); toast("Kopieret"); }
  catch { toast("Kunne ikke kopiere"); }
});

el.menuBtn.addEventListener("click", () => {
  el.connectedTo.textContent = `Forbundet til ${auth?.data.hassUrl || ""}`;
  renderDbSettings();
  el.menu.showModal();
});

// ---------- database: PocketBase ----------
function renderDbSettings() {
  const onPb = !!PB.who();
  $("db-status").textContent = onPb
    ? `Dagbogen ligger i PocketBase (${PB.pbUrl()}) som ${PB.who()}. Home Assistant bruges kun til login og Garmin.`
    : "Log ind på PocketBase for at se og skrive i dagbogen.";
  $("pb-form").hidden = onPb;
  $("pb-on").hidden = !onPb;
  if (!$("pb-url").value) $("pb-url").value = PB.pbUrl() || "https://db.amsteiner.dk";
}
$("pb-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("pb-msg");
  msg.textContent = "Logger ind…";
  try {
    await PB.login($("pb-url").value, $("pb-email").value.trim(), $("pb-password").value);
    $("pb-password").value = "";
    await subscribe();
    msg.textContent = "";
    renderDbSettings();
  } catch (err) {
    console.error(err);
    msg.textContent = err?.status === 400 ? "Forkert e-mail eller adgangskode."
      : err?.status === 0 ? "Kunne ikke nå PocketBase. Tjek adressen, og at serveren kører."
      : `Det lykkedes ikke: ${err?.message || err}`;
  }
});
$("pb-off").addEventListener("click", async () => {
  if (!confirm("Log ud af PocketBase på denne enhed? Dagbogen bliver liggende på serveren.")) return;
  if (unsubscribe) { try { await unsubscribe(); } catch {} unsubscribe = null; }
  PB.logout();
  entries = []; render();
  renderDbSettings();
});
el.menuClose.addEventListener("click", () => el.menu.close());
el.logout.addEventListener("click", async () => {
  if (!confirm("Log ud på denne enhed?")) return;
  try { if (!store.get(LS.llt)) await auth?.revoke(); } catch {}
  try { conn?.close(); } catch {}
  store.set(LS.tokens, null); store.set(LS.llt, null);
  el.menu.close();
  showSetup();
});

function setStatus(s) {
  el.status.className = `status ${s}`;
  el.status.title = s === "online" ? "Live" : "Offline – genforbinder…";
}

let toastTimer;
function toast(msg, undo = null) {
  el.toastMsg.textContent = msg;
  undoFn = undo;
  el.toastUndo.hidden = !undo;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; undoFn = null; }, undo ? 6000 : 2800);
}
el.toastUndo.addEventListener("click", () => {
  const fn = undoFn;
  undoFn = null;
  el.toast.hidden = true;
  if (fn) fn();
});

// ---------- calories ----------
// Typed kcal wins. Otherwise: a quick drink with known kcal (scaled by volume),
// else the automatic estimate from the text. Returns { kcal, est, parts } or null.
function kcalOf(e) {
  if (e.meal === "mave") return null;
  if (e.kcal != null) return { kcal: e.kcal, est: false, parts: [] };
  const text = e.text || "";
  const d = drinks.find((x) => x.kcal != null && isDrink(text, x.name));
  if (d) {
    const ml = volumeOf(text);
    const k = d.ml && ml ? (d.kcal * ml) / d.ml : d.kcal;
    return { kcal: Math.round(k), est: true, parts: [{ name: d.name, kcal: Math.round(k) }] };
  }
  const est = estimateKcal(text);
  return est ? { kcal: est.kcal, est: true, parts: est.parts } : null;
}

// ---------- calorie lookup ----------
function openKcal() {
  el.kcalPanel.hidden = false;
  el.kcalQ.value = el.what.value.trim();
  showKcalResults(builtinMatches(el.kcalQ.value), el.kcalQ.value ? "" : "Skriv hvad du spiste, eller søg herunder.");
}
el.kcalFind.addEventListener("click", () => (el.kcalPanel.hidden ? openKcal() : (el.kcalPanel.hidden = true)));
el.kcalClose.addEventListener("click", () => { el.kcalPanel.hidden = true; });
el.kcalQ.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); runKcalSearch(); } });
el.kcalGo.addEventListener("click", runKcalSearch);
async function runKcalSearch() {
  const q = el.kcalQ.value.trim();
  if (!q) return;
  const local = builtinMatches(q);
  showKcalResults(local, "Søger i Open Food Facts…");
  try {
    const products = await searchProducts(q);
    showKcalResults([...local, ...products], products.length ? "" : "Ingen produkter fundet i Open Food Facts.");
  } catch {
    showKcalResults(local, "Open Food Facts svarer ikke lige nu – prøv igen om lidt.");
  }
}

function showKcalResults(results, status) {
  el.kcalStatus.textContent = status || (results.length ? "Tryk + for at lægge til. Du kan lægge flere sammen." : "Intet fundet – søg på et produkt eller skriv kcal selv.");
  el.kcalResults.replaceChildren(...results.map((r) => {
    const li = document.createElement("li");
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = r.name;
    const sub = document.createElement("small");
    sub.textContent = r.kcal100 != null
      ? `${r.brand ? r.brand + " · " : ""}${r.kcal100} kcal/100 ${r.unit}`
      : `${r.portion} · ${fmtKcal(r.kcal)} · skøn`;
    info.append(name, sub);
    const amtWrap = document.createElement("span");
    amtWrap.className = "size-field";
    const amt = document.createElement("input");
    amt.type = "number"; amt.inputMode = "decimal"; amt.min = "0";
    const isProduct = r.kcal100 != null;
    amt.step = isProduct ? "1" : "0.5";
    amt.value = isProduct ? (r.serving || 100) : 1;
    amt.setAttribute("aria-label", isProduct ? `Mængde i ${r.unit}` : "Antal portioner");
    const u = document.createElement("small"); u.textContent = isProduct ? r.unit : "×";
    amtWrap.append(amt, u);
    const add = document.createElement("button");
    add.type = "button";
    add.className = "primary";
    add.textContent = "+";
    add.setAttribute("aria-label", `Læg ${r.name} til`);
    add.addEventListener("click", () => {
      const a = parseFloat(String(amt.value).replace(",", ".")) || 0;
      const k = isProduct ? (r.kcal100 * a) / 100 : r.kcal * a;
      const cur = parseFloat(el.kcal.value) || 0;
      el.kcal.value = Math.round(cur + k);
      updateKcalHint();
      el.kcalStatus.textContent = `+${Math.round(k)} kcal – i alt ${fmtKcal(cur + k)}`;
    });
    li.append(info, amtWrap, add);
    return li;
  }));
}

// ---------- quick drinks ----------
// A quick drink is logged as "<name> (<size>)", e.g. "Kaffe (200 ml)".
const fmtMl = (ml) => (ml >= 1000 ? `${String(+(ml / 1000).toFixed(2)).replace(".", ",")} l` : `${ml} ml`);
const drinkText = (d) => (d.ml ? `${d.name} (${fmtMl(d.ml)})` : d.name);
const norm = (t) => t.trim().toLowerCase();
// Does an entry's text belong to this drink type? ("Kaffe", "Kaffe (200 ml)", "kaffe (1 l)")
const isDrink = (text, name) => { const t = norm(text), n = norm(name); return t === n || t.startsWith(n + " ("); };
// Volume in ml from a text like "Vand (500 ml)", "Kaffe, 2x750ml", "Øl 33 cl", "1,5 l"
function volumeOf(text) {
  const m = text.toLowerCase().match(/(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(ml|cl|dl|l)\b/);
  if (!m) return 0;
  const n = parseFloat(m[2].replace(",", ".")) * ({ ml: 1, cl: 10, dl: 100, l: 1000 }[m[3]]);
  return Math.round(n * (m[1] ? +m[1] : 1));
}
let editingDrinks = false;

function renderQuick() {
  const todays = entries.filter((e) => e.date === day && e.meal === "drikke");
  const total = todays.reduce((s, e) => s + volumeOf(e.text), 0);
  el.quickTotal.textContent = total ? `${day === ymd(new Date()) ? "I dag" : "Denne dag"}: ${fmtMl(total)}` : "Tryk for at tilføje én";
  el.quickEdit.textContent = editingDrinks ? "" : "Ret";
  el.quickEdit.hidden = editingDrinks;
  el.quickDrinks.hidden = editingDrinks;
  el.quickEditor.hidden = !editingDrinks;
  if (editingDrinks) return;
  // Same buttons as last time: only update the counts, so the row doesn't flicker or jump when changing day.
  const sig = JSON.stringify(drinks.map((d) => [d.name, d.ml, d.kcal]));
  if (el.quickDrinks.dataset.sig === sig && el.quickDrinks.children.length === drinks.length + 1) {
    drinks.forEach((d, i) => {
      const b = el.quickDrinks.children[i];
      const n = todays.filter((e) => isDrink(e.text, d.name)).length;
      b.setAttribute("aria-label", `Tilføj ${drinkText(d)}${n ? `, ${n} i dag` : ""}`);
      let c = b.querySelector("b");
      if (n) {
        if (!c) { c = document.createElement("b"); b.querySelector("i").before(c); }
        if (c.textContent !== `×${n}`) c.textContent = `×${n}`;
      } else c?.remove();
    });
    return;
  }
  el.quickDrinks.dataset.sig = sig;
  el.quickDrinks.replaceChildren(
    ...drinks.map((d) => {
      const n = todays.filter((e) => isDrink(e.text, d.name)).length;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "qd";
      b.setAttribute("aria-label", `Tilføj ${drinkText(d)}${n ? `, ${n} i dag` : ""}`);
      const label = document.createElement("span");
      label.textContent = d.name;
      b.append(label);
      if (d.ml) { const sz = document.createElement("small"); sz.textContent = fmtMl(d.ml); b.append(sz); }
      if (n) { const c = document.createElement("b"); c.textContent = `×${n}`; b.append(c); }
      const plus = document.createElement("i");
      plus.textContent = "+";
      plus.setAttribute("aria-hidden", "true");
      b.append(plus);
      b.addEventListener("click", () => quickAdd(d, b));
      return b;
    }),
    (() => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "qd qd-new";
      b.textContent = "＋ Ny";
      b.addEventListener("click", () => { el.quickNew.hidden = false; el.quickNewName.focus(); });
      return b;
    })(),
  );
}

async function quickAdd(d, btn) {
  const before = new Set(entries.map((e) => e.uid));
  const date = day;
  const text = drinkText(d);
  const entry = { text, meal: "drikke", time: date === ymd(new Date()) ? nowHM() : "", note: "", date, kcal: d.kcal ?? null };
  // No kcal set for this drink: leave it to the automatic estimate.
  btn?.classList.add("pop");
  setTimeout(() => btn?.classList.remove("pop"), 250);
  setTimeout(() => { if (!editingDrinks && el.quickNew.hidden) closeComposer(); }, 180);
  const sendWater = garminReady && hydrationSync && d.ml;
  const stamp = `${date}T${entry.time || "12:00"}:00`;
  try {
    await saveNew(entry);
    if (sendWater) addHydration(conn, d.ml, stamp).catch(() => toast("Kunne ikke sende væske til Garmin"));
    toast(`${text} +1`, () => {
      const added = entries.find((e) => !before.has(e.uid) && e.date === date && e.meal === "drikke" && norm(e.text) === norm(text));
      if (added) removeEntry(added); else toast("Kunne ikke fortryde – slet den i listen");
      if (sendWater) addHydration(conn, -d.ml, stamp).catch(() => {});
    });
  } catch (err) { fail(err); }
}

const parseMl = (v) => { const n = Math.round(parseFloat(String(v).replace(",", "."))); return n > 0 ? n : null; };
const parseKcal = (v) => { const n = Math.round(parseFloat(String(v).replace(",", "."))); return n >= 0 ? n : null; };

el.quickNew.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = el.quickNewName.value.trim();
  if (!name) return;
  const ml = parseMl(el.quickNewSize.value);
  const kcal = parseKcal(el.quickNewKcal.value);
  el.quickNewName.value = ""; el.quickNewSize.value = ""; el.quickNewKcal.value = "";
  el.quickNew.hidden = true;
  const i = drinks.findIndex((d) => norm(d.name) === norm(name) && d.ml === ml);
  if (i === -1) { drinks = [...drinks, { name, ml, kcal }]; renderQuick(); saveSettings(); }
});
el.quickNewCancel.addEventListener("click", () => { el.quickNew.hidden = true; el.quickNewName.value = ""; el.quickNewSize.value = ""; });

// ---------- edit drink types: rename, size, order, delete ----------
el.quickEdit.addEventListener("click", () => { editingDrinks = true; el.quickNew.hidden = true; renderDrinkEditor(); renderQuick(); });
el.quickEditDone.addEventListener("click", () => {
  editingDrinks = false;
  // Read the inputs back; empty names are dropped.
  const next = [...el.quickEditList.children].map((li) => ({
    name: li.querySelector(".qe-name").value.trim(),
    ml: parseMl(li.querySelector(".qe-size").value),
    kcal: parseKcal(li.querySelector(".qe-kcal").value),
  })).filter((d) => d.name);
  const changed = JSON.stringify(next) !== JSON.stringify(drinks);
  drinks = next;
  renderQuick();
  if (changed) { saveSettings(); toast("Drikkevarer gemt"); }
});

function renderDrinkEditor() {
  el.quickEditList.replaceChildren(...drinks.map((d, i) => {
    const li = document.createElement("li");
    const name = document.createElement("input");
    name.className = "qe-name"; name.type = "text"; name.value = d.name;
    name.setAttribute("aria-label", "Navn");
    const sizeWrap = document.createElement("span");
    sizeWrap.className = "size-field";
    const size = document.createElement("input");
    size.className = "qe-size"; size.type = "number"; size.inputMode = "numeric"; size.min = "0"; size.step = "1";
    size.placeholder = "–"; size.value = d.ml || "";
    size.setAttribute("aria-label", `Størrelse for ${d.name} i ml`);
    const unit = document.createElement("small"); unit.textContent = "ml";
    sizeWrap.append(size, unit);
    const kWrap = document.createElement("span");
    kWrap.className = "size-field";
    const kc = document.createElement("input");
    kc.className = "qe-kcal"; kc.type = "number"; kc.inputMode = "numeric"; kc.min = "0"; kc.step = "1";
    kc.placeholder = "–"; kc.value = d.kcal ?? "";
    kc.setAttribute("aria-label", `Kalorier for ${d.name}`);
    const ku = document.createElement("small"); ku.textContent = "kcal";
    kWrap.append(kc, ku);
    kWrap.hidden = true;   // kcal is no longer shown; the stored value is kept
    const up = document.createElement("button");
    up.type = "button"; up.className = "icon-btn"; up.textContent = "↑"; up.disabled = i === 0;
    up.setAttribute("aria-label", `Flyt ${d.name} op`);
    up.addEventListener("click", () => { const prev = li.previousElementSibling; if (prev) { prev.before(li); syncUp(); } });
    const del = document.createElement("button");
    del.type = "button"; del.className = "icon-btn danger"; del.textContent = "✕";
    del.setAttribute("aria-label", `Slet ${d.name}`);
    del.addEventListener("click", () => { li.remove(); syncUp(); });
    li.append(name, sizeWrap, kWrap, up, del);
    return li;
  }));
}
// Disable the ↑ on the first row after moves/deletes.
function syncUp() {
  [...el.quickEditList.children].forEach((li, i) => { li.querySelector("button").disabled = i === 0; });
}

// Swipe left/right anywhere on the day to change day (not on rows that scroll sideways).
// Like a carousel: the next or previous day is drawn beside the current one and both follow the finger.
{
  const main = $("main");
  const GAP = 16;
  const parts = () => [main.querySelector(".overview"), main.querySelector(".quick"), main.querySelector(".log")].filter(Boolean);
  let peek = null, peekDir = 0;

  // Draw a neighbouring day as a copy without ids: render it, copy it, render today's day back.
  // It all happens before the screen repaints, so nothing flickers.
  function buildPeek(dir) {
    dropPeek();
    const keep = day, ps = parts();
    day = shiftDay(keep, dir);
    render();
    const box = document.createElement("div");
    box.className = "peek";
    box.setAttribute("aria-hidden", "true");
    for (const p of parts()) box.append(p.cloneNode(true));
    box.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    day = keep;
    render();
    const first = ps[0], last = ps[ps.length - 1];
    const w = first.offsetWidth;
    box.style.top = `${first.offsetTop}px`;
    box.style.left = `${first.offsetLeft + dir * (w + GAP)}px`;
    box.style.width = `${w}px`;
    box.style.height = `${last.offsetTop + last.offsetHeight - first.offsetTop}px`;
    main.append(box);
    peek = box; peekDir = dir;
  }
  function dropPeek() { peek?.remove(); peek = null; peekDir = 0; }
  function move(x, anim) {
    for (const p of [...parts(), peek].filter(Boolean)) {
      p.style.transition = anim ? "transform .22s cubic-bezier(.2,.7,.3,1)" : "none";
      p.style.transform = `translateX(${x}px)`;
    }
  }

  // Pointer events with capture: drawing the neighbour day replaces the element under the finger,
  // and with plain touch events the rest of the gesture would then be lost (the day got stuck halfway).
  let sx = 0, sy = 0, dx = 0, t0 = 0, mode = null, on = false, busy = false, pid = null;
  main.addEventListener("pointerdown", (e) => {
    on = e.pointerType === "touch" && e.isPrimary && !busy && !e.target.closest(".scroll-row, .quick-drinks, input, select, textarea, dialog, .g-table");
    if (!on) return;
    sx = e.clientX; sy = e.clientY; dx = 0; t0 = Date.now(); mode = null; pid = e.pointerId;
  });
  main.addEventListener("pointermove", (e) => {
    if (!on || e.pointerId !== pid) return;
    const x = e.clientX - sx, y = e.clientY - sy;
    if (!mode && (Math.abs(x) > 10 || Math.abs(y) > 10)) {
      mode = Math.abs(x) > Math.abs(y) * 1.5 ? "h" : "v";
      if (mode === "h") { try { main.setPointerCapture(pid); } catch {} } else { on = false; return; }
    }
    if (mode !== "h") return;
    dx = x;
    const dir = dx < 0 ? 1 : -1;
    if (dir !== peekDir) buildPeek(dir);
    move(dx, false);
  });
  const finish = (cancel) => {
    if (!on) return;
    on = false;
    try { main.releasePointerCapture(pid); } catch {}
    if (mode !== "h" || !peek) { if (peek) dropPeek(); move(0, false); return; }
    const w = parts()[0].offsetWidth + GAP;
    const flick = Math.abs(dx) > 40 && Math.abs(dx) / Math.max(1, Date.now() - t0) > 0.4;
    busy = true;
    if (cancel || (Math.abs(dx) < w * 0.3 && !flick)) {
      move(0, true);
      setTimeout(() => { dropPeek(); busy = false; }, 230);
      return;
    }
    const dir = peekDir;
    move(-dir * w, true);
    setTimeout(() => {
      move(0, false);
      dropPeek();
      goDay(shiftDay(day, dir));
      busy = false;
    }, 230);
  };
  main.addEventListener("pointerup", () => finish(false));
  main.addEventListener("pointercancel", () => finish(true));
  // Only our own capture ending counts: taking over the touch from the element under the finger
  // also fires this event there, and it bubbles up here.
  main.addEventListener("lostpointercapture", (e) => { if (on && e.target === main) finish(false); });
}

// Refresh when the phone brings the app back from the background.
// Away a long time (and not mid-entry): reload the whole app, which also picks up a new version.
// Away a short while: reconnect, reload the diary and Garmin, and jump to today if the date changed.
let hiddenAt = 0, hiddenDay = null;
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "hidden") { hiddenAt = Date.now(); hiddenDay = day === ymd(new Date()) ? day : null; return; }
  if (!hiddenAt) return;
  const away = Date.now() - hiddenAt;
  hiddenAt = 0;
  if (away < 15000) return;
  if (away > 5 * 60000 && !composer.open && !document.querySelector("#menu[open]")) { location.reload(); return; }
  if (hiddenDay && hiddenDay !== ymd(new Date())) goDay(ymd(new Date()));
  try {
    if (conn && !conn.connected) conn.reconnect(true);
    else if (conn) await subscribe();
  } catch {}
  render();
  if (garminReady) renderGarmin(true).catch(() => {});
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

renderMeals();
resetForm();
start();

// ---------- tools: scan, label, food check, recipe ----------
// A tool fills the composer; you check it and press Gem.
function fillComposer({ text, kcal, note, meal: m }) {
  if (!composer.open) { resetForm(); openComposer(); }
  if (m) { meal = m; renderMeals(); }
  el.what.value = text;
  el.kcal.value = kcal ?? "";
  if (note) el.note.value = note;
  requestAnimationFrame(fitWhat);
  updateKcalHint();
  updateOpts();
  el.save.focus();
}
// ---------- photo of a meal: snap now, fill in later ----------
// Saves an entry at once (now, with the meal guessed from the clock) with the photo on it.
// Open it with the pencil later to write what it was; the app estimates the rest.
async function photoBlob(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Billedet kunne ikke gøres mindre"))), "image/jpeg", 0.82));
}
$("photo-btn").addEventListener("click", () => $("photo-in").click());
$("photo-in").addEventListener("change", async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = "";
  if (!f) return;
  try {
    const now = new Date();
    const entry = {
      date: ymd(now), time: nowHM(),
      meal: guessMeal(), text: "Måltid (foto) – ret og beskriv", note: "", kcal: null,
      photoFile: await photoBlob(f),
    };
    const r = await PB.add(entry);
    closeComposer();
    if (day !== entry.date) goDay(entry.date);
    toast(r.photo ? "Foto gemt – tryk på blyanten for at beskrive det" : "Gemt, men PocketBase mangler fotofeltet – importér pocketbase/collections.json igen");
  } catch (err) { fail(err); }
});

// Frida powers the kcal estimate for foods the portion list lacks; estimates refresh once it has loaded.
loadFoods().then(() => { if (entries.length) render(); });
initTools({
  own: () => own,
  products: () => products,
  recipes: () => recipes,
  toast: (m) => toast(m),
  fill: fillComposer,
  saveProduct: async (code, p) => { products = { ...products, [code]: p }; await saveSettings(); },
  saveRecipe: async (r) => { recipes = [...recipes.filter((x) => x.name !== r.name), r]; await saveSettings(); },
  deleteRecipe: async (name) => { recipes = recipes.filter((x) => x.name !== name); await saveSettings(); },
});

initWeek({
  entries: () => entries,
  own: () => own,
  conn: () => conn,
  garminReady: () => garminReady,
  kcalOf, volumeOf,
  goDay,
});

// ---------- hydration goal per day ----------
// Today: Garmin's live goal. Earlier days: the stored goal for that day (never today's).
function goalFor(d) {
  if (!garminReady) return null;
  if (d === ymd(new Date())) {
    const live = hydrationGoal();
    if (live && live > (goals[d] || 0)) rememberGoal(d, live);
    return live || goals[d] || null;
  }
  return goals[d] || null;
}
let goalSaveTimer = null;
function rememberGoal(d, ml) {
  goals = { ...goals, [d]: Math.round(ml) };
  clearTimeout(goalSaveTimer);
  goalSaveTimer = setTimeout(() => saveSettings(), 3000);
}
async function syncGoals() {
  try {
    const hist = await goalHistory(conn, 14);
    let changed = false;
    for (const [d, ml] of Object.entries(hist)) {
      if (Math.round(ml) > (goals[d] || 0)) { goals = { ...goals, [d]: Math.round(ml) }; changed = true; }
    }
    if (changed) { await saveSettings(); render(); }
  } catch (e) { console.warn("goal history", e); }
}
