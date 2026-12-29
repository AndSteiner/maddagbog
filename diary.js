// Pure helpers: how a diary entry maps to and from a Home Assistant to-do item.

export const MEALS = [
  { key: "morgen", name: "Morgenmad", color: "#e9a42b" },
  { key: "frokost", name: "Frokost", color: "#3a8a50" },
  { key: "aften", name: "Aftensmad", color: "#d9402a" },
  { key: "snack", name: "Snack", color: "#b5773a" },
  { key: "drikke", name: "Drikke", color: "#2f80c9" },
  { key: "mave", name: "Helbred", color: "#7a5cc0" },
];
// Severity for stomach-symptom entries.
export const SEVERITIES = [
  { key: "god", name: "God" },
  { key: "let", name: "Let" },
  { key: "middel", name: "Middel" },
  { key: "kraftig", name: "Kraftig" },
];
export const sevName = (k) => (SEVERITIES.find((s) => s.key === k) || SEVERITIES[1]).name;
// A stomach entry that is a symptom ("god" means the stomach is fine).
export const isSymptom = (e) => e.meal === "mave" && e.sev !== "god";
// The diary stores its settings (own foods) in one to-do item with this name and no date.
export const SETTINGS_SUMMARY = "⚙️ Maddagbog-indstillinger";
const OTHER = { key: "andet", name: "Andet", color: "#8a8580" };

export const mealOf = (key) => MEALS.find((m) => m.key === key) || OTHER;

const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const shiftDay = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };

// HA item → entry. `due` is "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM:SS+01:00".
export function parseItem(item) {
  const due = item.due || "";
  const date = /^\d{4}-\d{2}-\d{2}/.test(due) ? due.slice(0, 10) : null;
  const time = due.length > 10 ? due.slice(11, 16) : "";
  const lines = (item.description || "").split("\n");
  // First line: "Frokost", "Frokost · 450 kcal" or, for symptoms, "Helbred · kraftig"
  const [first, ...tags] = lines[0].split("·").map((s) => s.trim().toLowerCase());
  const m = MEALS.find((x) => x.name.toLowerCase() === first || (x.key === "mave" && first === "mave"));
  const known = m || first === "andet";
  const note = (known ? lines.slice(1) : lines).join("\n").trim();
  const entry = { uid: item.uid, text: item.summary || "", date, time, meal: m ? m.key : "andet", note, kcal: null };
  if (known) {
    for (const t of tags) {
      const k = t.match(/^(\d+(?:[.,]\d+)?)\s*kcal$/);
      if (k) entry.kcal = Math.round(parseFloat(k[1].replace(",", ".")));
      else if (SEVERITIES.some((s) => s.key === t)) entry.sev = t;
    }
  }
  if (entry.meal === "mave" && !entry.sev) entry.sev = "let";
  return entry;
}

// Entry → service data for todo.add_item (summary in `item`).
function firstLine(e, m) {
  const kcal = e.kcal != null && e.kcal !== "" && m.key !== "mave" ? ` · ${Math.round(e.kcal)} kcal` : "";
  if (m.key === "andet") return kcal ? `Andet${kcal}` : "";
  return m.name + (m.key === "mave" ? ` · ${e.sev || "let"}` : "") + kcal;
}

export function toServiceData(e) {
  const m = mealOf(e.meal);
  const data = {
    item: e.text,
    description: [firstLine(e, m), e.note].filter(Boolean).join("\n"),
  };
  if (e.time) data.due_datetime = `${e.date} ${e.time}:00`;
  else data.due_date = e.date;
  return data;
}

export const sortEntries = (list) => [...list].sort((a, b) => {
  const x = a.time || "99", y = b.time || "99";
  if (x !== y) return x < y ? -1 : 1;
  return MEALS.indexOf(mealOf(a.meal)) - MEALS.indexOf(mealOf(b.meal));
});

export const dayText = (title, list) =>
  [title, ...list.map((e) => `${e.time || "–"} ${mealOf(e.meal).name}${e.meal === "mave" ? ` (${sevName(e.sev).toLowerCase()})` : ""}: ${e.text}${e.note ? ` (${e.note})` : ""}${e.kcal != null ? ` – ${e.kcal} kcal` : ""}`),
   ...(list.some((e) => e.kcal != null) ? [`I alt: ${list.reduce((s, e) => s + (e.kcal || 0), 0)} kcal`] : [])].join("\n");
