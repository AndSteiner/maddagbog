// Extra food data on top of Frida: Open Food Facts (packaged Danish products, ingredient lists)
// and USDA FoodData Central (fructose/glucose in grams, English – translated here with a small
// word list). Both are free. Results are cached on the phone, so repeated lookups work offline.
// Rows have the same shape as Frida rows: { n, k, fru, glu, sor, man } plus src/text/en.

const LS = "md.online.";
const DAY = 86400000;
const read = (k) => { try { return JSON.parse(localStorage.getItem(LS + k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch {} };

export const getUsdaKey = () => { try { return localStorage.getItem(LS + "usdaKey") || ""; } catch { return ""; } };
export const setUsdaKey = (k) => { try { k.trim() ? localStorage.setItem(LS + "usdaKey", k.trim()) : localStorage.removeItem(LS + "usdaKey"); } catch {} };

// ---------- Danish <-> English food words ----------
const FOODS = {
  æble: "apple", æbler: "apples", pære: "pear", pærer: "pears", banan: "banana", bananer: "bananas",
  appelsin: "orange", appelsiner: "oranges", citron: "lemon", lime: "lime", mandarin: "tangerine", grapefrugt: "grapefruit",
  drue: "grape", druer: "grapes", jordbær: "strawberries", hindbær: "raspberries", blåbær: "blueberries", brombær: "blackberries",
  kirsebær: "cherries", fersken: "peach", ferskner: "peaches", abrikos: "apricot", abrikoser: "apricots", blomme: "plum", blommer: "plums",
  ananas: "pineapple", mango: "mango", melon: "melon", vandmelon: "watermelon", kiwi: "kiwi", figen: "fig", figner: "figs", dadel: "date", dadler: "dates",
  rosin: "raisins", rosiner: "raisins", tranebær: "cranberries", avocado: "avocado", tomat: "tomato", tomater: "tomatoes",
  agurk: "cucumber", gulerod: "carrot", gulerødder: "carrots", kartoffel: "potato", kartofler: "potatoes", søde: "sweet", sødkartoffel: "sweet potato",
  løg: "onion", hvidløg: "garlic", porre: "leeks", kål: "cabbage", hvidkål: "cabbage", rødkål: "red cabbage", blomkål: "cauliflower", broccoli: "broccoli",
  spinat: "spinach", salat: "lettuce", rødbede: "beets", rødbeder: "beets", pastinak: "parsnips", selleri: "celery", peberfrugt: "peppers", squash: "squash",
  aubergine: "eggplant", asparges: "asparagus", ærter: "peas", bønner: "beans", linser: "lentils", kikærter: "chickpeas", majs: "corn", svampe: "mushrooms", champignon: "mushrooms",
  ris: "rice", pasta: "pasta", havregryn: "oats", brød: "bread", rugbrød: "rye bread", hvedemel: "wheat flour", mel: "flour", müsli: "muesli",
  mælk: "milk", yoghurt: "yogurt", ost: "cheese", fløde: "cream", smør: "butter", æg: "egg", feta: "feta cheese", mozzarella: "mozzarella cheese",
  kylling: "chicken", okse: "beef", oksekød: "beef", svinekød: "pork", flæsk: "pork", laks: "salmon", torsk: "cod", tun: "tuna", rejer: "shrimp", skinke: "ham", bacon: "bacon",
  mandler: "almonds", valnødder: "walnuts", hasselnødder: "hazelnuts", peanuts: "peanuts", jordnødder: "peanuts", cashewnødder: "cashew nuts", solsikkekerner: "sunflower seeds",
  honning: "honey", sukker: "sugar", sirup: "syrup", chokolade: "chocolate", marmelade: "jam", ketchup: "ketchup", sennep: "mustard", olie: "oil", olivenolie: "olive oil",
  juice: "juice", saft: "juice", øl: "beer", vin: "wine", cider: "cider", kaffe: "coffee", te: "tea", tofu: "tofu",
};
const QUAL = {
  rå: "raw", råt: "raw", kogt: "cooked", kogte: "cooked", bagt: "baked", stegt: "fried", tørret: "dried", tørrede: "dried", frosset: "frozen", frossen: "frozen",
};
const DA_FOODS = {}, DA_QUAL = {};
for (const [d, e] of Object.entries(FOODS)) if (!DA_FOODS[e]) DA_FOODS[e] = d;
for (const [d, e] of Object.entries(QUAL)) if (!DA_QUAL[e]) DA_QUAL[e] = d;
Object.assign(DA_QUAL, {
  boiled: "kogt", roasted: "ristet", canned: "på dåse", "with skin": "med skal", "without skin": "uden skal", "with salt": "med salt", "without salt": "uden salt",
  flesh: "kød", peel: "skræl", "with peel": "med skræl", "without peel": "uden skræl", "dry roasted": "tørristet", "raw": "rå", unsalted: "usaltet", salted: "saltet", whole: "hel", sliced: "skåret", drained: "afdryppet", "solids and liquids": "med lage", "not further specified": "uspec.",
  "year round average": "årsgennemsnit", pasteurized: "pasteuriseret", unsweetened: "usødet", sweetened: "sødet", "all varieties": "alle sorter", "all commercial varieties": "alle sorter", "commercial": "købt",
});

const stem = (w) => w.toLowerCase();
// "kogte kartofler" -> "cooked potatoes"
export function daToEn(q) {
  const out = [];
  for (const raw of q.trim().toLowerCase().split(/\s+/)) {
    const w = stem(raw);
    out.push(FOODS[w] || QUAL[w] || FOODS[w.replace(/(er|r|e)$/, "")] || w);
  }
  return out.join(" ");
}
// "Apples, raw, with skin" -> "Æbler, rå, med skal"
export function enToDa(name) {
  const parts = String(name).split(",").map((p) => p.trim().toLowerCase()).filter(Boolean);
  const phrases = Object.keys(DA_QUAL).filter((k) => k.includes(" ")).sort((a, b) => b.length - a.length);
  const tr = parts.map((p0) => {
    if (DA_QUAL[p0] || DA_FOODS[p0]) return DA_QUAL[p0] || DA_FOODS[p0];
    let p = p0;
    for (const k of phrases) p = p.replace(new RegExp(`\\b${k}\\b`, "g"), `\u0000${DA_QUAL[k]}\u0000`);
    return p.split("\u0000").map((seg, i) => (i % 2 ? seg : seg.trim().split(/\s+/).filter(Boolean).map((w) => DA_FOODS[w] || DA_QUAL[w] || w).join(" "))).filter(Boolean).join(" ");
  });
  const s = tr.join(", ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------- fetch with timeout and cache ----------
async function getJson(url, ms = 9000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(t); }
}
async function cached(key, load) {
  const c = read(key);
  if (c && Date.now() - c.at < 7 * DAY) return c.rows;
  try {
    const rows = await load();
    write(key, { at: Date.now(), rows });
    return rows;
  } catch (e) {
    if (c) return c.rows;      // stale beats nothing when offline
    throw e;
  }
}

// ---------- USDA FoodData Central ----------
const NUT = { fru: ["212", "1012", "Fructose"], glu: ["211", "1011", "Glucose"], k: ["208", "1008", "Energy"] };
const nutOf = (list, [no, id, name]) => {
  const x = (list || []).find((n) => String(n.nutrientNumber) === no || String(n.nutrientId) === id || (n.nutrientName === name && (name !== "Energy" || n.unitName === "KCAL")));
  return x && Number.isFinite(+x.value) ? Math.round(+x.value * 100) / 100 : null;
};
export async function searchUsda(text) {
  const en = daToEn(text);
  const key = getUsdaKey() || "DEMO_KEY";
  return cached(`usda:${en}`, async () => {
    const j = await getJson(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(en)}&dataType=Foundation,SR%20Legacy&pageSize=15`);
    return (j.foods || []).map((f) => {
      const fru = nutOf(f.foodNutrients, NUT.fru), glu = nutOf(f.foodNutrients, NUT.glu);
      return { n: enToDa(f.description), en: f.description, k: nutOf(f.foodNutrients, NUT.k) ?? 0, fru, glu, sor: null, man: null, src: "USDA" };
    }).filter((f) => f.fru != null || f.glu != null).slice(0, 8);
  });
}

// ---------- Open Food Facts ----------
export async function searchOff(text) {
  const q = text.trim();
  return cached(`off:${q.toLowerCase()}`, async () => {
    const fields = "code,product_name,product_name_da,brands,ingredients_text,ingredients_text_da,nutriments";
    let products;
    try { products = (await getJson(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=da,en&page_size=12&fields=${fields}`)).hits || []; }
    catch { products = (await getJson(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=12&fields=${fields}`)).products || []; }
    return products.map((p) => {
      const nm = p.product_name_da || p.product_name || "";
      const brand = Array.isArray(p.brands) ? p.brands[0] : String(p.brands || "").split(",")[0];
      const ing = (p.ingredients_text_da || p.ingredients_text || "").replace(/\s+/g, " ").trim();
      const n = p.nutriments || {};
      return { n: brand && !nm.toLowerCase().includes(brand.toLowerCase()) ? `${nm} (${brand})` : nm, k: Math.round(+(n["energy-kcal_100g"] ?? 0)), fru: null, glu: null, sor: null, man: null,
        src: "Open Food Facts", ing, text: `${nm} ${ing}`, sugar100: n.sugars_100g ?? null };
    }).filter((f) => f.n && f.ing).slice(0, 8);
  });
}

// Both at once. Never throws: returns { rows, note } where note explains a missing source.
export async function fetchOnline(text) {
  const q = text.trim();
  if (q.length < 3 || q.split(/\s+/).length > 4) return { rows: [], note: "" };
  const [u, o] = await Promise.allSettled([searchUsda(q), searchOff(q)]);
  const rows = [...(u.status === "fulfilled" ? u.value : []), ...(o.status === "fulfilled" ? o.value : [])];
  let note = "";
  if (u.status === "rejected") note = u.reason?.status === 429 ? "USDA's gratis grænse er nået – læg din egen gratis nøgle ind under “Online-søgning”." : "";
  if (u.status === "rejected" && o.status === "rejected" && !note) note = "Online-søgning kunne ikke nås (ingen forbindelse?).";
  return { rows, note };
}

// ---------- the user's own finds ("Mine fund") ----------
export const savedFoods = () => read("saved") || [];
export function saveFound(f) {
  const list = savedFoods().filter((x) => x.n !== f.n);
  list.unshift({ ...f, src: f.src ? `${f.src} (gemt)` : "Gemt" });
  write("saved", list.slice(0, 200));
}
export const unsaveFound = (n) => write("saved", savedFoods().filter((x) => x.n !== n));
export const isSaved = (n) => savedFoods().some((x) => x.n === n);
export function searchSaved(text) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return savedFoods().filter((f) => words.every((w) => f.n.toLowerCase().includes(w)));
}

// ---------- helpers for the views ----------
export const hasNums = (f) => f.fru != null || f.glu != null;
// Packaged products are judged on name + ingredients; foods with numbers on the numbers.
export const rowAssess = (assessFood, f, own, grams) => assessFood(f.text || f.n, own, hasNums(f) ? f : null, grams);
export const srcNote = (f) => f.src
  ? `Tal fra ${f.src.replace(" (gemt)", "")}${f.en ? ` (“${f.en}”, oversat)` : ""}.${f.ing ? ` Ingredienser: ${f.ing.slice(0, 300)}` : ""}`
  : f.extra ? "Tallet er et skøn og står ikke i Frida. Tjek pakken." : "Tal fra Frida, DTU Fødevareinstituttet.";
