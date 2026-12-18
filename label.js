// Reads a food label from OCR text: name hint, kcal per 100 g/ml, ingredients and package size.
// Pure functions, so they can be tested without a camera.

const num = (s) => parseFloat(String(s).replace(",", "."));

// kcal per 100 g/ml. Handles "211 kJ/50,4 kcal", "kJ/kcal 859/205", "Energi 603 kcal" and kJ only.
export function kcalFromText(text) {
  const t = text.replace(/\s+/g, " ").replace(/[|]/g, "/");
  let m = t.match(/(\d+(?:[.,]\d+)?)\s*kj\s*\/?\s*(\d+(?:[.,]\d+)?)\s*kcal/i);
  if (m) return Math.round(num(m[2]));
  m = t.match(/kj\s*\/\s*kcal\)?[^\d]{0,40}(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/i);
  if (m) return Math.round(num(m[2]));
  m = t.match(/(\d+(?:[.,]\d+)?)\s*kcal/i);
  if (m) return Math.round(num(m[1]));
  m = t.match(/(\d+(?:[.,]\d+)?)\s*kj/i);
  if (m) return Math.round(num(m[1]) / 4.184);
  return null;
}

// Sugars per 100 g/ml: "heraf sukkerarter 3,3 g", "of which sugars 5 g". Not "sukkerfri".
export function sugarsFromText(text) {
  const t = text.replace(/\s+/g, " ");
  const m = t.match(/(?:heraf\s+)?(?:sukkerarter|sukker|sugars?)\s*[:.]?\s*(\d+(?:[.,]\d+)?)\s*g\b/i) || t.match(/of\s+which\s+sugars?\s*[:.]?\s*(\d+(?:[.,]\d+)?)\s*g/i);
  return m ? num(m[1]) : null;
}

// Per 100 ml or per 100 g.
export function unitFromText(text) {
  if (/(pr\.?|per|pro)\s*100\s*ml/i.test(text)) return "ml";
  if (/(pr\.?|per|pro)\s*100\s*g/i.test(text)) return "g";
  return /\b\d+(?:[.,]\d+)?\s*(ml|cl|l)\b/i.test(text) ? "ml" : "g";
}

// The ingredient list: from "Ingredienser:" to the nutrition table or storage advice.
export function ingredientsFromText(text) {
  const m = text.match(/(?:ingredienser|ingredients|zutaten|ingredienter)\s*[:;.]?\s*([\s\S]*?)(?=næringsindhold|næringsværdi|nutrition|opbevar|storage|bedst før|best before|allerg|fremstillet|\n\s*\n|$)/i);
  if (!m) return "";
  return m[1].replace(/\s+/g, " ").replace(/^[\s:.;]+|[\s.;]+$/g, "").slice(0, 600);
}

// Package size in ml or g, e.g. "25 cl", "380g e", "Nettovægt: 300 g".
export function sizeFromText(text) {
  const t = text.replace(/\s+/g, " ");
  const tries = [
    /(?:nettovægt|netto|net\s*wt|indhold|nettoinhalt)\s*[:.]?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)\b/i,
    /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)\s*℮/i,
    /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)\s+e\b/i,
  ];
  for (const re of tries) {
    const m = t.match(re);
    if (m) return toBase(num(m[1]), m[2]);
  }
  // Fallback: a volume that is not "100 ml" (the nutrition basis).
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(cl|l)\b/gi)) return toBase(num(m[1]), m[2]);
  return null;
}

function toBase(n, unit) {
  const u = unit.toLowerCase();
  const f = { kg: 1000, g: 1, ml: 1, cl: 10, l: 1000 }[u];
  return { amount: Math.round(n * f), unit: u === "kg" || u === "g" ? "g" : "ml" };
}

// Everything at once. Missing values come back as null/"" so the user can fill them in.
export function parseLabel(text) {
  return {
    kcal100: kcalFromText(text),
    sugar100: sugarsFromText(text),
    unit: unitFromText(text),
    ingredients: ingredientsFromText(text),
    size: sizeFromText(text),
  };
}
