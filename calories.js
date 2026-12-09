// Calorie lookup: a built-in list of typical portions (rough estimates) and
// Open Food Facts for packaged products (free, no key, 10 searches/minute).

// [name, portion description, kcal per portion, search words]
const PORTIONS = [
  ["Pokebowl", "1 bowl", 600, "poke pokebowl bowl"],
  ["Sushi", "8 stk", 350, "sushi maki nigiri"],
  ["Dumplings", "6 stk", 300, "dumplings gyoza dumpling"],
  ["Arancini", "1 stk", 200, "arancini risbolle"],
  ["Forårsrulle", "1 stk", 150, "forårsrulle springroll spring"],
  ["Ramen", "1 skål", 600, "ramen nudelsuppe"],
  ["Pad thai", "1 portion", 650, "pad thai nudler wok"],
  ["Curry med ris", "1 portion", 650, "curry karry"],
  ["Burger", "1 stk", 550, "burger"],
  ["Pommes frites", "1 portion", 400, "pommes frites fritter"],
  ["Pizza", "1 hel", 900, "pizza"],
  ["Pizzastykke", "1 stk", 280, "pizza slice stykke"],
  ["Pasta med kødsovs", "1 portion", 650, "pasta spaghetti kødsovs bolognese"],
  ["Lasagne", "1 portion", 600, "lasagne"],
  ["Kylling med ris", "1 portion", 550, "kylling ris"],
  ["Frikadeller", "2 stk", 300, "frikadeller frikadelle"],
  ["Pølse i brød", "1 stk", 350, "pølse hotdog"],
  ["Salat med dressing", "1 stor", 400, "salat"],
  ["Sandwich", "1 stk", 450, "sandwich"],
  ["Wrap", "1 stk", 450, "wrap"],
  ["Smørrebrød", "1 stk", 250, "smørrebrød stykke"],
  ["Rugbrød", "1 skive", 100, "rugbrød"],
  ["Brød / bolle", "1 stk", 160, "brød bolle franskbrød toast"],
  ["Havregryn med mælk", "1 portion", 300, "havregryn grød"],
  ["Yoghurt / skyr", "200 g", 130, "yoghurt skyr"],
  ["Æg", "1 stk", 75, "æg"],
  ["Ost", "1 skive", 70, "ost"],
  ["Laks", "150 g", 300, "laks"],
  ["Kyllingebryst", "150 g", 250, "kylling kyllingebryst"],
  ["Bøf", "200 g", 400, "bøf oksekød steak"],
  ["Ris, kogte", "200 g", 260, "ris"],
  ["Pasta, kogt", "200 g", 300, "pasta"],
  ["Kartofler", "200 g", 160, "kartofler kartoffel"],
  ["Banan", "1 stk", 100, "banan"],
  ["Appelsin", "1 stk", 60, "appelsin"],
  ["Kiwi", "1 stk", 45, "kiwi"],
  ["Blåbær", "100 g", 55, "blåbær bær"],
  ["Nødder", "30 g", 180, "nødder mandler cashew"],
  ["Chips", "50 g", 270, "chips"],
  ["Chokolade", "25 g", 135, "chokolade"],
  ["Kage", "1 stk", 300, "kage"],
  ["Is", "1 kugle", 120, "is softice"],
  ["Kaffe, sort", "1 kop", 2, "kaffe"],
  ["Café latte", "300 ml", 150, "latte kaffe"],
  ["Cappuccino", "1 kop", 110, "cappuccino kaffe"],
  ["Te", "1 kop", 2, "te"],
  ["Vand", "1 glas", 0, "vand"],
  ["Øl", "33 cl", 140, "øl"],
  ["Alkoholfri øl", "33 cl", 70, "øl alkoholfri alkofri"],
  ["Sodavand", "33 cl", 140, "sodavand cola"],
  ["Juice", "25 cl", 110, "juice"],
  ["Kombucha", "33 cl", 55, "kombucha"],
];

const norm = (s) => (s || "").toLowerCase();

// Built-in matches: any word of the text that matches the start of a search word.
export function builtinMatches(text) {
  const words = norm(text).split(/[^a-zæøåäöüé]+/).filter((w) => w.length >= 2);
  if (!words.length) return [];
  return PORTIONS
    .map(([name, portion, kcal, keys]) => {
      const k = keys.split(" ");
      const score = words.filter((w) => k.some((x) => x === w || (w.length >= 4 && x.startsWith(w)) || (x.length >= 4 && w.startsWith(x)))).length;
      return { source: "skøn", name, portion, kcal, unit: "portion", score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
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
