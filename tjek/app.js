// Tjek: look up a food, a dish or an ingredient list and see the fruktose verdict. No login, works offline.
// The rules and the data are the same files the Maddagbog uses (../fructose.js, ../foods.js, ../foods.json).
import { assessFood, searchFoods, loadFoods, LEVEL_TEXT, fxGrams, fmtGrams } from "../foods.js?v=100";
import { initInstall } from "../install.js?v=1";
import { fetchOnline, searchSaved, saveFound, unsaveFound, isSaved, rowAssess, srcNote, getUsdaKey, setUsdaKey } from "../online.js?v=100";

const $ = (id) => document.getElementById(id);
const round = (n) => Math.round(n);
const LS_RECENT = "tjek.recent";

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== "list") e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
}
const put = (e, ...kids) => e.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
const dot = (level) => h("span", { class: "fx-dot", "data-level": level, title: LEVEL_TEXT[level].label });

function verdict(a) {
  const t = LEVEL_TEXT[a.level];
  const reasons = a.reasons.map((r) => h("li", { "data-level": r.level }, h("b", {}, r.word), ` · ${r.factor}. `, r.why));
  return h("div", { class: "verdict", "data-level": a.level },
    h("div", { class: "verdict-head" }, h("span", { class: "fx-dot" }), h("b", {}, t.label)),
    h("p", {}, a.reasons.length ? "" : t.text),
    reasons.length ? h("ul", {}, reasons) : null,
    a.numbers && a.numbers.why ? h("p", { class: "muted-line" }, `Tal: ${a.numbers.why}`) : null,
  );
}

// ---------- recent searches ----------
const recent = () => { try { return JSON.parse(localStorage.getItem(LS_RECENT)) || []; } catch { return []; } };
function remember(text) {
  const t = text.trim();
  if (t.length < 2) return;
  try { localStorage.setItem(LS_RECENT, JSON.stringify([t, ...recent().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8))); } catch {}
  drawRecent();
}
function drawRecent() {
  const list = recent();
  put($("recent"), list.map((t) => h("button", { type: "button", class: "chip", onclick: () => { $("q").value = t; run(); } }, t)));
}

// ---------- search ----------
let seq = 0;
async function run() {
  const text = $("q").value.trim();
  const my = ++seq;
  $("recent").hidden = !!text;
  if (!text) {
    put($("out"), h("p", { class: "muted-line" }, "Skriv en fødevare, en ret eller en hel ingrediensliste, og få en vurdering ud fra fri fruktose og sorbitol."), keyBox());
    return;
  }
  const list = await searchFoods(text, 12);
  if (my !== seq) return;
  const mine = searchSaved(text);
  const a = assessFood(text, [], list.length === 1 && !mine.length ? list[0] : null);
  const item = (f) => {
    const fa = rowAssess(assessFood, f, [], 100);
    return h("li", {}, h("button", { type: "button", onclick: () => openDetail(f) }, dot(fa.level), h("span", {}, f.n), h("small", {}, f.fru != null ? `fruktose ${String(f.fru).replace(".", ",")} g` : (f.src || ""))));
  };
  const on = h("div", { class: "online-out" }, text.length >= 3 ? h("p", { class: "muted-line small" }, "Søger online…") : null);
  put($("out"),
    verdict(a),
    mine.length ? h("h4", { class: "tool-sub" }, "Mine fund") : null,
    mine.length ? h("ul", { class: "food-list" }, mine.map(item)) : null,
    list.length ? h("h4", { class: "tool-sub" }, "I Frida (fruktose pr. 100 g)") : null,
    h("ul", { class: "food-list" }, list.map(item)),
    on,
    keyBox(),
    h("p", { class: "muted-line small foot" }, "Vurderer kun fri fruktose og sorbitol. Tal fra Frida, DTU Fødevareinstituttet, og online fra USDA og Open Food Facts."),
  );
  if (text.length < 3) return;
  await new Promise((r) => setTimeout(r, 500));
  if (my !== seq) return;
  const { rows, note } = await fetchOnline(text);
  if (my !== seq) return;
  on.replaceChildren(
    rows.length ? h("h4", { class: "tool-sub" }, "Online (USDA og Open Food Facts)") : null,
    rows.length ? h("ul", { class: "food-list" }, rows.map(item)) : null,
    note ? h("p", { class: "muted-line small" }, note) : null,
  );
}

// USDA key field, shown under every result and on the empty screen (kept in this phone's storage only).
function keyBox() {
  const keyIn = h("input", { type: "text", value: getUsdaKey(), placeholder: "Bruger USDA's demo-nøgle, hvis tom", autocomplete: "off", "aria-label": "USDA-nøgle" });
  keyIn.addEventListener("change", () => setUsdaKey(keyIn.value));
  return h("details", { class: "online-set" }, h("summary", {}, "Online-søgning: USDA-nøgle"),
    h("p", { class: "muted-line small" }, "Søger også i USDA og Open Food Facts. Din egen gratis USDA-nøgle (fdc.nal.usda.gov/api-key-signup) lægges her. Den gemmes kun på denne telefon."), keyIn);
}

// ---------- one food ----------
function openDetail(f, push = true) {
  remember(f.n.split(",")[0]);
  const g = h("input", { type: "number", inputMode: "decimal", min: "0", step: "any", value: 100, "aria-label": "Gram" });
  const vBox = h("div", {});
  const kc = h("b", { class: "tool-total" });
  const refresh = () => {
    const grams = parseFloat(String(g.value).replace(",", ".")) || 0;
    vBox.replaceChildren(verdict(rowAssess(assessFood, f, [], grams)));
    const x = fxGrams(f, grams);
    kc.textContent = x ? `fruktose ${fmtGrams(x.fru)} · glukose ${fmtGrams(x.glu)}${f.sor != null ? ` · sorbitol ${fmtGrams(x.sor)}` : ""}` : "";
  };
  g.addEventListener("input", refresh);
  const facts = [["Fruktose", f.fru], ["Glukose", f.glu], ["Sorbitol", f.sor]]
    .map(([l, v]) => h("div", {}, h("dt", {}, l), h("dd", {}, v == null ? "–" : `${String(v).replace(".", ",")} g`)));
  put($("detail-view"), h("div", { class: "detail" },
    h("button", { type: "button", class: "link-btn back", onclick: () => history.back() }, "‹ Tilbage"),
    h("h2", {}, f.n),
    vBox,
    h("div", { class: "tool-amount" }, h("label", { class: "tool-label" }, "Mængde", h("span", { class: "size-field" }, g, h("small", {}, "g"))), kc),
    h("h4", { class: "tool-sub" }, "Pr. 100 g"),
    h("dl", { class: "g-stats" }, facts),
    h("p", { class: "muted-line small foot" }, srcNote(f)),
    f.src ? (() => {
      const b = h("button", { type: "button", onclick: () => { if (isSaved(f.n)) { unsaveFound(f.n); b.textContent = "☆ Gem i mine fund"; } else { saveFound(f); b.textContent = "★ Gemt i mine fund"; } } }, isSaved(f.n) ? "★ Gemt i mine fund" : "☆ Gem i mine fund");
      return b;
    })() : null,
  ));
  refresh();
  $("search-view").hidden = true;
  $("detail-view").hidden = false;
  window.scrollTo(0, 0);
  if (push) history.pushState({ detail: f.n }, "");
}
function closeDetail() {
  $("detail-view").hidden = true;
  $("search-view").hidden = false;
}
addEventListener("popstate", closeDetail);

// ---------- start ----------
$("q").addEventListener("input", () => { clearTimeout($("q")._t); $("q")._t = setTimeout(run, 180); });
$("q").addEventListener("keydown", (e) => { if (e.key === "Enter") { remember($("q").value); $("q").blur(); } });
drawRecent();
loadFoods().then(run);
initInstall("Tjek");

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).then(() => { $("offline").hidden = false; }).catch(() => {});
}
