// Read a recipe's ingredient list (typed, pasted or OCR'd from a screenshot) into recipe rows:
// "½ spsk. sennep" → { n: "Sennep, brun, færdiglavet", g: 7.5, k: 145.6 }.
// Pure functions; `search(q)` is injected (foods.js searchList over Frida + the extra foods).
import { parseQty, UNITS, toGrams, GRAINS, COOK_FACTOR } from "./units.js";

const QTY = String.raw`(?:\d+\s+\d\s*\/\s*\d|\d+(?:[.,]\d+)?\s*[½¼¾⅓⅔⅛]?|\d\s*\/\s*\d|[½¼¾⅓⅔⅛])`;
const LINE = new RegExp(String.raw`^(${QTY}(?:\s*[-–]\s*${QTY})?)\s*([a-zæøåA-ZÆØÅ]+)?\.?\s+(.+)$`);

// Words that describe the preparation, not the food.
const NOISE = /\b(afpudsede?|afpudset|friske?|frisk|hakkede?|finthakkede?|grofthakkede?|skårne?|revne?|revet|store?|små|lille|mellemstor|mellemstore|økologisk\w*|hele|hel|knuste?|pressede?|flækkede?|udkernede?|skrællede?|i tern|i skiver|i strimler|evt|ca|naturligt|brygget|kikkoman|dan sukker|arla|rynkeby)\b\.?/gi;

// Spelling variants and brand words → what to search for in Frida.
const ALIAS = {
  sojasauce: "soja sauce", sojasovs: "soja sauce", soja: "soja sauce",
  kejserhat: "shiitake", kejserhatte: "shiitake", shiitake: "shiitake",
  svinekæber: "svinekæber", svinekæbe: "svinekæber",
  hønsefond: "hønsefond", kyllingefond: "hønsefond", oksefond: "oksefond", grøntsagsfond: "grøntsagsfond",
  olie: "rapsolie", rapsolie: "rapsolie", madolie: "rapsolie", solsikkeolie: "solsikkeolie",
  chili: "peber, chili, rå", chilipeber: "peber, chili, rå",
  koriander: "koriander, blade, friske", æbleeddike: "eddike", vineddike: "eddike",
  glukosesirup: "glukosesirup", majssirup: "sirup", sirup: "sirup",
  nudler: "nudler, tørre", risnudler: "risnudler", glasnudler: "glasnudler",
  løg: "løg, rå", hvidløg: "hvidløg, rå", sennep: "sennep, brun",
  andefedt: "andefedt", gåsefedt: "gåsefedt", citrongræs: "citrongræs", stjerneanis: "stjerneanis", ingefær: "ingefær",
};

const clean = (s) => s.replace(/\([^)]*\)/g, " ").replace(NOISE, " ").replace(/[.,;:*]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

// Lines → { portions, items: [{ raw, qty, unit, name, noQty }], skipped: [raw] }
export function parseRecipeText(text) {
  const items = [], skipped = [];
  let portions = null;
  const lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.replace(/^[\s•·\-–*]+/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const pm = line.match(/^(?:for\s+)?(\d+(?:[.,]\d+)?)\s*(?:portioner|portion|personer|person|pers\.?)\b/i);
    if (pm && portions == null) { portions = parseQty(pm[1]); continue; }
    const m = line.match(LINE);
    if (m) {
      let unit = m[2] ? UNITS[m[2].toLowerCase()] || null : null;
      let name = m[3];
      if (m[2] && !unit) name = `${m[2]} ${name}`;        // "2 stjerneanis": the word belongs to the name
      items.push({ raw: line, qty: parseQty(m[1].split(/[-–]/)[0]), unit, name, noQty: false });
    } else if (/^[a-zæøå][a-zæøå ]{3,38}$/i.test(line) && !/\.(dk|com|org)\b/i.test(line) && line.split(" ").length <= 4) {
      items.push({ raw: line, qty: null, unit: null, name: line, noQty: true });   // "Frisk koriander"
    } else skipped.push(line);
  }
  return { portions, items, skipped };
}

const variants = (t) => [...new Set([t, t.length > 5 ? t.replace(/(er|e|r|s)$/, "") : t])];

// Find a food for an item. → { food, sure } | null.   sure = the first part of the Frida name is the word itself.
export async function matchFood(name, search) {
  const c = clean(name);
  if (!c) return null;
  const tokens = [...new Set(c.split(" ").filter((t) => t.length >= 3))].sort((a, b) => b.length - a.length);
  const tries = [];
  for (const t of tokens) for (const v of variants(t)) if (ALIAS[v]) tries.push([ALIAS[v], v]);
  if (c.includes(" ")) tries.push([c, c]);
  for (const t of tokens) for (const v of variants(t)) tries.push([v, v]);
  for (const [term, word] of tries) {
    const hits = await search(term);
    if (!hits.length) continue;
    const top = hits.find((h) => h.l.startsWith(term)) || hits[0];
    const head = top.l.split(",")[0].replace(/\s*\(skøn.*$/, "").trim();
    return { food: top, sure: head === word || head === term.split(",")[0] || head.startsWith(word) && !top.extra };
  }
  return null;
}

// Item → recipe row (the shape tools.js already uses) + flags for the user to check.
export async function toRow(item, search) {
  const m = await matchFood(item.name, search);
  const nm = m ? m.food.n : item.name;
  const w = item.noQty ? { g: 5, sure: false } : toGrams(item.qty, item.unit, `${item.name} ${nm}`);
  const row = { n: nm, g: Math.round(w.g * 10) / 10, raw: item.raw };
  if (m) {
    Object.assign(row, { k: m.food.k, fru: m.food.fru, glu: m.food.glu, sor: m.food.sor, man: m.food.man });
    if (m.food.extra) row.est = true;
  } else { row.k = null; row.own = true; }
  row.chk = !m || !m.sure || !w.sure || !!m.food?.extra;
  return withCook(row);
}

// Dry pasta, rice and noodles: remember the dry kcal so the row can switch between dry and cooked weight.
export function withCook(row) {
  if (!GRAINS.test(row.n) || row.k == null) return row;
  if (/kogt|kogte/i.test(row.n)) return { ...row, cook: "kogt", kdry: Math.round(row.k * COOK_FACTOR * 10) / 10 };
  return { ...row, cook: "tør", kdry: row.k };
}
export const kcalForCook = (row, state) => state === "tør" ? row.kdry : Math.round((row.kdry / COOK_FACTOR) * 10) / 10;

export async function parseRecipe(text, search) {
  const { portions, items, skipped } = parseRecipeText(text);
  const rows = [], unmatchedLines = [...skipped];
  for (const it of items) {
    const r = await toRow(it, search);
    // a line without a quantity that matched nothing is most likely page text, not an ingredient
    if (it.noQty && r.own) { unmatchedLines.push(it.raw); continue; }
    rows.push(r);
  }
  return { portions, rows, skipped: unmatchedLines };
}
