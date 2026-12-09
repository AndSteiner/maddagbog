// Fructose assessment: looks for known sources of excess (free) fructose and
// sorbitol in what was written. Only fructose-related factors count.
//
// Each rule: words (start-of-word stems), optional `not` (exceptions),
// level "høj" or "middel", factor and a short reason shown in the app.

const RULES = [
  // --- excess fructose ---
  { w: ["æble"], not: ["æbleskive"], level: "høj", f: "Fruktose + sorbitol", why: "Æble har meget fri fruktose og sorbitol." },
  { w: ["pære", "pærer"], not: ["pæredansk"], level: "høj", f: "Fruktose + sorbitol", why: "Pære har meget fri fruktose og sorbitol." },
  { w: ["mango"], not: ["mangold"], level: "høj", f: "Fri fruktose", why: "Mango har meget fri fruktose." },
  { w: ["vandmelon"], level: "høj", f: "Fri fruktose", why: "Vandmelon har meget fri fruktose." },
  { w: ["kirsebær"], level: "høj", f: "Fruktose + sorbitol", why: "Kirsebær har både fri fruktose og sorbitol." },
  { w: ["figen", "figner"], level: "høj", f: "Fri fruktose", why: "Figner har meget fri fruktose." },
  { w: ["honning"], not: ["honningmelon"], level: "høj", f: "Fri fruktose", why: "Honning består mest af fri fruktose." },
  { w: ["agave"], level: "høj", f: "Fri fruktose", why: "Agavesirup er meget fruktoserig." },
  { w: ["glukose-fruktose", "fruktose-glukose", "fruktosesirup", "majssirup", "isoglukose", "hfcs"], level: "høj", f: "Fri fruktose", why: "Fruktosesirup giver overskud af fruktose." },
  { w: ["fruktose"], not: ["fruktosefri", "fruktose-glukose", "fruktosesirup"], level: "høj", f: "Fri fruktose", why: "Tilsat fruktose." },
  { w: ["asparges"], level: "høj", f: "Fri fruktose", why: "Asparges har overskud af fruktose." },
  { w: ["sukkerært"], level: "høj", f: "Fri fruktose", why: "Sukkerærter har overskud af fruktose." },
  { w: ["dessertvin", "sødvin", "hedvin"], level: "høj", f: "Fri fruktose", why: "Søde vine har overskud af fruktose." },
  { w: ["rom"], exact: true, level: "høj", f: "Fri fruktose", why: "Rom har overskud af fruktose." },
  // --- sorbitol ---
  { w: ["sorbitol", "e420"], level: "høj", f: "Sorbitol", why: "Sorbitol hæmmer optagelsen af fruktose." },
  { w: ["blomme", "blommer", "sveske"], level: "høj", f: "Sorbitol", why: "Blommer og svesker har meget sorbitol." },
  { w: ["brombær"], level: "høj", f: "Sorbitol", why: "Brombær har meget sorbitol." },
  { w: ["fersken", "ferskner", "nektarin"], level: "høj", f: "Sorbitol", why: "Ferskner og nektariner har meget sorbitol." },
  { w: ["abrikos"], level: "høj", f: "Sorbitol", why: "Abrikoser har meget sorbitol." },
  { w: ["avocado"], level: "middel", f: "Sorbitol", why: "Avocado har sorbitol – en lille portion går ofte, en halv eller mere kan give problemer." },
  { w: ["sukkerfri", "tyggegummi"], level: "middel", f: "Sorbitol", why: "Sukkerfri slik og tyggegummi er ofte sødet med sorbitol." },
  { w: ["majs", "corn"], not: ["majssirup", "cornflakes"], level: "middel", f: "Sorbitol", why: "Majs har sorbitol i større portioner." },
  { w: ["kokosvand"], level: "middel", f: "Sorbitol", why: "Kokosvand har sorbitol i større mængder." },
  // --- possible hidden fructose ---
  { w: ["kombucha"], level: "middel", f: "Mulig fri fruktose", why: "Kombucha kan have fri fruktose, især med frugtjuice – hold dig til et lille glas." },
  { w: ["juice", "smoothie"], level: "middel", f: "Fri fruktose", why: "Juice og smoothies samler fruktose fra meget frugt." },
  { w: ["rosin", "daddel", "dadler", "tørret frugt", "tørrede"], level: "middel", f: "Fri fruktose", why: "Tørret frugt er koncentreret fruktose." },
  { w: ["syltetøj", "marmelade"], level: "middel", f: "Mulig fri fruktose", why: "Afhænger af frugten – æble, pære og kirsebær er værst." },
  { w: ["cider"], level: "middel", f: "Fruktose + sorbitol", why: "Cider laves af æbler eller pærer." },
  { w: ["sweet chili", "teriyaki", "hoisin", "bbq", "ketchup", "takoyaki", "sød sauce", "dressing"], level: "middel", f: "Mulig fri fruktose", why: "Søde saucer er tit sødet med fruktosesirup eller honning – tjek ingredienserne." },
];

const LETTER = "a-zæøåäöüé";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const COMPILED = RULES.map((r) => ({
  ...r,
  re: new RegExp(`(^|[^${LETTER}])(${r.w.map(esc).join("|")})${r.exact ? `(?![${LETTER}])` : ""}`, "i"),
  notRe: r.not ? new RegExp(r.not.map(esc).join("|"), "i") : null,
}));

// Which rules match one piece of text. An exception word removes the match
// only if it covers every occurrence (e.g. "æbleskiver" but not "æblejuice").
export function matchText(text) {
  const t = (text || "").toLowerCase();
  const hits = [];
  for (const r of COMPILED) {
    const cleaned = r.notRe ? t.replace(new RegExp(r.notRe.source, "gi"), " ") : t;
    const m = cleaned.match(r.re);
    if (m) hits.push({ word: m[2], level: r.level, factor: r.f, why: r.why });
  }
  return hits;
}

// Day summary: { level: "lav" | "middel" | "høj", title, text, items: [{ entry, hits }] }
export function assessDay(entries) {
  const items = entries
    .map((entry) => ({ entry, hits: matchText(`${entry.text}\n${entry.note || ""}`) }))
    .filter((x) => x.hits.length);
  const high = items.filter((x) => x.hits.some((h) => h.level === "høj")).length;
  const mid = items.length - high;
  let level, title, text;
  if (!entries.length) {
    level = "ingen"; title = "Ingen registreringer"; text = "Skriv dagens måltider, så vurderer jeg dem.";
  } else if (high) {
    level = "høj"; title = "Høj fruktosebelastning";
    text = `${high} ${high === 1 ? "måltid indeholder" : "måltider indeholder"} kendte kilder til fri fruktose eller sorbitol.`;
  } else if (mid >= 2) {
    level = "middel"; title = "Middel fruktosebelastning";
    text = "Flere ting kan give lidt fruktose eller sorbitol – det kan lægge sig oven i hinanden.";
  } else if (mid === 1) {
    level = "middel"; title = "Lav til middel";
    text = "Én ting kan give lidt fruktose eller sorbitol – resten ser fint ud.";
  } else {
    level = "lav"; title = "Lav fruktosebelastning";
    text = "Ingen kendte kilder til fri fruktose eller sorbitol i det, du har skrevet.";
  }
  return { level, title, text, items };
}
