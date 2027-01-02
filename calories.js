// Calorie lookup: a built-in list of typical portions (rough estimates) and
// Open Food Facts for packaged products (free, no key, 10 searches/minute).

// Typical portions (rough estimates).
// type: "ret" (a whole dish), "del" (an ingredient/side) or "drik".
// keys: words that identify it; a text word matches if it equals a key, starts with
//   it, or ends with it (Danish compounds: "grydebrød" → brød, "peberspegepølse" → spegepølse).
// count: pieces in the portion (so "12 stk sushi" = 1.5 portions).
// per100: kcal per 100 ml for drinks; bottle: ml in a bottle.
import { foodsSync, searchList } from "./foods.js?v=106";
import { density, toGrams, parseQty } from "./units.js?v=106";

const P = (name, portion, kcal, type, keys, extra = {}) => ({ name, portion, kcal, type, keys: keys.split(" "), ...extra });
const PORTIONS = [
  // dishes
  P("Pokebowl", "1 bowl", 600, "ret", "pokebowl poke bowl"),
  P("Sushi", "8 stk", 350, "ret", "sushi maki nigiri", { count: 8 }),
  P("Dumplings", "6 stk", 300, "ret", "dumplings dumpling gyoza", { count: 6 }),
  P("Arancini", "1 stk", 200, "ret", "arancini risbolle risboller", { count: 1 }),
  P("Ristrekant", "1 stk", 180, "ret", "ristrekant ristrekanter onigiri", { count: 1 }),
  P("Asiatiske æbleskiver / takoyaki", "6 stk", 300, "ret", "æbleskiver æbleskive takoyaki", { count: 6 }),
  P("Forårsrulle", "1 stk", 150, "ret", "forårsrulle forårsruller springroll", { count: 1 }),
  P("Ramen", "1 skål", 600, "ret", "ramen nudelsuppe"),
  P("Pad thai", "1 portion", 650, "ret", "padthai pad thai"),
  P("Wokret", "1 portion", 600, "ret", "wok wokret"),
  P("Stegte ris / fried rice", "1 portion", 600, "ret", "friedrice stegteris nasi"),
  P("Curry med ris", "1 portion", 650, "ret", "curry karry"),
  P("Burger", "1 stk", 550, "ret", "burger", { count: 1 }),
  P("Pizza", "1 hel", 900, "ret", "pizza"),
  P("Pizzastykke", "1 stk", 280, "ret", "pizzastykke slice"),
  P("Pasta med kødsovs", "1 portion", 650, "ret", "kødsovs bolognese spaghetti"),
  P("Lasagne", "1 portion", 600, "ret", "lasagne"),
  P("Frikadeller", "2 stk", 300, "ret", "frikadeller frikadelle", { count: 2 }),
  P("Pølse i brød", "1 stk", 350, "ret", "hotdog pølsebrød", { count: 1 }),
  P("Sandwich", "1 stk", 450, "ret", "sandwich", { count: 1 }),
  P("Wrap", "1 stk", 450, "ret", "wrap", { count: 1 }),
  P("Smørrebrød", "1 stk", 250, "ret", "smørrebrød", { count: 1 }),
  P("Salat med dressing", "1 stor", 400, "ret", "salatbowl salatskål"),
  P("Havregryn med mælk", "1 portion", 300, "ret", "havregryn grød havregrød"),
  P("Pommes frites", "1 portion", 400, "ret", "pommes fritter"),
  // ingredients / sides
  P("Brød", "1 skive", 100, "del", "brød grydebrød surdejsbrød franskbrød toast skive", { count: 1, g100: 250 }),
  P("Rugbrød", "1 skive", 100, "del", "rugbrød", { count: 1, g100: 220 }),
  P("Hønsesalat", "50 g", 95, "del", "hønsesalat kyllingesalat tunsalat rejesalat", { g100: 191 }),
  P("Agurk", "4 skiver", 5, "del", "agurk agurker", { count: 4, g100: 12 }),
  P("Tomat", "1 stk", 20, "del", "tomat tomater", { count: 1, g100: 18 }),
  P("Bolle", "1 stk", 180, "del", "bolle boller", { count: 1 }),
  P("Pålæg (pølse)", "til 1 skive", 60, "del", "spegepølse salami rullepølse pålæg", { g100: 420 }),
  P("Ost", "1 skive", 70, "del", "ost", { count: 1, g100: 350 }),
  P("Æg", "1 stk", 75, "del", "æg", { count: 1 }),
  P("Yoghurt / skyr", "200 g", 130, "del", "yoghurt skyr"),
  P("Laks", "150 g", 300, "del", "laks"),
  P("Tun", "100 g", 130, "del", "tun tuna"),
  P("Kylling", "150 g", 250, "del", "kylling kyllingebryst"),
  P("Bøf", "200 g", 400, "del", "bøf steak oksekød"),
  P("Ris", "200 g", 260, "del", "ris"),
  P("Pasta", "200 g", 300, "del", "pasta nudler"),
  P("Kartofler", "200 g", 160, "del", "kartofler kartoffel"),
  P("Avocado", "1/2 stk", 120, "del", "avocado"),
  P("Banan", "1 stk", 100, "del", "banan", { count: 1 }),
  P("Appelsin", "1 stk", 60, "del", "appelsin", { count: 1 }),
  P("Kiwi", "1 stk", 45, "del", "kiwi", { count: 1 }),
  P("Bær", "100 g", 50, "del", "blåbær hindbær jordbær bær"),
  P("Nødder", "30 g", 180, "del", "nødder mandler cashew"),
  P("Chips", "50 g", 270, "del", "chips"),
  P("Chokolade", "25 g", 135, "del", "chokolade"),
  P("Kage", "1 stk", 300, "del", "kage kager", { count: 1 }),
  P("Is", "1 kugle", 120, "del", "is", { count: 1 }),
  // drinks (kcal per portion; per100 used when a volume is given)
  P("Kaffe, sort", "1 kop (200 ml)", 2, "drik", "kaffe", { per100: 1, glass: 200 }),
  P("Café latte", "300 ml", 150, "drik", "latte", { per100: 50, glass: 300 }),
  P("Cappuccino", "1 kop", 110, "drik", "cappuccino", { per100: 50, glass: 220 }),
  P("Te", "1 kop", 2, "drik", "te", { per100: 1, glass: 250 }),
  P("Vand", "1 glas", 0, "drik", "vand danskvand", { per100: 0, glass: 250 }),
  P("Mælk", "1 glas", 115, "drik", "mælk", { per100: 46, glass: 250 }),
  P("Øl", "33 cl", 140, "drik", "øl pilsner fadøl", { per100: 42, bottle: 330, glass: 330 }),
  P("Alkoholfri øl", "33 cl", 70, "drik", "alkoholfri alkofri", { per100: 21, bottle: 330, glass: 330, before: ["øl"] }),
  P("Tuborg Classic 0.0 (blå ring)", "33 cl", 69, "drik", "blåring classicnulnul", { per100: 21, bottle: 330, glass: 330 , brand: true}),
  P("Sodavand", "33 cl", 140, "drik", "sodavand cola", { per100: 42, bottle: 500, glass: 330 }),
  P("Juice", "25 cl", 110, "drik", "juice", { per100: 44, bottle: 1000, glass: 250 }),
  P("Leffe Bruin / Brune 0.0", "33 cl", 103, "drik", "leffe", { per100: 31, bottle: 330, glass: 330 , brand: true}),
  P("Warsteiner Fresh 0.0", "33 cl", 76, "drik", "warsteiner", { per100: 23, bottle: 330, glass: 330, brand: true }),
  P("Caribia ginger beer", "33 cl", 188, "drik", "caribia gingerbeer", { per100: 57, bottle: 330, brand: true }),
  P("Whissin (fortyndet 1+3)", "50 ml + vand", 37, "drik", "whissin", { per100: 74, glass: 50 , brand: true}),
  P("Ronsin (fortyndet 1+2)", "67 ml + vand", 35, "drik", "ronsin", { per100: 52, glass: 67 , brand: true}),
  P("Tanqueray 0.0", "50 ml", 6, "drik", "tanqueray", { per100: 12, glass: 50 , brand: true}),
  P("Tonic", "200 ml", 60, "drik", "tonic", { per100: 30, bottle: 200, glass: 200 }),
  P("Kombucha", "33 cl", 53, "drik", "kombucha", { per100: 16, bottle: 750, glass: 250 }),
];

const norm = (s) => (s || "").toLowerCase();
const WORD = /[a-zæøåäöüé]+/g;

// How well a text word matches an item (0 = no match). Longer key = better.
function wordScore(word, item) {
  let best = 0;
  for (const k of item.keys) {
    if (k.length < 2) continue;
    if (word === k) best = Math.max(best, k.length + 10);
    else if (k.length >= 3 && (word.endsWith(k) || (k.length >= 4 && word.startsWith(k)))) best = Math.max(best, k.length);
  }
  return best;
}

// Best item for a piece of text.
function bestItem(text) {
  const words = norm(text).match(WORD) || [];
  let best = null, bestScore = 0;
  for (const item of PORTIONS) {
    let sc = 0;
    for (const w of words) sc = Math.max(sc, wordScore(w, item));
    if (sc && item.brand) sc += 30; // a brand name beats a generic word like "alkoholfri"
    if (sc > bestScore) { best = item; bestScore = sc; }
  }
  return best;
}

// Built-in matches for the "Find kcal" panel.
export function builtinMatches(text) {
  const words = norm(text).match(WORD) || [];
  if (!words.length) return [];
  return PORTIONS
    .map((it) => ({ it, score: Math.max(0, ...words.map((w) => wordScore(w, it))) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ it }) => ({ source: "skøn", name: it.name, portion: it.portion, kcal: it.kcal, unit: "portion" }));
}

// ---------- automatic estimate ----------
const NUM_WORDS = { en: 1, et: 1, én: 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, halv: 0.5, halvanden: 1.5 };

// Quantity found in a piece of text: { n, ml, fraction }
function quantity(text) {
  const t = norm(text);
  const q = {};
  const vol = t.match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(ml|cl|dl|l)(?![a-zæøå])/);
  if (vol) q.ml = parseFloat(vol[2].replace(",", ".")) * { ml: 1, cl: 10, dl: 100, l: 1000 }[vol[3]] * (vol[1] ? +vol[1] : 1);
  const wt = t.match(/(\d+(?:[.,]\d+)?)\s*(g|gram|kg)(?![a-zæøå])/);
  if (wt) q.g = parseFloat(wt[1].replace(",", ".")) * (wt[2] === "kg" ? 1000 : 1);
  const frac = t.match(/(\d+)\s*\/\s*(\d+)/);
  if (frac && +frac[2]) q.fraction = +frac[1] / +frac[2];
  const sp = t.match(/(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|[½¼¾]|\b(?:en|et|to|tre|halv)\b)?\s*(spsk|tsk)\b\.?/);
  if (sp) {
    const n = sp[1] ? (NUM_WORDS[sp[1]] ?? parseQty(sp[1]) ?? 1) : 1;
    q.spoon = n * (sp[2] === "spsk" ? 15 : 5);   // ml
  }
  if (/\bflaske|\bflasker/.test(t)) q.bottle = true;
  if (/\bglas\b/.test(t)) q.glass = true;
  const times = t.match(/(\d+(?:[.,]\d+)?)\s*(?:[x×]|stk|stykker|skiver|skive|kugler|kopper|kop|glas|flasker|flaske)(?![a-zæøå])/);
  const lead = t.match(/(?:^|[^a-zæøå\d/])(\d+(?:[.,]\d+)?)\s+[a-zæøå]/);
  if (times && !(vol && times.index === vol.index)) q.n = parseFloat(times[1].replace(",", "."));
  else if (!vol && !frac && !wt && lead) q.n = parseFloat(lead[1].replace(",", "."));
  else {
    const w = (t.match(WORD) || []).find((x) => x in NUM_WORDS);
    if (w && !q.fraction) q.n = NUM_WORDS[w];
  }
  return q;
}

function kcalFor(item, q) {
  if (item.frida != null) {   // a food from Frida: kcal per 100 g
    const d = density(item.name);
    let g = q.g ?? (q.spoon != null ? q.spoon * d : q.ml != null ? q.ml * d : null);
    if (g == null) g = toGrams(q.fraction ?? q.n ?? 1, null, item.name).g;
    return (item.frida * g) / 100;
  }
  if (q.g != null && item.g100 != null && q.ml == null) return (item.g100 * q.g) / 100;
  if (item.per100 != null) {
    let ml = q.ml;
    if (ml == null && q.bottle && item.bottle) ml = item.bottle * (q.fraction ?? q.n ?? 1);
    if (ml == null && q.glass && item.glass) ml = item.glass * (q.n ?? 1);
    if (ml != null) return (item.per100 * ml) / 100;
    return item.kcal * (q.fraction ?? q.n ?? 1);
  }
  let mult = q.fraction ?? 1;
  if (q.n != null) mult = item.count ? q.n / item.count : q.n;
  return item.kcal * mult;
}

// Frida fallback for a piece of text the portion list does not know: "aubergine", "2 spsk olie".
// Only a word that IS the food (or its plural) counts, never half a compound ("soja" in "sojadressing").
const STOP = new Set(["lidt", "med", "uden", "til", "stegt", "kogt", "kogte", "bagt", "hjemmelavet", "frisk", "friske", "hakket", "skive", "skiver", "stykke", "stykker", "portion", "portioner"]);
function fridaItem(chunk) {
  const list = foodsSync();
  if (!list) return null;
  const FALLBACK = { olie: "rapsolie", madolie: "rapsolie" };
  const words = (norm(chunk).match(WORD) || []).map((w) => FALLBACK[w] || w).filter((w) => w.length >= 4 && !STOP.has(w)).sort((a, b) => b.length - a.length);
  const cooked = /\bkogt|\bkogte/.test(chunk), fried = /\bstegt/.test(chunk);
  for (const w of words) {
    const stems = [w, w.replace(/(er|e|r)$/, "")];
    const hits = searchList(list, w.length > 5 ? w.slice(0, -1) : w, 40).filter((f) => stems.includes(f.l.split(",")[0].trim()));
    if (!hits.length) continue;
    const pick = (cooked && hits.find((f) => /kogt/.test(f.l))) || (fried && hits.find((f) => /stegt/.test(f.l))) || hits.find((f) => /\brå\b|\bråt\b/.test(f.l)) || hits[0];
    return { name: pick.n.split(",")[0], type: "del", frida: pick.k, keys: [] };
  }
  return null;
}

// A piece of text that is only an amount, e.g. "2x750ml kander" – it belongs to the item before it.
const ONLY_QTY = /^(?:[\d\s.,x×/]|\b(?:ml|cl|dl|l|g|kg|stk|stykker|kander?|flasker?|glas|kopper?|dåser?|portioner?)\b)*$/;

// Estimate kcal for an entry text. Returns { kcal, parts: [{ name, kcal }] } or null.
// Parts are split on commas, "og", "med", "+" and new lines. A part with only a
// quantity ("2x750ml kander") belongs to the item before it. When the text names
// a dish, single ingredients are taken to be part of it and not counted again.
export function estimateKcal(text) {
  const raw = norm(text).replace(/fried\s+rice/g, "friedrice").replace(/stegte\s+ris/g, "stegteris")
    .replace(/bl[åa]\s*ring/g, "blåring").replace(/classic\s*0[.,]?0/g, "classicnulnul").replace(/ginger\s+beer/g, "gingerbeer").replace(/[a-zæøå]*\s?juice/g, "juice").replace(/\(([^)]*)\)/g, " , $1 ");
  const chunks = raw.split(/,|\+|\n|;|\bog\b|\bmed\b/).map((c) => c.trim()).filter(Boolean);
  const found = [];
  for (const c of chunks) {
    const item = bestItem(c);
    const q = quantity(c);
    if (item) found.push({ item, q });
    else if (found.length && Object.keys(q).length && ONLY_QTY.test(c)) Object.assign(found[found.length - 1].q, q);
    else { const fr = fridaItem(c); if (fr) found.push({ item: fr, q }); }
  }
  if (!found.length) return null;
  const hasDish = found.some((f) => f.item.type === "ret");
  const counted = found.filter((f) => !(hasDish && f.item.type === "del"));
  // Same item named twice in one text: count it once.
  const seen = new Set();
  const parts = [];
  for (const f of counted) {
    if (seen.has(f.item.name)) continue;
    seen.add(f.item.name);
    parts.push({ name: f.item.name, kcal: Math.round(kcalFor(f.item, f.q)) });
  }
  const kcal = parts.reduce((s, p) => s + p.kcal, 0);
  return { kcal, parts };
}

// Open Food Facts product search. Returns [{ source, name, brand, kcal100, serving, unit }]
export async function searchProducts(text) {
  const q = text.trim();
  if (!q) return [];
  const fields = "code,product_name,product_name_da,brands,nutriments,serving_quantity,quantity";
  const tryJson = async (url) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 9000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  };
  let products = [];
  try {
    const j = await tryJson(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=da,en&page_size=12&fields=${fields}`);
    products = j.hits || [];
  } catch {
    const j = await tryJson(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=12&fields=${fields}`);
    products = j.products || [];
  }
  return products
    .map((p) => {
      const n = p.nutriments || {};
      let kcal100 = n["energy-kcal_100g"] ?? n["energy-kcal"];
      if (kcal100 == null && n["energy_100g"] != null) kcal100 = n["energy_100g"] / 4.184; // kJ → kcal
      const isLiquid = /\b(ml|cl|l)\b/i.test(p.quantity || "");
      return {
        source: "Open Food Facts",
        name: p.product_name_da || p.product_name || "",
        brand: Array.isArray(p.brands) ? p.brands.join(", ") : (p.brands || ""),
        kcal100: kcal100 == null ? null : Math.round(+kcal100),
        serving: Math.round(+p.serving_quantity) || null,
        unit: isLiquid ? "ml" : "g",
      };
    })
    .filter((p) => p.name && p.kcal100 != null)
    .slice(0, 8);
}

export const fmtKcal = (n) => `${Math.round(n).toLocaleString("da-DK")} kcal`;
