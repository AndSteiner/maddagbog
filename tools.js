// Tools that work without asking anyone: scan a barcode, read a label photo,
// check a food for fructose and calculate a recipe. Results go into the normal composer.
import { assessFood, searchFoods, loadFoods, LEVEL_TEXT } from "./foods.js?v=65";
import { parseLabel } from "./label.js?v=65";
import { parseRecipe, withCook, kcalForCook } from "./recipeparse.js?v=65";
import { COOK_FACTOR } from "./units.js?v=65";

let api = null;              // hooks from app.js
const dlg = () => document.getElementById("tool");
const body = () => document.getElementById("tool-body");
const LS_DRAFT = "md.recipeDraft";

export function initTools(hooks) {
  api = hooks;
  for (const b of document.querySelectorAll("[data-tool]")) {
    b.addEventListener("click", () => ({ scan: openScan, lookup: openLookup, recipe: openRecipe })[b.dataset.tool]());
  }
  document.getElementById("tool-close").addEventListener("click", closeTool);
  dlg().addEventListener("close", stopCamera);
  dlg().addEventListener("click", (e) => { if (e.target === dlg()) closeTool(); });
}

// ---------- small DOM helpers ----------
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
const num = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
const round = (n) => Math.round(n);
const put = (e, ...kids) => e.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));

function show(title, ...kids) {
  document.getElementById("tool-title").textContent = title;
  put(body(), ...kids);
  if (!dlg().open) dlg().showModal();
  dlg().scrollTop = 0;
}
function closeTool() { stopCamera(); if (dlg().open) dlg().close(); }

// Verdict box: colored label, explanation, and the reasons behind it.
function verdict(a) {
  const t = LEVEL_TEXT[a.level];
  const reasons = a.reasons.map((r) => h("li", { "data-level": r.level }, h("b", {}, r.word), ` · ${r.factor}. `, r.why));
  return h("div", { class: "verdict", "data-level": a.level },
    h("div", { class: "verdict-head" }, h("span", { class: "fx-dot" }), h("b", {}, t.label)),
    h("p", {}, a.reasons.length ? "" : t.text),
    reasons.length ? h("ul", {}, reasons) : null,
    a.numbers && a.numbers.why ? h("p", { class: "muted-line" }, `Frida: ${a.numbers.why}`) : null,
  );
}
const dot = (level) => h("span", { class: "fx-dot", "data-level": level, title: LEVEL_TEXT[level].label });

// ======================================================================
// Scan a barcode
// ======================================================================
let stream = null;
let scanTimer = null;
let pickTarget = null;       // set while a product is being picked for a recipe: (row) => void

async function openScan(pick = null) {
  pickTarget = typeof pick === "function" ? pick : null;
  const status = h("p", { class: "muted-line", id: "scan-status" }, "Starter kameraet…");
  const video = h("video", { class: "scan-video", playsInline: true, muted: true, autoplay: true });
  const code = h("input", { type: "text", inputMode: "numeric", placeholder: "Eller skriv stregkoden", "aria-label": "Stregkode" });
  const go = () => { const c = code.value.replace(/\D/g, ""); if (c.length >= 8) found(c); };
  code.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
  show("Scan vare",
    h("div", { class: "scan-box" }, video, h("i", { class: "scan-line" })),
    status,
    h("div", { class: "tool-inline" }, code, h("button", { type: "button", onclick: go }, "Søg")),
    labelButton("📄 Foto af etiket i stedet"),
  );
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
    video.srcObject = stream;
    await video.play().catch(() => {});
    const detector = await barcodeDetector();
    status.textContent = "Hold stregkoden inden for rammen.";
    const tick = async () => {
      if (!stream) return;
      try {
        const codes = await detector.detect(video);
        const c = codes.find((x) => /^\d{8,14}$/.test(x.rawValue));
        if (c) { navigator.vibrate?.(60); return found(c.rawValue); }
      } catch {}
      scanTimer = setTimeout(tick, 250);
    };
    tick();
  } catch (err) {
    console.warn(err);
    status.textContent = "Kameraet kunne ikke startes. Skriv stregkoden, eller tag et foto af etiketten.";
  }
}

async function barcodeDetector() {
  const formats = ["ean_13", "ean_8", "upc_a", "upc_e"];
  if ("BarcodeDetector" in window) {
    try {
      const ok = await window.BarcodeDetector.getSupportedFormats();
      if (ok.includes("ean_13")) return new window.BarcodeDetector({ formats });
    } catch {}
  }
  const m = await import("https://cdn.jsdelivr.net/npm/barcode-detector@2.3.1/dist/es/pure.js");
  return new m.BarcodeDetector({ formats });
}

function stopCamera() {
  clearTimeout(scanTimer);
  if (stream) { for (const t of stream.getTracks()) t.stop(); stream = null; }
}

async function found(code) {
  stopCamera();
  show("Scan vare", h("p", { class: "muted-line" }, `Slår ${code} op…`));
  const saved = api.products()[code];
  if (saved) return productView({ ...saved, code, source: "gemt" });
  try {
    const p = await offProduct(code);
    if (p) return productView(p);
    notFound(code, "Varen findes ikke i Open Food Facts.");
  } catch {
    notFound(code, "Open Food Facts svarer ikke lige nu.");
  }
}

function notFound(code, why) {
  show("Scan vare",
    h("p", {}, why),
    h("p", { class: "muted-line" }, "Tag et foto af næringsindhold og ingredienser, så læser appen etiketten og husker varen næste gang."),
    labelButton("📄 Foto af etiket", code),
    h("button", { type: "button", class: "link-btn", onclick: () => productView({ code, name: "", unit: "g", ingredients: "", source: "manuel" }) }, "Skriv det selv"),
  );
}

async function offProduct(code) {
  const fields = "code,product_name,product_name_da,brands,nutriments,quantity,product_quantity,serving_quantity,ingredients_text_da,ingredients_text,ingredients_text_en";
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${fields}`, { signal: ctrl.signal });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (!j.product || j.status === 0) return null;
    const p = j.product, n = p.nutriments || {};
    let kcal100 = n["energy-kcal_100g"] ?? n["energy-kcal"];
    if (kcal100 == null && n.energy_100g != null) kcal100 = n.energy_100g / 4.184;
    const liquid = /\b(ml|cl|l)\b/i.test(p.quantity || "");
    const size = num(p.product_quantity);
    return {
      code, source: "Open Food Facts",
      name: p.product_name_da || p.product_name || "",
      brand: Array.isArray(p.brands) ? p.brands.join(", ") : (p.brands || "").split(",")[0],
      kcal100: kcal100 == null ? null : Math.round(+kcal100 * 10) / 10,
      unit: liquid ? "ml" : "g",
      size: size ? round(size) : null,
      serving: num(p.serving_quantity),
      ingredients: p.ingredients_text_da || p.ingredients_text || p.ingredients_text_en || "",
    };
  } finally { clearTimeout(t); }
}

// ======================================================================
// Read a label photo (OCR on the phone)
// ======================================================================
function labelButton(text, code = null) {
  const file = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
  file.addEventListener("change", () => { if (file.files[0]) readLabel(file.files[0], code); });
  return h("span", {}, file, h("button", { type: "button", class: "wide", onclick: () => { stopCamera(); file.click(); } }, text));
}

let tesseract = null;
// OCR a photo on the phone (Tesseract.js, Danish + English). → recognised text
async function ocrText(fileObj, status, bar) {
  if (!tesseract) tesseract = (await import("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js")).default;
  const worker = await tesseract.createWorker(["dan", "eng"], 1, {
    logger: (m) => {
      if (m.status === "recognizing text") { status.textContent = "Læser billedet…"; bar.style.width = `${round(m.progress * 100)}%`; }
    },
  });
  const img = await shrink(fileObj);
  const { data } = await worker.recognize(img);
  await worker.terminate();
  return data.text || "";
}

async function readLabel(fileObj, code) {
  const status = h("p", { class: "muted-line" }, "Indlæser tekstgenkendelse (første gang tager det lidt)…");
  const bar = h("i", {});
  show("Læs etiket", h("div", { class: "progress" }, bar), status);
  try {
    const text = await ocrText(fileObj, status, bar);
    const p = parseLabel(text);
    productView({ code, name: "", source: "label", ...p, size: p.size?.amount ?? null, unit: p.size?.unit || p.unit, raw: text });
  } catch (err) {
    console.warn(err);
    show("Læs etiket", h("p", {}, "Etiketten kunne ikke læses. Prøv igen tættere på og med mere lys, eller skriv tallene selv."),
      labelButton("📄 Prøv igen", code),
      h("button", { type: "button", class: "link-btn", onclick: () => productView({ code, name: "", unit: "g", ingredients: "", source: "manuel" }) }, "Skriv det selv"));
  }
}

// Phone photos are huge; 1600 px on the long side is plenty for OCR and much faster.
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = h("canvas", { width: round(bmp.width * s), height: round(bmp.height * s) });
  const ctx = c.getContext("2d");
  ctx.filter = "grayscale(1) contrast(1.4)";
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

// ======================================================================
// A product: verdict, editable facts, amount → composer
// ======================================================================
function productView(p) {
  const nameIn = h("input", { type: "text", value: p.name || "", placeholder: "Navn på varen", "aria-label": "Navn" });
  const kcalIn = h("input", { type: "number", inputMode: "decimal", min: "0", step: "any", value: p.kcal100 ?? "", "aria-label": "kcal pr. 100" });
  const unitSel = h("select", { "aria-label": "Enhed" }, h("option", { value: "g" }, "g"), h("option", { value: "ml" }, "ml"));
  unitSel.value = p.unit === "ml" ? "ml" : "g";
  const ingIn = h("textarea", { rows: 3, value: p.ingredients || "", placeholder: "Ingredienser", "aria-label": "Ingredienser" });
  const sizeIn = h("input", { type: "number", inputMode: "numeric", min: "0", step: "1", value: p.size ?? "", placeholder: "–", "aria-label": "Pakkens størrelse" });
  const amtIn = h("input", { type: "number", inputMode: "decimal", min: "0", step: "any", value: p.size || p.serving || 100, "aria-label": "Mængde" });
  const vBox = h("div", {});
  const total = h("b", { class: "tool-total" });
  const chips = h("div", { class: "tchips" });
  const unitTxt = () => unitSel.value;

  const refresh = () => {
    const a = assessFood(`${nameIn.value} ${ingIn.value}`, api.own());
    vBox.replaceChildren(verdict(a));
    const k = num(kcalIn.value), amt = num(amtIn.value);
    total.textContent = k != null && amt != null ? `${round((k * amt) / 100)} kcal` : "– kcal";
    const size = num(sizeIn.value);
    const opts = [];
    if (size) opts.push(["Hele", size], ["½", size / 2], ["⅓", size / 3]);
    if (p.serving && p.serving !== size) opts.push(["Portion", p.serving]);
    opts.push(["100", 100]);
    chips.replaceChildren(...opts.map(([l, v]) => h("button", { type: "button", onclick: () => { amtIn.value = round(v); refresh(); } }, `${l}${l === "100" ? ` ${unitTxt()}` : ""}`)));
  };
  for (const x of [nameIn, kcalIn, ingIn, sizeIn, amtIn]) x.addEventListener("input", refresh);
  unitSel.addEventListener("change", refresh);

  const use = async () => {
    const name = nameIn.value.trim();
    if (!name) { nameIn.focus(); return api.toast("Giv varen et navn"); }
    const k = num(kcalIn.value), amt = num(amtIn.value);
    const item = { name, brand: p.brand || "", kcal100: k, unit: unitTxt(), size: num(sizeIn.value), ingredients: ingIn.value.trim(), serving: p.serving || null };
    if (p.code && (p.source !== "Open Food Facts" || edited(p, item))) await api.saveProduct(p.code, item);
    const kcal = k != null && amt != null ? round((k * amt) / 100) : null;
    const amount = amt != null ? ` (${round(amt)} ${item.unit})` : "";
    const per = k != null ? `${k} kcal/100 ${item.unit}` : "";
    const note = [per, item.ingredients ? `Ingredienser: ${item.ingredients.slice(0, 240)}` : ""].filter(Boolean).join(". ");
    if (pickTarget) {
      const cb = pickTarget; pickTarget = null;
      return cb(withCook({ n: `${name}${item.brand && !name.toLowerCase().includes(item.brand.toLowerCase()) ? ` (${item.brand})` : ""}`, k, g: amt ?? 100, own: true, ing: item.ingredients, pack: true }));
    }
    closeTool();
    api.fill({ text: `${name}${item.brand && !name.toLowerCase().includes(item.brand.toLowerCase()) ? ` (${item.brand})` : ""}${amount}`, kcal, note, meal: item.unit === "ml" ? "drikke" : null });
  };

  const src = { "Open Food Facts": "Fra Open Food Facts", gemt: "Gemt af dig", label: "Læst fra etiketten – tjek tallene", manuel: "Skriv selv" }[p.source] || "";
  show(p.name || "Ny vare",
    h("p", { class: "muted-line" }, [src, p.code ? `Stregkode ${p.code}` : ""].filter(Boolean).join(" · ")),
    vBox,
    h("label", { class: "tool-label" }, "Navn", nameIn),
    h("div", { class: "tool-grid" },
      h("label", { class: "tool-label" }, "kcal pr. 100", h("span", { class: "tool-inline" }, kcalIn, unitSel)),
      h("label", { class: "tool-label" }, "Pakke", h("span", { class: "size-field" }, sizeIn, h("small", {}, unitTxt()))),
    ),
    h("label", { class: "tool-label" }, "Ingredienser", ingIn),
    h("div", { class: "tool-amount" },
      h("label", { class: "tool-label" }, "Du spiser/drikker", h("span", { class: "size-field" }, amtIn, h("small", {}, unitTxt()))),
      total,
    ),
    chips,
    h("button", { type: "button", class: "primary wide", onclick: use }, pickTarget ? "Brug i opskriften" : "Brug i dagbogen"),
    p.raw ? h("details", { class: "tool-raw" }, h("summary", {}, "Tekst fra billedet"), h("pre", {}, p.raw)) : null,
  );
  refresh();
  if (!nameIn.value) setTimeout(() => nameIn.focus(), 50);
}
const edited = (p, i) => (p.name || "") !== i.name || (p.kcal100 ?? null) !== i.kcal100 || (p.ingredients || "") !== i.ingredients;

// ======================================================================
// Check a food
// ======================================================================
function openLookup(initial = "") {
  const q = h("input", { type: "search", enterKeyHint: "search", placeholder: "F.eks. abrikos, kål, grøn karry", value: initial, "aria-label": "Fødevare" });
  const out = h("div", { class: "lookup-out" });
  let seq = 0;
  const run = async () => {
    const text = q.value.trim();
    const my = ++seq;
    if (!text) { out.replaceChildren(h("p", { class: "muted-line" }, "Skriv en fødevare, en ret eller en ingrediensliste.")); return; }
    const list = await searchFoods(text, 12);
    if (my !== seq) return;
    const a = assessFood(text, api.own(), list.length === 1 ? list[0] : null);
    put(out,
      verdict(a),
      list.length ? h("h4", { class: "tool-sub" }, "I Frida (kcal pr. 100 g)") : null,
      h("ul", { class: "food-list" }, list.map((f) => {
        const fa = assessFood(f.n, api.own(), f, 100);
        return h("li", {}, h("button", { type: "button", onclick: () => foodView(f) }, dot(fa.level), h("span", {}, f.n), h("small", {}, `${round(f.k)} kcal`)));
      })),
    );
  };
  q.addEventListener("input", () => { clearTimeout(q._t); q._t = setTimeout(run, 200); });
  show("Tjek fødevare", q, out, h("p", { class: "muted-line small" }, "Vurderer kun fri fruktose og sorbitol. Tal fra Frida, DTU Fødevareinstituttet."));
  loadFoods().then(run);
  setTimeout(() => q.focus(), 50);
}

function foodView(f) {
  const g = h("input", { type: "number", inputMode: "decimal", min: "0", step: "any", value: 100, "aria-label": "Gram" });
  const vBox = h("div", {});
  const kc = h("b", { class: "tool-total" });
  const refresh = () => {
    const grams = num(g.value) || 0;
    vBox.replaceChildren(verdict(assessFood(f.n, api.own(), f, grams)));
    kc.textContent = `${round((f.k * grams) / 100)} kcal`;
  };
  g.addEventListener("input", refresh);
  const facts = [["Fruktose", f.fru], ["Glukose", f.glu], ["Sorbitol", f.sor]]
    .map(([l, v]) => h("div", {}, h("dt", {}, l), h("dd", {}, v == null ? "–" : `${String(v).replace(".", ",")} g`)));
  show(f.n,
    vBox,
    h("div", { class: "tool-amount" }, h("label", { class: "tool-label" }, "Mængde", h("span", { class: "size-field" }, g, h("small", {}, "g"))), kc),
    h("button", { type: "button", class: "primary wide", onclick: () => {
      const grams = num(g.value) || 0;
      closeTool();
      api.fill({ text: `${f.n} (${round(grams)} g)`, kcal: round((f.k * grams) / 100), note: "" });
    } }, "Brug i dagbogen"),
    h("h4", { class: "tool-sub" }, "Pr. 100 g"),
    h("dl", { class: "g-stats" }, h("div", {}, h("dt", {}, "Energi"), h("dd", {}, `${round(f.k)} kcal`)), facts),
    h("button", { type: "button", class: "link-btn", onclick: () => openLookup(f.n.split(",")[0]) }, "‹ Tilbage"),
  );
  refresh();
}

// ======================================================================
// Recipe calculator
// ======================================================================
const emptyDraft = () => ({ name: "", rows: [], portions: 4, eaten: 1 });
let draft = null;
const saveDraft = () => { try { localStorage.setItem(LS_DRAFT, JSON.stringify(draft)); } catch {} };

function openRecipe() {
  if (!draft) { try { draft = JSON.parse(localStorage.getItem(LS_DRAFT)) || emptyDraft(); } catch { draft = emptyDraft(); } }
  loadFoods();
  renderRecipe();
}

function renderRecipe() {
  const nameIn = h("input", { type: "text", value: draft.name, placeholder: "Rettens navn, f.eks. kåldolmer", "aria-label": "Rettens navn" });
  nameIn.addEventListener("input", () => { draft.name = nameIn.value; saveDraft(); });
  const add = h("input", { type: "search", enterKeyHint: "search", placeholder: "Tilføj ingrediens", "aria-label": "Tilføj ingrediens" });
  const sugg = h("ul", { class: "food-list sugg" });
  const rowsBox = h("div", { class: "recipe-rows" });
  const sum = h("div", { class: "recipe-sum" });
  const portions = h("input", { type: "number", inputMode: "decimal", min: "0.1", step: "any", value: draft.portions, "aria-label": "Portioner i alt" });
  const eaten = h("input", { type: "number", inputMode: "decimal", min: "0", step: "any", value: draft.eaten, "aria-label": "Portioner du spiste" });

  const addRow = (r) => { draft.rows.push(withCook(r)); saveDraft(); add.value = ""; sugg.replaceChildren(); drawRows(); add.focus(); };

  // ---- import: screenshot / photo / pasted text → rows ----
  const search = (q) => searchFoods(q, 12);
  const importText = async (text) => {
    const r = await parseRecipe(text, search);
    if (!r.rows.length) { api.toast("Kunne ikke finde ingredienser i teksten"); return renderRecipe(); }
    if (r.portions && !draft.rows.length) draft.portions = r.portions;
    draft.rows.push(...r.rows);
    saveDraft();
    renderRecipe();
    const n = r.rows.filter((x) => x.chk).length;
    api.toast(`${r.rows.length} ingredienser tilføjet${n ? ` – tjek de ${n} med ⚠` : ""}`);
  };
  const importImage = async (file) => {
    const status = h("p", { class: "muted-line" }, "Indlæser tekstgenkendelse (første gang tager det lidt)…");
    const bar = h("i", {});
    show("Læs opskrift", h("div", { class: "progress" }, bar), status);
    try { await loadFoods(); await importText(await ocrText(file, status, bar)); }
    catch (err) {
      console.warn(err);
      show("Læs opskrift", h("p", {}, "Billedet kunne ikke læses. Prøv et skærmbillede af ingredienslisten, eller indsæt teksten."),
        h("button", { type: "button", class: "wide", onclick: renderRecipe }, "‹ Tilbage til opskriften"));
    }
  };
  const fileIn = h("input", { type: "file", accept: "image/*", hidden: true });
  fileIn.addEventListener("change", () => { if (fileIn.files[0]) importImage(fileIn.files[0]); });
  const pasteIn = h("textarea", { rows: 6, placeholder: "Indsæt ingredienserne – én pr. linje, f.eks. “½ spsk. sennep”", "aria-label": "Ingredienser", hidden: true });
  const pasteGo = h("button", { type: "button", class: "primary wide", hidden: true, onclick: () => importText(pasteIn.value) }, "Læs ingredienser");
  const importRow = h("div", { class: "tool-import" },
    h("div", { class: "row tool-actions" },
      fileIn,
      h("button", { type: "button", onclick: () => fileIn.click() }, "🖼️ Skærmbillede / foto"),
      h("button", { type: "button", onclick: () => { pasteIn.hidden = pasteGo.hidden = !pasteIn.hidden; if (!pasteIn.hidden) pasteIn.focus(); } }, "📋 Indsæt tekst"),
      h("button", { type: "button", onclick: () => openScan((row) => { draft.rows.push(row); saveDraft(); renderRecipe(); }) }, "📦 Scan / foto af vare"),
    ),
    pasteIn, pasteGo);
  add.addEventListener("input", () => {
    clearTimeout(add._t);
    add._t = setTimeout(async () => {
      const q = add.value.trim();
      if (!q) return sugg.replaceChildren();
      const list = await searchFoods(q, 8);
      sugg.replaceChildren(
        ...list.map((f) => h("li", {}, h("button", { type: "button", onclick: () => addRow({ n: f.n, k: f.k, fru: f.fru, glu: f.glu, sor: f.sor, man: f.man, g: 100 }) },
          dot(assessFood(f.n, api.own(), f, 100).level), h("span", {}, f.n), h("small", {}, `${round(f.k)} kcal`)))),
        h("li", {}, h("button", { type: "button", onclick: () => addRow({ n: q, k: null, g: 100, own: true }) }, h("span", {}, `Tilføj “${q}” med egne kcal`))),
      );
    }, 200);
  });

  const drawRows = () => {
    rowsBox.replaceChildren(...draft.rows.map((r, i) => {
      const g = h("input", { type: "number", inputMode: "decimal", min: "0", step: "any", value: r.g, "aria-label": `Gram ${r.n}` });
      g.addEventListener("input", () => { r.g = num(g.value) || 0; saveDraft(); drawSum(); });
      const k = r.own || r.est ? h("input", { type: "number", inputMode: "decimal", min: "0", step: "any", value: r.k ?? "", placeholder: "kcal/100", "aria-label": `kcal pr. 100 g ${r.n}` }) : null;
      if (k) k.addEventListener("input", () => {
        r.k = num(k.value);
        if (r.cook && r.k != null) r.kdry = r.cook === "tør" ? r.k : Math.round(r.k * COOK_FACTOR * 10) / 10;
        saveDraft(); drawSum();
      });
      const cook = r.cook ? h("select", { class: "rr-cook", "aria-label": `Tør eller kogt: ${r.n}` }, h("option", { value: "tør" }, "tør"), h("option", { value: "kogt" }, "kogt")) : null;
      if (cook) {
        cook.value = r.cook;
        cook.addEventListener("change", () => { r.cook = cook.value; r.k = kcalForCook(r, r.cook); saveDraft(); drawRows(); });
      }
      const del = h("button", { type: "button", class: "icon-btn", "aria-label": `Fjern ${r.n}`, onclick: () => { draft.rows.splice(i, 1); saveDraft(); drawRows(); } }, "✕");
      const chk = r.chk ? h("button", { type: "button", class: "rr-chk", title: `Tjek: ${r.raw || r.n}. Tryk for at godkende.`, "aria-label": `Tjek ${r.n}`, onclick: () => { r.chk = false; saveDraft(); drawRows(); } }, "⚠") : null;
      return h("div", { class: "recipe-row" },
        h("span", { class: "rr-name" }, h("span", { class: "rr-dot", id: `rr-dot-${i}` }), chk, h("span", { class: "rr-text" }, r.n, r.raw ? h("small", {}, r.raw) : null)),
        k ? h("span", { class: "size-field rr-k" }, k, h("small", {}, `kcal/100${r.cook ? "" : ""}`)) : null,
        cook,
        h("span", { class: "size-field rr-g" }, g, h("small", {}, "g")),
        del);
    }));
    drawSum();
  };

  const calc = () => {
    const share = (num(draft.eaten) || 0) / (num(draft.portions) || 1);
    let kcal = 0, missing = [];
    const flagged = [];
    let level = draft.rows.length ? "lav" : "ukendt";
    const order = ["ukendt", "lav", "middel", "høj"];
    draft.rows.forEach((r, i) => {
      if (r.k == null) missing.push(r.n); else kcal += (r.k * r.g) / 100;
      const a = assessFood(`${r.n} ${r.ing || ""}`, api.own(), r.own ? null : r, r.g * share);
      const d = document.getElementById(`rr-dot-${i}`);
      if (d) { d.replaceChildren(dot(a.level)); }
      if (a.level === "middel" || a.level === "høj") flagged.push({ r, a });
      if (order.indexOf(a.level) > order.indexOf(level)) level = a.level;
    });
    return { kcal, mine: kcal * share, share, missing, flagged, level };
  };

  const drawSum = () => {
    const c = calc();
    put(sum,
      h("div", { class: "g-energy" },
        h("div", {}, h("small", {}, "Hele retten"), h("b", {}, `${round(c.kcal)} kcal`)),
        h("div", {}, h("small", {}, "Din andel"), h("b", {}, `${round(c.mine)} kcal`)),
      ),
      c.missing.length ? h("p", { class: "muted-line" }, `Mangler kcal for: ${c.missing.join(", ")}`) : null,
      verdict({ level: c.level === "ukendt" ? "ukendt" : c.level, reasons: c.flagged.map(({ r, a }) => ({
        word: `${r.n.split(",")[0]} (${round(r.g * c.share)} g)`, level: a.level,
        factor: a.reasons[0]?.factor || "Frida-tal",
        why: a.reasons[0]?.why || a.numbers?.why || "",
      })), numbers: null }),
    );
  };

  portions.addEventListener("input", () => { draft.portions = num(portions.value) || 1; saveDraft(); drawSum(); });
  eaten.addEventListener("input", () => { draft.eaten = num(eaten.value) || 0; saveDraft(); drawSum(); });

  const recipes = api.recipes();
  const saved = recipes.length ? h("div", { class: "chips scroll-row" }, recipes.map((r) =>
    h("button", { type: "button", class: "chip", onclick: () => { draft = JSON.parse(JSON.stringify({ ...r, eaten: 1 })); saveDraft(); renderRecipe(); } }, r.name))) : null;

  const use = () => {
    const c = calc();
    if (!draft.rows.length) return api.toast("Tilføj mindst én ingrediens");
    const name = draft.name.trim() || "Hjemmelavet ret";
    const ingr = draft.rows.map((r) => `${r.n.split(",")[0]} ${r.cook ? `(${r.cook}) ` : ""}${round(r.g)} g`).join(", ");
    const portionTxt = `${String(draft.eaten).replace(".", ",")} af ${String(draft.portions).replace(".", ",")} portioner`;
    closeTool();
    api.fill({ text: `${name} (${portionTxt})`, kcal: round(c.mine), note: `Hele retten ca. ${round(c.kcal)} kcal: ${ingr}` });
  };
  const saveRecipe = async () => {
    const name = draft.name.trim();
    if (!name) { nameIn.focus(); return api.toast("Giv retten et navn først"); }
    await api.saveRecipe({ name, rows: draft.rows, portions: draft.portions });
    api.toast(`“${name}” er gemt`);
    renderRecipe();
  };

  show("Opskrift",
    saved,
    h("label", { class: "tool-label" }, "Ret", nameIn),
    importRow,
    h("div", { class: "tool-add" }, add, sugg),
    rowsBox,
    h("div", { class: "tool-grid" },
      h("label", { class: "tool-label" }, "Portioner i alt", portions),
      h("label", { class: "tool-label" }, "Du spiste", eaten),
    ),
    sum,
    h("button", { type: "button", class: "primary wide", onclick: use }, "Brug i dagbogen"),
    h("div", { class: "row tool-actions" },
      h("button", { type: "button", onclick: saveRecipe }, "Gem opskrift"),
      draft.name && recipes.some((r) => r.name === draft.name)
        ? h("button", { type: "button", class: "danger", onclick: async () => { await api.deleteRecipe(draft.name); draft = emptyDraft(); saveDraft(); renderRecipe(); } }, "Slet")
        : null,
      h("button", { type: "button", class: "link-btn", onclick: () => { draft = emptyDraft(); saveDraft(); renderRecipe(); } }, "Ny tom"),
    ),
  );
  drawRows();
}
