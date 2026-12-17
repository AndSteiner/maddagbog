// Household units → grams. Pure functions, so they can be tested without a browser.
// Used by the recipe import (tools.js / recipeparse.js) and the kcal estimate (calories.js).

const FRAC = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };

// "1", "1,5", "½", "1 1/2", "1½", "3/4" → number (or null)
export function parseQty(s) {
  let t = String(s ?? "").trim().replace(",", ".");
  if (!t) return null;
  let total = 0, any = false;
  t = t.replace(/[½¼¾⅓⅔⅛]/g, (m) => { total += FRAC[m]; any = true; return " "; });
  const mixed = t.match(/(\d+)\s+(\d+)\s*\/\s*(\d+)/);
  if (mixed && +mixed[3]) { total += +mixed[1] + +mixed[2] / +mixed[3]; return total; }
  const frac = t.match(/(\d+)\s*\/\s*(\d+)/);
  if (frac && +frac[2]) { total += +frac[1] / +frac[2]; return total; }
  const n = t.match(/\d+(?:\.\d+)?/);
  if (n) { total += parseFloat(n[0]); any = true; }
  return any ? total : null;
}

// Units we recognise at the start of an ingredient line. The value is a canonical unit.
export const UNITS = {
  g: "g", gram: "g", kg: "kg", mg: "mg",
  ml: "ml", cl: "cl", dl: "dl", l: "l", liter: "l",
  spsk: "spsk", tsk: "tsk", knivspids: "knivspids", nip: "knivspids",
  fed: "fed", stilk: "stilk", stilke: "stilk", stk: "stk", stykke: "stk", stykker: "stk",
  skive: "skive", skiver: "skive", dåse: "dåse", dåser: "dåse", ds: "dåse",
  bundt: "bundt", bdt: "bundt", håndfuld: "håndfuld", pose: "pose", pakke: "pakke",
  glas: "glas", kvist: "kvist", kviste: "kvist", blad: "blad", blade: "blad",
};

// Density (g per ml) for foods that are not water-like.
const DENSITY = [
  [/olie|fedt|margarine/, 0.92], [/smør/, 0.96], [/sirup|honning|agave/, 1.4], [/mel\b|hvedemel|majsstivelse|kakao/, 0.55],
  [/sukker|flormelis/, 0.85], [/salt/, 1.2], [/ris\b|havregryn|couscous|bulgur|linser/, 0.8], [/fløde|piskefløde/, 1.0],
];
export const density = (name) => { const t = (name || "").toLowerCase(); for (const [re, d] of DENSITY) if (re.test(t)) return d; return 1; };

// Typical weight (g) of one piece, matched on the ingredient name.
const PIECE = [
  [/svinekæb/, 68], [/hvidløg/, 4], [/citrongræs/, 20], [/stjerneanis/, 1], [/laurbær/, 0.2], [/kanelstang/, 3],
  [/rød chili|grøn chili|chili/, 15], [/ingefær/, 20], [/forårsløg/, 15], [/rødløg/, 120], [/løg/, 110],
  [/gulerod/, 100], [/kartoffel/, 90], [/søde kartoffel/, 250], [/tomat/, 100], [/æg\b|ægge/, 55], [/citron/, 100], [/lime/, 60],
  [/peberfrugt/, 160], [/aubergine/, 250], [/squash/, 250], [/agurk/, 300], [/avocado/, 150], [/champignon/, 20],
  [/kyllingebryst|kyllingefilet/, 150], [/kyllingelår/, 120], [/bøf/, 150], [/pølse/, 80], [/bolle/, 60], [/æble/, 150], [/banan/, 120],
  [/appelsin/, 130], [/rødbede/, 100], [/porre/, 150], [/selleri/, 40], [/broccoli/, 300], [/blomkål/, 500], [/hvidkål|spidskål/, 800],
];
const BY_UNIT = { dåse: 400, pose: 200, pakke: 250, bundt: 50, håndfuld: 25, glas: 200, skive: 30, kvist: 2, blad: 1, stilk: 30, fed: 4, knivspids: 0.5 };

// → { g, sure } g = weight in grams; sure = false when it is a guess the user should check.
export function toGrams(qty, unit, name) {
  const n = qty ?? 1;
  const nm = (name || "").toLowerCase();
  switch (unit) {
    case "g": return { g: n, sure: true };
    case "kg": return { g: n * 1000, sure: true };
    case "mg": return { g: n / 1000, sure: true };
    case "ml": return { g: n * density(nm), sure: true };
    case "cl": return { g: n * 10 * density(nm), sure: true };
    case "dl": return { g: n * 100 * density(nm), sure: true };
    case "l": return { g: n * 1000 * density(nm), sure: true };
    case "spsk": return { g: n * 15 * density(nm), sure: true };
    case "tsk": return { g: n * 5 * density(nm), sure: true };
  }
  // pieces: stk, fed, stilk … or no unit at all
  for (const [re, w] of PIECE) if (re.test(nm)) {
    if (unit === "fed" && !/hvidløg/.test(nm)) break;
    return { g: n * w, sure: true };
  }
  if (unit && BY_UNIT[unit]) return { g: n * BY_UNIT[unit], sure: false };
  return { g: n * 100, sure: false };
}

// Cooking turns dry pasta, rice and noodles into roughly 2.8 times the weight.
export const COOK_FACTOR = 2.8;
export const GRAINS = /\b(pasta|spaghetti|makaroni|penne|fusilli|tagliatelle|nudler|nudel|glasnudler|risnudler|ris|couscous|bulgur|quinoa)\b/i;
