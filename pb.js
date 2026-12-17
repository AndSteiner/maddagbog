// PocketBase backend: the diary in a real database on the home server.
// Collections (see pocketbase/collections.json):
//   entries  – one record per diary line: date, time, meal, text, note, kcal, sev
//   settings – one record per user: data (JSON with drinks, own foods, products, recipes, goals)
// Every record belongs to the logged-in user; the API rules only show your own records.
const SDK = "https://cdn.jsdelivr.net/npm/pocketbase@0.29.0/dist/pocketbase.es.mjs";
const LS_URL = "md.pbUrl";

let pb = null;
let settingsId = null;
let unsubs = [];

const toEntry = (r) => ({
  uid: r.id,
  date: r.date,
  time: r.time || "",
  meal: r.meal || "snack",
  text: r.text || "",
  note: r.note || "",
  kcal: r.kcal === null || r.kcal === undefined || r.kcal === "" ? null : r.kcal,
  ...(r.meal === "mave" ? { sev: r.sev || "let" } : {}),
  // photo of the meal (optional): a small thumbnail for the list and the full picture
  ...(r.photo ? { photoThumb: pb.files.getURL(r, r.photo, { thumb: "200x200" }), photoUrl: pb.files.getURL(r, r.photo) } : {}),
});
const toRecord = (e) => ({
  date: e.date,
  time: e.time || "",
  meal: e.meal,
  text: e.text,
  note: e.note || "",
  kcal: e.kcal ?? null,
  sev: e.meal === "mave" ? e.sev || "let" : "",
});

export const pbUrl = () => localStorage.getItem(LS_URL) || "";

async function client(url = pbUrl()) {
  if (!url) return null;
  if (pb && pb.baseURL === url) return pb;
  const { default: PocketBase } = await import(SDK);
  pb = new PocketBase(url);
  pb.autoCancellation(false);
  return pb;
}

// Is there a saved, still valid login?
export async function ready() {
  const c = await client();
  if (!c || !c.authStore.isValid) return false;
  try { await c.collection("users").authRefresh(); return true; }
  catch { c.authStore.clear(); return false; }
}

export async function login(url, email, password) {
  const clean = url.trim().replace(/\/+$/, "");
  const c = await client(clean);
  await c.collection("users").authWithPassword(email, password);
  localStorage.setItem(LS_URL, clean);
  return c.authStore.record?.email || email;
}

export function logout() {
  stop();
  if (pb) pb.authStore.clear();
  localStorage.removeItem(LS_URL);
}

export const who = () => pb?.authStore.record?.email || "";

// Load everything once, then keep it live. onData({ entries, settings }) runs on every change.
export async function start(onData) {
  const c = await client();
  let entries = (await c.collection("entries").getFullList({ batch: 1000, sort: "date,time" })).map(toEntry);
  const s = await c.collection("settings").getFullList({ batch: 10 });
  settingsId = s[0]?.id || null;
  let settings = s[0]?.data || {};
  const emit = () => onData({ entries, settings });
  emit();
  stop();
  unsubs.push(await c.collection("entries").subscribe("*", (ev) => {
    const e = toEntry(ev.record);
    if (ev.action === "delete") entries = entries.filter((x) => x.uid !== e.uid);
    else entries = [...entries.filter((x) => x.uid !== e.uid), e];
    emit();
  }));
  unsubs.push(await c.collection("settings").subscribe("*", (ev) => {
    if (ev.action === "delete") return;
    settingsId = ev.record.id;
    settings = ev.record.data || {};
    emit();
  }));
}

export function stop() {
  for (const u of unsubs) { try { u(); } catch {} }
  unsubs = [];
}

const me = () => pb.authStore.record?.id;

// entry.photoFile (a Blob) uploads a photo with the entry. Returns { id, photo }:
// photo is false if PocketBase did not keep it (the collection has no `photo` field yet).
export async function add(entry) {
  const body = { ...toRecord(entry), user: me() };
  if (entry.photoFile) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(body)) if (v != null) fd.append(k, String(v));
    fd.append("photo", entry.photoFile, "maaltid.jpg");
    const r = await pb.collection("entries").create(fd);
    return { id: r.id, photo: !!r.photo };
  }
  const r = await pb.collection("entries").create(body);
  return { id: r.id, photo: false };
}
export async function update(uid, entry) { await pb.collection("entries").update(uid, toRecord(entry)); }
export async function remove(uid) { await pb.collection("entries").delete(uid); }

export async function saveSettings(data) {
  if (settingsId) await pb.collection("settings").update(settingsId, { data });
  else settingsId = (await pb.collection("settings").create({ user: me(), data })).id;
}

// Copy diary entries from Home Assistant. Entries already copied (same legacy uid) are skipped,
// so it is safe to run again. onProgress(done, total).
export async function importEntries(list, settings, onProgress = () => {}) {
  const have = new Set((await pb.collection("entries").getFullList({ batch: 1000, fields: "legacy_uid" })).map((r) => r.legacy_uid).filter(Boolean));
  const todo = list.filter((e) => !have.has(e.uid));
  let done = 0;
  for (let i = 0; i < todo.length; i += 25) {
    await Promise.all(todo.slice(i, i + 25).map((e) =>
      pb.collection("entries").create({ ...toRecord(e), user: me(), legacy_uid: e.uid })));
    done = Math.min(todo.length, i + 25);
    onProgress(done, todo.length);
  }
  if (settings && Object.keys(settings).length) await saveSettings(settings);
  return { copied: todo.length, skipped: list.length - todo.length };
}
