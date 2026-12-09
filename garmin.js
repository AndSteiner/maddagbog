// Garmin Connect via Home Assistant (the HACS integration "garmin_connect").
// Reads a day summary for any date with the service garmin_connect.get_day_summary,
// and can log water with garmin_connect.add_hydration.
// Summaries are cached in this browser: past days for good, today and yesterday
// for 15 minutes (the watch syncs now and then, and Garmin limits requests).

const KEY = (date) => `md.garmin.${date}`;
const FRESH_MS = 15 * 60 * 1000;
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
