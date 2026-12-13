// Fructose assessment. Only fructose-related factors count: excess (free)
// fructose, sorbitol and fructans (fructose chains: onion, garlic, inulin). No general sugar advice.
//
// Rule fields:
//   w      start-of-word stems to look for ("æble" also matches "æblejuice")
//   exact  the word must end there too (for short words like "rom")
//   not    exception words that never count ("æbleskive", "kirsebærtomat")
//   level  "høj" or "middel"
//   f      factor shown as a tag
//   why    short reason shown in the app

const RULES = [
  // ---------- fruit: excess fructose ----------
  { w: ["æble"], not: ["æbleskive", "æblecidereddike", "æbleeddike", "æble cider eddike", "æble-cidereddike", "æble eddike"], level: "høj", f: "Fruktose + sorbitol", why: "Æble har meget fri fruktose og sorbitol." },
  { w: ["pære", "pærer"], not: ["pæredansk"], level: "høj", f: "Fruktose + sorbitol", why: "Pære har meget fri fruktose og sorbitol." },
  { w: ["mango"], not: ["mangold"], level: "høj", f: "Fri fruktose", why: "Mango har meget fri fruktose." },
  { w: ["vandmelon"], level: "høj", f: "Fri fruktose", why: "Vandmelon har meget fri fruktose." },
  { w: ["kirsebær"], not: ["kirsebærtomat"], level: "høj", f: "Fruktose + sorbitol", why: "Kirsebær har både fri fruktose og sorbitol." },
  { w: ["aronia", "surbær"], level: "høj", f: "Sorbitol", why: "Aronia (surbær) har meget sorbitol." },
  { w: ["nordic grove", "nordicgrove"], level: "høj", f: "Sorbitol + fruktose", why: "København Kombucha Nordic Grove har aronia- og kirsebærjuice." },
  { w: ["figen", "figner"], level: "høj", f: "Fri fruktose", why: "Figner har meget fri fruktose." },
  { w: ["ronsin"], level: "høj", f: "Fruktose + sorbitol", why: "Ronsin indeholder 21,7 % æblejuice fra koncentrat." },
  { w: ["refreshingly light", "light tonic", "lys tonic"], level: "høj", f: "Fri fruktose", why: "Fever-Tree Refreshingly Light er sødet med ren fruktose." },
  { w: ["most"], exact: true, level: "høj", f: "Fruktose + sorbitol", why: "Most er som regel lavet af æbler." },
  { w: ["guava"], level: "middel", f: "Fri fruktose", why: "Guava kan give fri fruktose i større portioner." },
  // ---------- fruit: sorbitol ----------
  { w: ["blomme", "blommer", "sveske"], not: ["æggeblomme"], level: "høj", f: "Sorbitol", why: "Blommer og svesker har meget sorbitol." },
  { w: ["brombær"], level: "høj", f: "Sorbitol", why: "Brombær har meget sorbitol." },
  { w: ["fersken", "ferskner", "nektarin"], level: "høj", f: "Sorbitol", why: "Ferskner og nektariner har meget sorbitol." },
  { w: ["abrikos"], level: "høj", f: "Sorbitol", why: "Abrikoser har meget sorbitol." },
  { w: ["litchi", "lychee"], level: "høj", f: "Sorbitol", why: "Litchi har meget sorbitol." },
  { w: ["avocado"], level: "middel", f: "Sorbitol", why: "Avocado har sorbitol – en skive går ofte, en halv eller mere kan give problemer." },
  { w: ["kokosvand"], level: "middel", f: "Sorbitol", why: "Kokosvand har sorbitol i større mængder." },
  // ---------- vegetables ----------
  { w: ["asparges"], level: "høj", f: "Fri fruktose", why: "Asparges har overskud af fruktose." },
  { w: ["sukkerært"], level: "høj", f: "Fri fruktose", why: "Sukkerærter har overskud af fruktose." },
  { w: ["majs", "corn"], not: ["majssirup", "cornflakes", "majsstivelse", "corn syrup"], level: "middel", f: "Sorbitol", why: "Majs har sorbitol i større portioner." },
  // ---------- fructans (chains of fructose) ----------
  { w: ["hvidløg", "løg", "rødløg", "skalotteløg", "perleløg", "syltede løg", "ristede løg", "løgpulver", "hvidløgspulver", "onion", "garlic", "shallot"], not: ["purløg", "forårsløg", "hvidløgsolie", "hvidløgsinfus", "løgtop"], level: "høj", f: "Fruktaner", why: "Løg og hvidløg har mange fruktaner (kæder af fruktose)." },
  { w: ["forårsløg"], level: "middel", f: "Fruktaner", why: "Den hvide del af forårsløg har fruktaner – den grønne top er fin." },
  { w: ["porre", "porrer"], level: "middel", f: "Fruktaner", why: "Porre har fruktaner, mest i den hvide del." },
  { w: ["inulin", "cikorie", "cichorie", "oligofruktose", "fruktooligosakkarid", "yacón", "yacon"], level: "høj", f: "Fruktaner", why: "Inulin, cikorie og yacón er rene fruktaner." },
  { w: ["fos"], exact: true, level: "høj", f: "Fruktaner", why: "FOS er fruktaner." },
  { w: ["artiskok", "jordskok"], level: "høj", f: "Fruktaner", why: "Artiskok og jordskok har mange fruktaner." },
  { w: ["cashew"], level: "høj", f: "Fruktaner", why: "Cashewnødder har mange fruktaner." },
  { w: ["pistacie", "pistachio"], level: "middel", f: "Fruktaner", why: "Pistacienødder har fruktaner – lidt går, en håndfuld kan give problemer." },
  { w: ["rosenkål"], level: "middel", f: "Fruktaner", why: "Rosenkål har fruktaner i større portioner." },
  { w: ["blomkål"], level: "middel", f: "Mannitol", why: "Blomkål har mannitol, der virker som sorbitol." },
  { w: ["svampe", "champignon", "shiitake", "portobello"], level: "middel", f: "Mannitol", why: "Svampe har mannitol, der virker som sorbitol." },
  // ---------- sweeteners ----------
  { w: ["honning"], not: ["honningmelon"], level: "høj", f: "Fri fruktose", why: "Honning består mest af fri fruktose." },
  { w: ["agave"], level: "høj", f: "Fri fruktose", why: "Agavesirup er meget fruktoserig." },
  { w: ["glukose-fruktose", "fruktose-glukose", "fruktosesirup", "majssirup", "corn syrup", "isoglukose", "hfcs"], level: "høj", f: "Fri fruktose", why: "Fruktosesirup giver overskud af fruktose." },
  { w: ["fruktose"], not: ["fruktosefri", "fruktose-glukose", "fruktosesirup", "fruktosemal"], level: "høj", f: "Fri fruktose", why: "Tilsat fruktose." },
  { w: ["sorbitol", "e420"], level: "høj", f: "Sorbitol", why: "Sorbitol hæmmer optagelsen af fruktose." },
  { w: ["mannitol", "e421", "xylitol", "e967", "maltitol", "e965", "isomalt", "e953"], level: "høj", f: "Polyoler", why: "Sukkeralkoholer virker som sorbitol." },
  { w: ["sukkerfri", "tyggegummi", "pastil"], level: "middel", f: "Sorbitol", why: "Sukkerfri slik og tyggegummi er ofte sødet med sorbitol." },
  // ---------- drinks ----------
  { w: ["dessertvin", "sødvin", "hedvin", "portvin"], level: "høj", f: "Fri fruktose", why: "Søde vine har overskud af fruktose." },
  { w: ["rom"], exact: true, level: "høj", f: "Fri fruktose", why: "Rom har overskud af fruktose." },
  { w: ["cider"], not: ["cidereddike", "cider eddike"], level: "middel", f: "Fruktose + sorbitol", why: "Cider laves af æbler eller pærer." },
  { w: ["kombucha"], level: "middel", f: "Mulig fri fruktose", why: "Kombucha kan have fri fruktose, især med frugtjuice – hold dig til et lille glas." },
  { w: ["appelsinjuice", "appelsin juice", "appelsinsaft", "grapejuice", "grape juice", "grapefrugtjuice", "mandarinjuice", "clementinjuice", "citronjuice", "citronsaft", "limejuice", "limesaft"], level: "lav", big: "middel", f: "Fruktose (i balance)", why: "Citrusjuice har fruktose og glukose i balance og ingen sorbitol – et lille glas (1–1,5 dl) er fint, store glas giver meget fruktose på én gang." },
  { w: ["juice", "smoothie"], not: ["appelsinjuice", "appelsin juice", "appelsinsaft", "grapejuice", "grape juice", "grapefrugtjuice", "mandarinjuice", "clementinjuice", "citronjuice", "citronsaft", "limejuice", "limesaft"], level: "middel", f: "Fri fruktose", why: "Juice og smoothies samler fruktose fra meget frugt." },
  { w: ["ingefærshot", "shot"], not: ["shotglas"], level: "middel", f: "Mulig fri fruktose", why: "Shots er tit lavet på æblejuice." },
  // ---------- dried / processed fruit ----------
  { w: ["rosin", "daddel", "dadler", "tørret frugt", "tørrede", "tranebær"], level: "middel", f: "Fri fruktose", why: "Tørret frugt er koncentreret fruktose." },
  { w: ["syltetøj", "marmelade", "kompot", "chutney"], level: "middel", f: "Mulig fri fruktose", why: "Afhænger af frugten – æble, pære, mango og kirsebær er værst." },
  { w: ["frugt"], exact: true, level: "middel", f: "Mulig fri fruktose", why: "Afhænger af frugten – skriv gerne hvilken." },
  { w: ["frugtsalat", "frugtyoghurt", "frugtstang", "frugtbar"], level: "middel", f: "Mulig fri fruktose", why: "Afhænger af frugten – æble, pære og mango er værst." },
  { w: ["müsli", "musli", "granola", "proteinbar"], level: "middel", f: "Mulig fri fruktose", why: "Indeholder ofte tørret frugt, honning eller sorbitol." },
  // ---------- sauces ----------
  { w: ["sweet chili", "teriyaki", "hoisin", "bbq", "barbecue", "ketchup", "takoyaki", "sød sauce", "honningdressing", "glace"], level: "middel", f: "Mulig fri fruktose", why: "Søde saucer er tit sødet med fruktosesirup eller honning – tjek ingredienserne." },
];

// Foods recognised as fructose-friendly (no notable free fructose or sorbitol).
const SAFE = [
  "ris", "risotto", "sushi", "nudler", "pasta", "kartofler", "kartoffel", "pommes", "brød", "rugbrød", "havregryn", "grød",
  "kylling", "oksekød", "svinekød", "kød", "fisk", "laks", "tun", "tuna", "sashimi", "edamame", "rejer", "torsk", "æg", "tofu",
  "ost", "mælk", "yoghurt", "skyr", "smør", "fløde",
  "banan", "appelsin", "mandarin", "clementin", "kiwi", "jordbær", "blåbær", "hindbær", "ananas", "citron", "lime", "druer", "papaya",
  "gulerod", "gulerødder", "agurk", "tomat", "salat", "spinat", "kål", "squash", "aubergine", "broccoli", "bønnespirer",
  "kaffe", "te", "vand", "øl", "whissin", "tanqueray", "tonic", "leffe", "warsteiner",
];

const LETTER = "a-zæøåäöüé";
// Portion words right before the food (at most one word in between: "lidt frisk avocado").
const PORTION_DOWN = new RegExp(`(?:^|[^${LETTER}])(lidt|en smule|smule|en skive|skive|skiver|et stykke|lille|små|halv|1/2|1/4|kvart|en spsk|1 spsk|en tsk)\\s+(?:[${LETTER}-]+\\s+)?$`, "i");
const PORTION_UP = new RegExp(`(?:^|[^${LETTER}])(meget|masser af|stor|stort|store|hel|helt|hele|2|3|4|to|tre|fire|dobbelt)\\s+(?:[${LETTER}-]+\\s+)?$`, "i");

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const compile = (r) => ({
  ...r,
  re: new RegExp(`(^|[^${LETTER}])(${r.w.map(reEsc).join("|")})${r.exact ? `(?![${LETTER}])` : ""}`, "i"),
  notRe: r.not ? new RegExp(r.not.map(reEsc).join("|"), "gi") : null,
});
const COMPILED = RULES.map(compile);
const SAFE_RE = new RegExp(`(^|[^${LETTER}])(${SAFE.map(reEsc).join("|")})(?![${LETTER}])`, "gi");

const LEVELS = ["lav", "middel", "høj"];
const shift = (level, n) => LEVELS[Math.max(0, Math.min(2, LEVELS.indexOf(level) + n))];

// Own foods: [{ word, level: "høj" | "middel" | "ok" }]
function ownRules(own = []) {
  return own.filter((o) => o && o.word && o.word.trim()).map((o) => compile({
    w: [o.word.trim().toLowerCase()], level: o.level, own: true,
    f: "Din egen regel",
    why: o.level === "høj" ? "Du har markeret, at du ikke tåler det." :
         o.level === "middel" ? "Du har markeret, at du kun tåler lidt." : "Du har markeret, at du tåler det fint.",
  }));
}

// Which rules match a piece of text, with portion adjustment.
// Returns { hits (middel/høj), small (dropped to lav by portion), safe (recognised OK words) }
export function matchText(text, own = []) {
  let t = ` ${(text || "").toLowerCase()} `;
  const hits = [];
  const safe = [];
  // Own rules first. "ok" removes the word so built-in rules can't flag it.
  for (const r of ownRules(own)) {
    const m = t.match(r.re);
    if (!m) continue;
    if (r.level === "ok") { safe.push(m[2]); t = t.replace(new RegExp(reEsc(m[2]), "gi"), " "); }
    else hits.push(hitFrom(r, m, t));
  }
  for (const r of COMPILED) {
    const cleaned = r.notRe ? t.replace(r.notRe, " ") : t;
    const m = cleaned.match(r.re);
    if (!m || hits.some((h) => h.word === m[2])) continue;
    hits.push(hitFrom(r, m, cleaned));
  }
  for (const m of t.matchAll(SAFE_RE)) if (!safe.includes(m[2])) safe.push(m[2]);
  return { hits: hits.filter((h) => h.level !== "lav"), small: hits.filter((h) => h.level === "lav"), safe };
}

// A volume of 2.5 dl or more written just before the word ("3 dl", "33 cl", "0,5 l").
function bigVolume(text, at) {
  const v = text.slice(Math.max(0, at - 20), at + 1).match(/(\d+(?:[.,]\d+)?)\s*(ml|cl|dl|l)\b[^\d]*$/);
  if (!v) return null;
  const ml = parseFloat(v[1].replace(",", ".")) * { ml: 1, cl: 10, dl: 100, l: 1000 }[v[2]];
  return ml >= 250;
}

// For drinks: a written volume decides; without one, words like "stort glas" do.
function bigPortion(before, text, at) {
  const big = bigVolume(text, at);
  return big === null ? PORTION_UP.test(before) : big;
}

function hitFrom(r, m, text) {
  const before = text.slice(Math.max(0, m.index - 30), m.index + m[1].length);
  let level = r.level, portion = "";
  if (!r.own && PORTION_DOWN.test(before)) { level = shift(level, -1); portion = "lille portion"; }
  else if (!r.own && r.big && bigPortion(before, text, m.index)) { level = r.big; portion = "stort glas"; }
  else if (!r.own && level === "middel" && PORTION_UP.test(before)) { level = "høj"; portion = "stor portion"; }
  return { word: m[2], level, factor: r.f, why: r.why, portion, own: !!r.own };
}

// Score: høj = 3, middel = 1. A meal at 3+ counts as high (stacking).
const score = (hits) => hits.reduce((s, h) => s + (h.level === "høj" ? 3 : 1), 0);

// Day summary for the food entries of one day (symptom entries left out).
export function assessDay(entries, own = []) {
  const meals = entries.map((entry) => {
    const r = matchText(`${entry.text}\n${entry.note || ""}`, own);
    const s = score(r.hits);
    const stacked = s >= 3 && !r.hits.some((h) => h.level === "høj");
    return { entry, ...r, score: s, stacked };
  });
  const flagged = meals.filter((m) => m.hits.length || m.small.length);
  const safe = [...new Set(meals.flatMap((m) => m.safe))];
  const total = meals.reduce((s, m) => s + m.score, 0);
  const highMeals = meals.filter((m) => m.score >= 3).length;

  let level, title, text;
  if (!entries.length) {
    level = "ingen"; title = "Ingen måltider"; text = "Skriv dagens måltider, så vurderer jeg dem.";
  } else if (highMeals) {
    level = "høj"; title = "Høj fruktosebelastning";
    text = highMeals === 1
      ? "Ét måltid har en høj belastning af fri fruktose eller sorbitol."
      : `${highMeals} måltider har en høj belastning af fri fruktose eller sorbitol.`;
  } else if (total >= 2) {
    level = "middel"; title = "Middel fruktosebelastning";
    text = "Flere ting giver lidt fruktose eller sorbitol. Fordelt over dagen går det ofte – samlet i ét måltid kan det lægge sig oven i hinanden.";
  } else if (total === 1) {
    level = "middel"; title = "Lav til middel";
    text = "Én ting kan give lidt fruktose eller sorbitol – resten ser fint ud.";
  } else {
    level = "lav"; title = "Lav fruktosebelastning";
    text = "Ingen kendte kilder til fri fruktose eller sorbitol i det, du har skrevet.";
  }
  return { level, title, text, meals: flagged, safe, total };
}

// ---------- patterns: which flagged foods come before stomach symptoms ----------
const SEV = { let: 1, middel: 2, kraftig: 3 };
const at = (e, fallback) => new Date(`${e.date}T${e.time || fallback}:00`);

// entries: all entries (food + symptom). Looks `days` days back from `endDay`.
// A food counts as "followed by symptoms" if a symptom is logged 30 min – 24 h after it.
export function patterns(entries, endDay, own = [], days = 30) {
  const end = new Date(`${endDay}T23:59:59`);
  const start = new Date(end); start.setDate(start.getDate() - days + 1); start.setHours(0, 0, 0, 0);
  const inRange = entries.filter((e) => { const d = at(e, "12:00"); return d >= start && d <= end; });
  const symptoms = inRange.filter((e) => e.meal === "mave").map((e) => ({ t: at(e, "18:00"), sev: SEV[e.sev] || 1 }));
  const foods = inRange.filter((e) => e.meal !== "mave");
  const loggedDays = new Set(foods.map((e) => e.date)).size;
  const symptomDays = new Set(inRange.filter((e) => e.meal === "mave").map((e) => e.date)).size;

  const stats = new Map();
  for (const f of foods) {
    const t = at(f, "12:00");
    const followed = symptoms.filter((s) => s.t - t >= 0.5 * 3600e3 && s.t - t <= 24 * 3600e3);
    const { hits, small } = matchText(`${f.text}\n${f.note || ""}`, own);
    for (const h of [...hits, ...small]) {
      const s = stats.get(h.word) || { word: h.word, factor: h.factor, eaten: 0, followed: 0, sev: 0 };
      s.eaten++;
      if (followed.length) { s.followed++; s.sev = Math.max(s.sev, ...followed.map((x) => x.sev)); }
      stats.set(h.word, s);
    }
  }
  const list = [...stats.values()]
    .map((s) => ({ ...s, rate: s.followed / s.eaten }))
    .sort((a, b) => b.rate - a.rate || b.eaten - a.eaten);
  return { days, loggedDays, symptomDays, symptomCount: symptoms.length, list };
}
