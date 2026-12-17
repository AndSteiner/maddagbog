// "Install this app" banner.
// Android / desktop Chrome: catches the browser's own install event and offers a button for it.
// iPhone / iPad (no install event exists): shows how to use Share → "Føj til hjemmeskærm".
// Shown once; "Ikke nu" hides it for 14 days. Nothing is shown when the app is already installed.
const KEY = "install.dismissed";
const DAYS = 14;

const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const dismissed = () => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < DAYS * 864e5; } catch { return false; } };

function banner(appName, body, action) {
  const el = document.createElement("div");
  el.className = "install-banner";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", `Installér ${appName}`);
  const text = document.createElement("div");
  const b = document.createElement("b");
  b.textContent = `Installér ${appName}`;
  const p = document.createElement("p");
  p.textContent = body;
  text.append(b, p);
  const row = document.createElement("div");
  row.className = "install-actions";
  const no = document.createElement("button");
  no.type = "button"; no.textContent = "Ikke nu";
  no.addEventListener("click", () => { try { localStorage.setItem(KEY, String(Date.now())); } catch {} el.remove(); });
  row.append(no);
  if (action) {
    const yes = document.createElement("button");
    yes.type = "button"; yes.className = "primary"; yes.textContent = "Installér";
    yes.addEventListener("click", async () => { el.remove(); await action(); });
    row.append(yes);
  }
  el.append(text, row);
  document.body.append(el);
  return el;
}

export function initInstall(appName) {
  if (standalone() || dismissed()) return;
  let shown = null;
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();                       // we show our own banner instead of the browser's
    shown?.remove();
    shown = banner(appName, "Læg den på hjemmeskærmen, så åbner den som en app – også uden net.", async () => {
      e.prompt();
      await e.userChoice.catch(() => {});
    });
  });
  addEventListener("appinstalled", () => shown?.remove());
  if (isIOS()) {
    setTimeout(() => {
      shown = banner(appName, "Tryk på Del-knappen (firkant med pil op) og vælg “Føj til hjemmeskærm”.", null);
    }, 1500);
  }
}
