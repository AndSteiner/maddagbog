// Maddagbog — a tiny food diary backed by a Home Assistant to-do list.
// Each meal is one to-do item:
//   summary     = what you ate/drank
//   due         = date and (optionally) time of the meal
//   description = meal type on the first line, optional note on the lines after
// Storage and sync are handled entirely by Home Assistant over its WebSocket API.

import {
  getAuth,
  createConnection,
  createLongLivedTokenAuth,
  ERR_HASS_HOST_REQUIRED,
  ERR_INVALID_AUTH,
  ERR_CANNOT_CONNECT,
} from "https://cdn.jsdelivr.net/npm/home-assistant-js-websocket@9/+esm";
import { assessDay } from "./fructose.js";
import { MEALS, mealOf, parseItem, toServiceData, sortEntries, ymd, parseYmd, shiftDay, dayText } from "./diary.js";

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
  menu: $("menu"), listSelect: $("list-select"), connectedTo: $("connected-to"),
  logout: $("logout"), menuClose: $("menu-close"),
  toast: $("toast"), toastMsg: $("toast-msg"), toastUndo: $("toast-undo"),
};

// ---------- state ----------
let conn = null;
let auth = null;
let entityId = store.get(LS.entity) || "todo.maddagbog";
let entries = [];        // parsed items: { uid, text, date, time, meal, note }
let unsubscribe = null;
let day = ymd(new Date());
let meal = guessMeal();
let editing = null;      // entry being edited
let undoEntry = null;    // last deleted entry, for "Fortryd"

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
  conn.addEventListener("ready", () => { setStatus("online"); subscribe(); });
  conn.addEventListener("disconnected", () => setStatus("offline"));
  conn.addEventListener("reconnect-error", (_c, err) => {
    if (err === ERR_INVALID_AUTH) handleAuthError(err);
  });
  setStatus("online");
  showMain();
  await loadLists();
  await subscribe();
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

// ---------- lists ----------
async function loadLists() {
  const states = await conn.sendMessagePromise({ type: "get_states" });
  const lists = states.filter((s) => s.entity_id.startsWith("todo."));
  if (!lists.some((s) => s.entity_id === entityId)) {
    const guess = lists.find((s) => /mad|food|diary|dagbog/i.test(s.entity_id + (s.attributes.friendly_name || "")));
    if (guess) entityId = guess.entity_id;
    else toast(`Fandt ikke listen ${entityId} – vælg en liste under ⋯`);
  }
  el.listSelect.innerHTML = "";
  for (const s of lists) {
    const opt = document.createElement("option");
    opt.value = s.entity_id;
    opt.textContent = s.attributes.friendly_name || s.entity_id;
    opt.selected = s.entity_id === entityId;
    el.listSelect.append(opt);
  }
}

async function subscribe() {
  if (unsubscribe) { try { await unsubscribe(); } catch {} unsubscribe = null; }
  unsubscribe = await conn.subscribeMessage(
    (event) => { entries = (event.items || []).map(parseItem).filter((e) => e.date); render(); },
    { type: "todo/item/subscribe", entity_id: entityId },
  );
}

// ---------- actions ----------
const callTodo = (service, data) =>
  conn.sendMessagePromise({
    type: "call_service", domain: "todo", service,
    service_data: data, target: { entity_id: entityId },
  });

async function addEntry(entry) {
  try { await callTodo("add_item", toServiceData(entry)); toast("Gemt"); }
  catch (err) { fail(err); }
}

async function updateEntry(old, entry) {
  entries = entries.map((e) => (e.uid === old.uid ? { ...entry, uid: old.uid } : e)); render();
  const data = toServiceData(entry);
  const { item, ...rest } = data;
  try { await callTodo("update_item", { item: old.uid, rename: item, ...rest }); toast("Rettet"); }
  catch (err) { fail(err); }
}

async function removeEntry(entry) {
  entries = entries.filter((e) => e.uid !== entry.uid); render();
  try {
    await callTodo("remove_item", { item: entry.uid });
    undoEntry = entry;
    toast("Slettet", true);
  } catch (err) { fail(err); }
}

function fail(err) {
  console.error(err);
  toast(err?.message || "Kunne ikke gemme – tjek forbindelsen");
  subscribe().catch(() => {});
}

// ---------- form ----------
function renderMeals() {
  el.meals.replaceChildren(...MEALS.map((m) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.style.setProperty("--c", m.color);
    b.textContent = m.name;
    b.setAttribute("aria-pressed", String(m.key === meal));
    b.addEventListener("click", () => { meal = m.key; renderMeals(); });
    return b;
  }));
}

function resetForm() {
  if (editing) { meal = guessMeal(); renderMeals(); }
  editing = null;
  el.what.value = "";
  el.note.value = "";
  el.time.value = day === ymd(new Date()) ? nowHM() : "";
  el.save.textContent = "Gem";
  el.cancelEdit.hidden = true;
}

function startEdit(entry) {
  editing = entry;
  meal = entry.meal;
  renderMeals();
  el.time.value = entry.time;
  el.what.value = entry.text;
  el.note.value = entry.note;
  el.save.textContent = "Gem ændring";
  el.cancelEdit.hidden = false;
  el.form.scrollIntoView({ behavior: "smooth", block: "start" });
  el.what.focus({ preventScroll: true });
}

el.form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = el.what.value.trim();
  if (!text) { el.what.focus(); return toast("Skriv hvad du spiste"); }
  const entry = { text, meal, time: el.time.value, note: el.note.value.trim(), date: editing ? editing.date : day };
  if (editing) updateEntry(editing, entry); else addEntry(entry);
  resetForm();
});
el.what.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") el.form.requestSubmit();
});
el.cancelEdit.addEventListener("click", resetForm);

// ---------- rendering ----------
const fLong = new Intl.DateTimeFormat("da-DK", { weekday: "long", day: "numeric", month: "long" });
const fWd = new Intl.DateTimeFormat("da-DK", { weekday: "short" });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function goDay(d) {
  day = d;
  if (!editing) el.time.value = day === ymd(new Date()) ? nowHM() : "";
  render();
}

function render() {
  const today = ymd(new Date());
  el.dayname.textContent = day === today ? "I dag" : day === shiftDay(today, -1) ? "I går" : cap(fLong.format(parseYmd(day)));
  el.today.hidden = day === today;

  // Week strip (Monday–Sunday around the selected day)
  const counts = {};
  for (const e of entries) counts[e.date] = (counts[e.date] || 0) + 1;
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
    for (let k = 0; k < Math.min(n, 4); k++) dots.append(document.createElement("span"));
    b.append(wd, num, dots);
    b.addEventListener("click", () => goDay(s));
    return b;
  }));

  // Timeline for the day
  const list = sortEntries(entries.filter((e) => e.date === day));
  el.count.textContent = list.length ? `${list.length} ${list.length === 1 ? "registrering" : "registreringer"}` : "Dagens måltider";
  el.copyDay.hidden = !list.length;
  el.empty.hidden = list.length > 0;
  el.entries.replaceChildren(...list.map(entryRow));
  renderFructose(list);
}

const FX_ICON = { lav: "✓", middel: "!", høj: "!!" };
function renderFructose(list) {
  const a = assessDay(list);
  const box = $("fructose");
  box.hidden = !list.length;
  if (!list.length) return;
  box.dataset.level = a.level;
  $("fx-badge").textContent = FX_ICON[a.level] || "";
  $("fx-title").textContent = a.title;
  $("fx-text").textContent = a.text;
  $("fx-items").replaceChildren(...a.items.map(({ entry, hits }) => {
    const li = document.createElement("li");
    const head = document.createElement("strong");
    head.textContent = `${entry.time || mealOf(entry.meal).name} · ${entry.text}`;
    li.append(head);
    for (const h of hits) {
      const p = document.createElement("p");
      p.dataset.level = h.level;
      const tag = document.createElement("span");
      tag.className = "fx-tag";
      tag.textContent = h.factor;
      p.append(tag, " ", h.why);
      li.append(p);
    }
    return li;
  }));
}

function entryRow(e) {
  const li = document.createElement("li");
  const t = document.createElement("time");
  t.textContent = e.time || "–";
  const body = document.createElement("div");
  const m = mealOf(e.meal);
  const tag = document.createElement("span");
  tag.className = "meal";
  tag.style.setProperty("--c", m.color);
  tag.textContent = m.name;
  const text = document.createElement("p");
  text.textContent = e.text;
  body.append(tag, text);
  if (e.note) {
    const n = document.createElement("p");
    n.className = "note";
    n.textContent = e.note;
    body.append(n);
  }
  const acts = document.createElement("div");
  acts.className = "acts";
  const edit = document.createElement("button");
  edit.textContent = "Ret";
  edit.addEventListener("click", () => startEdit(e));
  const del = document.createElement("button");
  del.textContent = "Slet";
  del.className = "danger";
  del.addEventListener("click", () => removeEntry(e));
  acts.append(edit, del);
  body.append(acts);
  li.append(t, body);
  return li;
}

// ---------- UI wiring ----------
el.prev.addEventListener("click", () => goDay(shiftDay(day, -1)));
el.next.addEventListener("click", () => goDay(shiftDay(day, 1)));
el.today.addEventListener("click", () => goDay(ymd(new Date())));

el.copyDay.addEventListener("click", async () => {
  const list = sortEntries(entries.filter((e) => e.date === day));
  try { await navigator.clipboard.writeText(dayText(cap(fLong.format(parseYmd(day))), list)); toast("Kopieret"); }
  catch { toast("Kunne ikke kopiere"); }
});

el.menuBtn.addEventListener("click", () => {
  el.connectedTo.textContent = `Forbundet til ${auth?.data.hassUrl || ""}`;
  el.menu.showModal();
});
el.menuClose.addEventListener("click", () => el.menu.close());
el.listSelect.addEventListener("change", async () => {
  entityId = el.listSelect.value;
  store.set(LS.entity, entityId);
  await subscribe();
});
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
function toast(msg, undo = false) {
  el.toastMsg.textContent = msg;
  el.toastUndo.hidden = !undo;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; undoEntry = null; }, undo ? 6000 : 2800);
}
el.toastUndo.addEventListener("click", () => {
  if (undoEntry) addEntry(undoEntry);
  undoEntry = null;
  el.toast.hidden = true;
});

// Resubscribe when the phone wakes the app back up.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && conn?.connected) { subscribe().catch(() => {}); render(); }
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

renderMeals();
resetForm();
start();
