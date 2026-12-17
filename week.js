// Week report: one finished week (Monday–Sunday) at a time. Energy in and out,
// fluid, activity, fructose level per day and stomach entries.
import { assessDay } from "./fructose.js?v=55";
import { ymd, shiftDay, sevName, isSymptom } from "./diary.js?v=55";
import { daySummary, activitiesFor, runOf, walkOf, fmtSleep } from "./garmin.js?v=55";

let ctx = null;   // hooks from app.js
let weekStart = null;
let token = 0;
const $ = (id) => document.getElementById(id);
const dlg = () => $("week-dlg");
const nf = (n) => Math.round(n).toLocaleString("da-DK");
const DAYS = ["man", "tir", "ons", "tor", "fre", "lør", "søn"];
const FX_NAME = { lav: "Lav", middel: "Middel", høj: "Høj", ingen: "–" };
const SEV_RANK = { let: 1, middel: 2, kraftig: 3 };

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
}

// Monday of the week that contains date string s.
function monday(s) {
  const d = new Date(`${s}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ymd(d);
}
function isoWeek(s) {
  const d = new Date(`${s}T12:00:00`);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const jan4 = new Date(d.getFullYear(), 0, 4, 12);
  return 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}
const lastFinished = () => shiftDay(monday(ymd(new Date())), -7);

export function initWeek(hooks) {
  ctx = hooks;
  $("week-btn").addEventListener("click", () => { weekStart = lastFinished(); open(); });
  $("week-close").addEventListener("click", () => dlg().close());
  $("week-prev").addEventListener("click", () => { weekStart = shiftDay(weekStart, -7); open(); });
  $("week-next").addEventListener("click", () => { weekStart = shiftDay(weekStart, 7); open(); });
  dlg().addEventListener("click", (e) => { if (e.target === dlg()) dlg().close(); });
}

async function open() {
  const my = ++token;
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(weekStart, i));
  const end = days[6];
  const fmt = (s, o) => new Date(`${s}T12:00:00`).toLocaleDateString("da-DK", o);
  const current = weekStart === monday(ymd(new Date()));
  $("week-title").textContent = `Uge ${isoWeek(weekStart)}${current ? " (i gang)" : ""}`;
  $("week-range").textContent = `${fmt(weekStart, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
  $("week-next").disabled = current;
  if (!dlg().open) dlg().showModal();

  // Diary part first (instant), Garmin fills in after.
  const perDay = days.map((d) => dayFacts(d));
  draw(perDay, null);
  if (!ctx.garminReady() || !ctx.conn()) return;
  const today = ymd(new Date());
  const g = await Promise.all(days.map(async (d) => {
    const [s, acts] = await Promise.all([
      daySummary(ctx.conn(), d, today).catch(() => null),
      activitiesFor(ctx.conn(), d).catch(() => []),
    ]);
    return { s, run: runOf(acts), walk: walkOf(acts) };
  }));
  if (my !== token) return;
  draw(perDay, g);
}

function dayFacts(d) {
  const list = ctx.entries().filter((e) => e.date === d);
  const foods = list.filter((e) => e.meal !== "mave");
  const stomach = list.filter((e) => e.meal === "mave");
  const symptoms = stomach.filter(isSymptom);
  const kc = foods.map(ctx.kcalOf).filter(Boolean);
  const drinks = foods.filter((e) => e.meal === "drikke");
  const fx = foods.length ? assessDay(foods, ctx.own()) : null;
  return {
    date: d,
    n: foods.length,
    kcal: kc.length ? kc.reduce((s, k) => s + k.kcal, 0) : null,
    ml: drinks.reduce((s, e) => s + (ctx.volumeOf(e.text) || 0), 0),
    drinkKcal: drinks.reduce((s, e) => s + (ctx.kcalOf(e)?.kcal || 0), 0),
    fx,
    symptoms,
    stomach,
    good: stomach.length > 0 && !symptoms.length,
  };
}

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function draw(perDay, g) {
  const logged = perDay.filter((d) => d.n);
  const eatenDays = perDay.filter((d) => d.kcal != null);
  const burned = g ? g.map((x) => x.s?.total).filter((x) => x != null) : [];
  const both = g ? perDay.map((d, i) => (d.kcal != null && g[i].s?.total != null ? d.kcal - g[i].s.total : null)).filter((x) => x != null) : [];
  const avgIn = avg(eatenDays.map((d) => d.kcal));
  const avgOut = avg(burned);
  const balSum = both.reduce((a, b) => a + b, 0);

  const stat = (label, value, sub) => h("div", { class: "wk-stat" }, h("small", {}, label), h("b", {}, value), sub ? h("span", {}, sub) : null);

  // Energy
  const energy = h("section", { class: "wk-card" },
    h("h3", {}, "Energi"),
    h("div", { class: "wk-stats" },
      stat("Indtaget pr. dag", avgIn != null ? `${nf(avgIn)} kcal` : "–", `${eatenDays.length} af 7 dage med kcal`),
      stat("Forbrændt pr. dag", avgOut != null ? `${nf(avgOut)} kcal` : g ? "–" : "…", g ? "Garmin" : "henter Garmin…"),
      stat("Balance for ugen", both.length ? `${balSum > 0 ? "+" : balSum < 0 ? "−" : ""}${nf(Math.abs(balSum))} kcal` : "–",
        both.length ? `${balSum > 0 ? "overskud" : "underskud"} over ${both.length} dage` : ""),
      stat("Snit pr. dag", both.length ? `${avg(both) > 0 ? "+" : avg(both) < 0 ? "−" : ""}${nf(Math.abs(avg(both)))} kcal` : "–", both.length ? (avg(both) > 0 ? "overskud" : "underskud") : ""),
    ),
  );

  // Fluid
  const fluidDays = perDay.filter((d) => d.ml > 0);
  const fluid = h("section", { class: "wk-card" },
    h("h3", {}, "Væske"),
    h("div", { class: "wk-stats" },
      stat("Pr. dag", fluidDays.length ? `${(avg(fluidDays.map((d) => d.ml)) / 1000).toFixed(1).replace(".", ",")} l` : "–", `${fluidDays.length} ${fluidDays.length === 1 ? "dag" : "dage"} med drikke`),
      stat("kcal fra drikke", fluidDays.length ? `${nf(avg(perDay.filter((d) => d.drinkKcal).map((d) => d.drinkKcal)) || 0)} kcal` : "–", "pr. dag"),
    ),
  );

  // Activity (Garmin)
  let activity = null;
  if (g) {
    const runs = g.filter((x) => x.run), walks = g.filter((x) => x.walk);
    const runKm = runs.reduce((s, x) => s + (x.run.km || 0), 0);
    const walkKm = walks.reduce((s, x) => s + (x.walk.km || 0), 0);
    const steps = avg(g.map((x) => x.s?.steps).filter((x) => x != null));
    const sleep = avg(g.map((x) => x.s?.sleepMin).filter((x) => x != null));
    activity = h("section", { class: "wk-card" },
      h("h3", {}, "Aktivitet og søvn"),
      h("div", { class: "wk-stats" },
        stat("Løb", runs.length ? `${runs.length} ${runs.length === 1 ? "tur" : "ture"}` : "Ingen", runs.length ? `${runKm.toLocaleString("da-DK", { maximumFractionDigits: 1 })} km` : ""),
        stat("Gåture", walks.length ? `${walks.length} ${walks.length === 1 ? "tur" : "ture"}` : "Ingen", walks.length ? `${walkKm.toLocaleString("da-DK", { maximumFractionDigits: 1 })} km` : ""),
        stat("Skridt pr. dag", steps != null ? nf(steps) : "–"),
        stat("Søvn pr. nat", sleep != null ? fmtSleep(Math.round(sleep)) : "–"),
      ),
    );
  }

  // Fructose
  const lvCount = { lav: 0, middel: 0, høj: 0 };
  const sources = new Map();
  for (const d of perDay) {
    if (!d.fx) continue;
    if (d.fx.level in lvCount) lvCount[d.fx.level]++;
    for (const m of d.fx.meals) for (const hit of m.hits) {
      const k = hit.word.toLowerCase();
      const cur = sources.get(k) || { n: 0, level: hit.level, days: new Set() };
      cur.n++; cur.days.add(d.date);
      sources.set(k, cur);
    }
  }
  const top = [...sources.entries()].sort((a, b) => b[1].days.size - a[1].days.size || b[1].n - a[1].n).slice(0, 6);
  const fructose = h("section", { class: "wk-card" },
    h("h3", {}, "Fruktose"),
    h("div", { class: "wk-levels" },
      ["lav", "middel", "høj"].map((l) => h("span", { "data-level": l }, h("i", { class: "fx-dot" }), `${FX_NAME[l]}: ${lvCount[l]} ${lvCount[l] === 1 ? "dag" : "dage"}`)),
    ),
    top.length
      ? h("ul", { class: "wk-list" }, top.map(([w, s]) => h("li", { "data-level": s.level }, h("i", { class: "fx-dot" }), h("span", {}, w), h("small", {}, `${s.days.size} ${s.days.size === 1 ? "dag" : "dage"}`))))
      : h("p", { class: "muted-line" }, "Ingen kilder til fri fruktose eller sorbitol i ugen."),
  );

  // Stomach
  const sym = perDay.flatMap((d) => d.symptoms.map((e) => ({ ...e, day: d.date })));
  const all = perDay.flatMap((d) => d.stomach.map((e) => ({ ...e, day: d.date })));
  const symDays = new Set(sym.map((e) => e.day)).size;
  const goodDays = perDay.filter((d) => d.good).length;
  const stomach = h("section", { class: "wk-card" },
    h("h3", {}, "Mave"),
    all.length
      ? h("ul", { class: "wk-list" }, all.map((e) => h("li", { "data-sev": e.sev },
          h("span", {}, `${DAYS[(new Date(`${e.day}T12:00:00`).getDay() + 6) % 7]} · ${e.text}`),
          h("small", {}, sevName(e.sev).toLowerCase()))))
      : h("p", { class: "muted-line" }, "Ingen maveregistreringer."),
    all.length ? h("p", { class: "muted-line" }, [
      sym.length ? `Symptomer på ${symDays} ${symDays === 1 ? "dag" : "dage"}.` : "Ingen symptomer.",
      goodDays ? `God mave på ${goodDays} ${goodDays === 1 ? "dag" : "dage"}.` : "",
    ].filter(Boolean).join(" ")) : null,
  );

  // Day by day
  const rows = perDay.map((d, i) => {
    const out = g?.[i]?.s?.total;
    const bal = d.kcal != null && out != null ? d.kcal - out : null;
    const worst = d.symptoms.reduce((m, e) => Math.max(m, SEV_RANK[e.sev] || 1), 0);
    const tr = h("tr", { class: "wk-row", onclick: () => { dlg().close(); ctx.goDay(d.date); } },
      h("th", {}, DAYS[i], h("small", {}, ` ${new Date(`${d.date}T12:00:00`).getDate()}.`)),
      h("td", {}, d.kcal != null ? nf(d.kcal) : "–"),
      h("td", {}, out != null ? nf(out) : g ? "–" : "…"),
      h("td", { "data-sign": bal == null ? null : bal > 0 ? "plus" : "minus" }, bal != null ? `${bal > 0 ? "+" : "−"}${nf(Math.abs(bal))}` : ""),
      h("td", {}, d.fx ? h("i", { class: "fx-dot", "data-level": d.fx.level, title: FX_NAME[d.fx.level] }) : ""),
      h("td", { class: d.good ? "wk-good" : null }, worst ? "●".repeat(worst) : d.good ? "✓" : ""),
      h("td", {}, g?.[i]?.run ? "løb" : g?.[i]?.walk ? "gå" : ""),
    );
    return tr;
  });
  const table = h("section", { class: "wk-card" },
    h("h3", {}, "Dag for dag"),
    h("table", { class: "wk-table" },
      h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, "Ind"), h("th", {}, "Ud"), h("th", {}, "±"), h("th", {}, "Fx"), h("th", {}, "Mave"), h("th", {}, ""))),
      h("tbody", {}, rows),
    ),
    h("p", { class: "muted-line small" }, "Tryk på en dag for at åbne den."),
  );

  const empty = !logged.length && !all.length
    ? h("p", { class: "muted-line" }, "Ingen registreringer i denne uge.")
    : null;
  $("week-body").replaceChildren(...[empty, energy, table, fructose, stomach, fluid, activity].filter(Boolean));
}
