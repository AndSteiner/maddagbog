// Food lookup: the Danish food composition database (Frida, DTU) when foods.json is present,
// plus the app's own fruktose rules. Frida gives kcal and, for many foods, fructose,
// glucose and sorbitol per 100 g, so free fructose can be computed from real numbers.
import { matchText } from "./fructose.js?v=68";
import { EXTRA } from "./extrafoods.js?v=68";

let foods = null; // [{ n, k, fru, glu, sor, man, l }]  l = lowercase name for search
let loading = null;

export function loadFoods() {
  if (foods) return Promise.resolve(foods);
  if (!loading) {
    loading = fetch(new URL("./foods.json?v=68", import.meta.url))
      .then((r) => (r.ok ? r.json() : { rows: [] }))
      .catch(() => ({ rows: [] }))
      .then((j) => {
        const cols = j.cols || ["n", "k", "fru", "glu", "sor"];
        foods = (j.rows || []).map((r) => {
          const o = {};
          cols.forEach((c, i) => { o[c] = r[i]; });
          o.l = (o.n || "").toLowerCase();
          return o;
        });
        // ingredients Frida lacks (noodles, duck fat, stock …), marked "skøn" in the name
        for (const [n, k, fru, glu, sor] of EXTRA) foods.push({ n, k, fru, glu, sor, man: null, l: n.toLowerCase(), extra: true });
        foods.source = j.source || "";
        return foods;
      });
  }
  return loading;
}

const norm = (s) => (s || "").toLowerCase().trim();

// Search by words: every word must appear; names that start with the first word rank first.
export function searchList(list, q, limit = 20) {
  const words = norm(q).split(/[\s,]+/).filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const f of list) {
    if (!words.every((w) => f.l.includes(w))) continue;
    const first = f.l.startsWith(words[0]) ? 0 : f.l.includes(` ${words[0]}`) || f.l.includes(`,${words[0]}`) ? 1 : 2;
    hits.push([first, f.l.length, f]);
  }
  hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return hits.slice(0, limit).map((h) => h[2]);
}
export async function searchFoods(q, limit = 20) { return searchList(await loadFoods(), q, limit); }
// Synchronous access once foods.json has loaded (null before that); used by the kcal estimate.
export const foodsSync = () => foods;

// Thresholds per portion, rounded from Monash University's cut-offs:
// excess fructose over glucose ≈ 0.15 g, sorbitol ≈ 0.2 g gives symptoms in sensitive people.
const LEVELS = ["lav", "middel", "høj"];
const maxLevel = (a, b) => LEVELS[Math.max(LEVELS.indexOf(a), LEVELS.indexOf(b))];

export function numbersLevel(f, grams) {
  if (f == null || (f.fru == null && f.sor == null)) return null;
  const g = grams || 100;
  const excess = Math.max(0, ((f.fru || 0) - (f.glu || 0)) * g / 100);
  const sorb = (f.sor || 0) * g / 100;
  let level = "lav";
  const why = [];
  if (excess >= 0.4) { level = "høj"; why.push(`${fmtG(excess)} fri fruktose`); }
  else if (excess >= 0.15) { level = "middel"; why.push(`${fmtG(excess)} fri fruktose`); }
  if (sorb >= 0.5) { level = "høj"; why.push(`${fmtG(sorb)} sorbitol`); }
  else if (sorb >= 0.2) { level = maxLevel(level, "middel"); why.push(`${fmtG(sorb)} sorbitol`); }
  const noSorb = f.sor == null ? " Frida har ingen tal for sorbitol." : "";
  const base = why.length ? `${why.join(" og ")} i ${Math.round(g)} g.` : f.fru == null ? "" : `Fruktose og glukose er i balance (${Math.round(g)} g).`;
  return { level, excess, sorb, why: `${base}${noSorb}`.trim() };
}
// Grams of fructose, glucose and sorbitol in `grams` of a food with Frida numbers, and the free-fructose excess.
export function fxGrams(f, grams) {
  if (!f || (f.fru == null && f.glu == null && f.sor == null)) return null;
  const k = (grams || 0) / 100;
  const fru = (f.fru || 0) * k, glu = (f.glu || 0) * k, sor = (f.sor || 0) * k;
  return { fru, glu, sor, excess: Math.max(0, fru - glu), known: f.fru != null };
}
export const fmtGrams = (x) => `${x < 1 ? x.toFixed(2) : x.toFixed(1)} g`.replace(".", ",");
const fmtG = (x) => `${x < 1 ? x.toFixed(2) : x.toFixed(1)} g`.replace(".", ",");

// One verdict for a food or product: rules on the name/ingredients + Frida numbers if any.
// Returns { level: "lav"|"middel"|"høj"|"ukendt", reasons: [{ word, factor, why }], numbers }
export function assessFood(text, own = [], numbers = null, grams = null) {
  const r = matchText(text, own);
  let level = r.hits.length ? r.hits.reduce((l, h) => maxLevel(l, h.level), "lav") : (r.safe.length || r.small.length ? "lav" : "ukendt");
  const reasons = [...r.hits, ...r.small].map((h) => ({ word: h.word, factor: h.factor, why: h.why, level: h.level }));
  const n = numbers ? numbersLevel(numbers, grams) : null;
  if (n) level = level === "ukendt" ? n.level : maxLevel(level, n.level);
  return { level, reasons, numbers: n, safe: r.safe };
}

export const LEVEL_TEXT = {
  lav: { label: "Fin", text: "Ingen kendte kilder til fri fruktose eller sorbitol." },
  middel: { label: "Med måde", text: "Kan give lidt fruktose eller sorbitol – en lille portion går ofte." },
  høj: { label: "Undgå", text: "Giver meget fri fruktose eller sorbitol." },
  ukendt: { label: "Ukendt", text: "Ingen af appens regler kender den. Se på ingredienserne." },
};
