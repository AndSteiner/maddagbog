// Garmin Connect via Home Assistant (the HACS integration "garmin_connect").
// Reads a day summary for any date with the service garmin_connect.get_day_summary,
// and can log water with garmin_connect.add_hydration.
// Summaries are cached in this browser: past days for good, today and yesterday
// for 2 minutes. The real limit is the watch: Garmin only has new numbers
// after the watch has synced with the Garmin Connect app.

const KEY = (date) => `md.garmin.${date}`;
const FRESH_MS = 2 * 60 * 1000;
let available = null; // null = unknown, false = no garmin_connect services

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

export const garminAvailable = () => available !== false;

// Check once whether Home Assistant has the integration.
export async function detectGarmin(conn) {
  try {
    const services = await conn.sendMessagePromise({ type: "get_services" });
    available = !!(services.garmin_connect && services.garmin_connect.get_day_summary);
  } catch { available = false; }
  return available;
}

function pick(resp) {
  const s = resp?.summary || {};
  const r = resp?.raw || {};
  const num = (v) => (v == null || Number.isNaN(+v) ? null : +v);
  return {
    total: num(r.totalKilocalories ?? r.wellnessKilocalories),
    active: num(s.activeCalories ?? r.activeKilocalories),
    bmr: num(r.bmrKilocalories),
    steps: num(s.totalSteps ?? r.totalSteps),
    stress: num(s.averageStressLevel ?? r.averageStressLevel),
    stressMax: num(s.maxStressLevel),
    bbHigh: num(s.bodyBatteryHighest),
    bbLow: num(s.bodyBatteryLowest),
    bbWake: num(r.bodyBatteryAtWakeTime),
    rhr: num(s.restingHeartRate ?? r.restingHeartRate),
    sleepMin: r.sleepingSeconds != null ? Math.round(r.sleepingSeconds / 60) : null,
    // "2026-12-09T18:40:34.17" is UTC without a zone mark
    lastSync: r.lastSyncTimestampGMT ? Date.parse(r.lastSyncTimestampGMT.replace(/Z?$/, "Z")) : null,
  };
}

// Day summary for "YYYY-MM-DD", or null. `today` is today's date string.
export async function daySummary(conn, date, today, { force = false } = {}) {
  if (available === false || date > today) return null;
  const cached = read(KEY(date));
  const recent = (new Date(today) - new Date(date)) / 86400000 <= 1;
  if (cached && !force && (!recent || Date.now() - cached.at < FRESH_MS)) return cached.data;
  try {
    const res = await conn.sendMessagePromise({
      type: "call_service", domain: "garmin_connect", service: "get_day_summary",
      service_data: { date }, return_response: true,
    });
    const data = pick(res?.response);
    if (data.total == null && data.steps == null && data.stress == null) return cached?.data ?? null;
    write(KEY(date), { at: Date.now(), data });
    return data;
  } catch (err) {
    console.warn("Garmin", err);
    return cached?.data ?? null;
  }
}

// Log water (ml) to Garmin Connect. Negative ml takes it back off.
export async function addHydration(conn, ml, timestamp) {
  if (!ml || available === false) return;
  const service_data = { value_in_ml: Math.round(ml) };
  if (timestamp) service_data.timestamp = timestamp;
  await conn.sendMessagePromise({ type: "call_service", domain: "garmin_connect", service: "add_hydration", service_data });
}

export const fmtSleep = (min) => (min == null ? "–" : `${Math.floor(min / 60)} t ${String(min % 60).padStart(2, "0")} min`);

// ---------- activities ----------
// The integration keeps the latest ~10 activities in the attributes of
// sensor.<…>garmin_connect_last_activities. Read with get_states, cached 2 minutes.
let actCache = { at: 0, list: [], hydrationGoal: null };
const pad2 = (n) => String(n).padStart(2, "0");
const localDate = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

export async function activitiesFor(conn, date, { force = false } = {}) {
  if (available === false) return [];
  if (force || Date.now() - actCache.at > 2 * 60 * 1000) {
    try {
      const states = await conn.sendMessagePromise({ type: "get_states" });
      const s = states.find((x) => /garmin_connect_last_activities$/.test(x.entity_id));
      const goal = states.find((x) => /garmin_connect_hydration_goal$/.test(x.entity_id));
      const g = goal ? parseFloat(goal.state) : NaN;
      actCache = { at: Date.now(), list: (s && s.attributes.last_activities) || [], hydrationGoal: g > 0 ? g : null };
    } catch { actCache = { ...actCache, at: Date.now() }; }
  }
  return actCache.list
    .filter((a) => a.startTime && localDate(a.startTime) === date)
    .map((a) => ({
      id: a.activityId ?? null,
      date: localDate(a.startTime),
      lat: a.startLatitude ?? null,
      lon: a.startLongitude ?? null,
      name: a.activityName || "Aktivitet",
      type: a.activityType || "",
      km: a.distance ? a.distance / 1000 : null,
      min: a.duration ? Math.round(a.duration / 60) : null,
      kcal: a.calories != null ? Math.round(a.calories) : null,
      hr: a.averageHR ? Math.round(a.averageHR) : null,
      time: (() => { const d = new Date(a.startTime); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; })(),
    }))
    .sort((a, b) => (a.time < b.time ? -1 : 1));
}

const isRun = (t) => /running|trail_run|track_run/.test(t || "");

// Days with a run among the recent activities Garmin has reported: Map date -> km.
export function runDays() {
  const m = new Map();
  for (const a of actCache.list) {
    if (!a.startTime || !isRun(a.activityType)) continue;
    const d = localDate(a.startTime);
    m.set(d, (m.get(d) || 0) + (a.distance ? a.distance / 1000 : 0));
  }
  return m;
}
const isWalk = (t) => /walking|hiking/.test(t || "");
const sumOf = (list) => {
  if (!list.length) return null;
  const kcals = list.map((a) => a.kcal).filter((k) => k != null);
  return { km: list.reduce((s, a) => s + (a.km || 0), 0), kcal: kcals.length ? kcals.reduce((s, k) => s + k, 0) : null };
};
export const runOf = (acts) => sumOf(acts.filter((a) => isRun(a.type)));
export const walkOf = (acts) => sumOf(acts.filter((a) => isWalk(a.type)));

const TYPE_DA = { running: "Løb", walking: "Gang", cycling: "Cykling", swimming: "Svømning", hiking: "Vandretur", strength_training: "Styrketræning", indoor_cycling: "Indendørs cykling", treadmill_running: "Løbebånd", yoga: "Yoga" };
export const activityType = (t) => TYPE_DA[t] || "";

// Garmin Connect shows "Forv. svedtab" per activity, but Home Assistant's Garmin integration does not pass it on.
// So the need is estimated (calibrated on a 85 min run = 771 ml, about 9 ml/min) and can be overridden per activity
// by typing Garmin's own number; the override is kept on this phone.
const SWEAT_KEY = "md.sweat", LEARN_KEY = "md.sweatLearn", TEMP_KEY = "md.actTemp";
const rd = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
export const sweatOverride = (a) => (a && a.id != null ? rd(SWEAT_KEY, {})[a.id] ?? null : null);

// The estimate learns from the numbers typed in (Garmin's own "Forv. svedtab"): ml per minute per kind of
// activity, corrected for temperature (about 4 % per °C around 5 °C). A start value of 9 ml/min for running
// (85 min = 771 ml in December) counts as one sample.
const REF_T = 5;
const PRIOR = { run: 9, walk: 3, bike: 6, other: 4 };
const kindOf = (t) => (isRun(t) ? "run" : isWalk(t) ? "walk" : /cycling|biking/.test(t || "") ? "bike" : "other");
const tf = (t) => (t == null ? 1 : Math.min(1.8, Math.max(0.6, 1 + 0.04 * (t - REF_T))));
export const tempOf = (a) => (a && a.id != null ? rd(TEMP_KEY, {})[a.id] ?? null : null);
export const learnedCount = () => rd(LEARN_KEY, []).length;
function rateFor(kind) {
  const rates = rd(LEARN_KEY, []).filter((x) => x.kind === kind && x.min >= 10).map((x) => x.ml / x.min / tf(x.t));
  return (PRIOR[kind] + rates.reduce((s, x) => s + x, 0)) / (1 + rates.length);
}
export function setSweatOverride(a, ml) {
  if (!a || a.id == null) return;
  const m = rd(SWEAT_KEY, {});
  let learn = rd(LEARN_KEY, []).filter((x) => x.id !== a.id);
  if (ml == null) delete m[a.id];
  else { m[a.id] = Math.round(ml); if (a.min) learn.push({ id: a.id, kind: kindOf(a.type), min: a.min, ml: Math.round(ml), t: tempOf(a) }); }
  wr(SWEAT_KEY, m); wr(LEARN_KEY, learn.slice(-60));
}
export function fluidNeedMl(a) {
  if (!a || !a.min) return 0;
  const o = sweatOverride(a);
  if (o != null) return o;
  return Math.round((a.min * rateFor(kindOf(a.type)) * tf(tempOf(a))) / 50) * 50;
}
// Temperature at the start of each activity (Open-Meteo, free, no key), cached. True if something new arrived.
export async function fetchTemps(acts) {
  const m = rd(TEMP_KEY, {});
  let changed = false;
  for (const a of acts) {
    if (a.id == null || m[a.id] !== undefined || a.lat == null || a.lon == null || !a.date) continue;
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${a.lat.toFixed(2)}&longitude=${a.lon.toFixed(2)}&hourly=temperature_2m&start_date=${a.date}&end_date=${a.date}&timezone=auto`, { signal: ctrl.signal });
      if (!r.ok) continue;
      const v = (await r.json())?.hourly?.temperature_2m?.[parseInt(a.time, 10)];
      if (Number.isFinite(v)) { m[a.id] = Math.round(v * 10) / 10; changed = true; }
    } catch {} finally { clearTimeout(t); }
  }
  if (changed) wr(TEMP_KEY, m);
  return changed;
}
export const fluidOf = (acts) => acts.reduce((s, a) => s + fluidNeedMl(a), 0);

// Daily hydration goal in ml from Garmin (read together with the activities). Today only.
export const hydrationGoal = () => actCache.hydrationGoal;

// Hydration goal per earlier day, from Home Assistant's history of the goal sensor.
// Garmin raises the goal during the day after activity, so a day's goal is its highest value.
// HA keeps about 10 days of history; app.js stores the results so older days keep theirs.
export async function goalHistory(conn, days = 14) {
  if (available === false) return {};
  const states = await conn.sendMessagePromise({ type: "get_states" });
  const ent = states.find((x) => /garmin_connect_hydration_goal$/.test(x.entity_id));
  if (!ent) return {};
  const start = new Date(); start.setDate(start.getDate() - days); start.setHours(0, 0, 0, 0);
  const res = await conn.sendMessagePromise({
    type: "history/history_during_period",
    start_time: start.toISOString(),
    entity_ids: [ent.entity_id],
    minimal_response: true, no_attributes: true, significant_changes_only: false,
  });
  const out = {};
  for (const r of (res && res[ent.entity_id]) || []) {
    const v = parseFloat(r.s ?? r.state);
    const t = r.lu ?? r.last_updated;
    if (!(v > 0) || t == null) continue;
    const d = localDate(typeof t === "number" ? t * 1000 : t);
    out[d] = Math.max(out[d] || 0, v);
  }
  return out;
}
