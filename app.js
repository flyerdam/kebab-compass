"use strict";
const $ = (id) => document.getElementById(id);
const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
const NEAREST_LIST = 5;

let places = [], dataInfo = null;
let pos = null;            // {lat, lon}
let heading = null;        // stopnie od północy, null = brak czujnika
let shownHeading = 0;
let selected = 0;
let ranked = [];

// Tryb testowy: ?lat=50.06&lon=19.94&hdg=90 (do podglądu na komputerze)
const q = new URLSearchParams(location.search);
const fake = q.has("lat") && q.has("lon") ? { lat: +q.get("lat"), lon: +q.get("lon") } : null;

function distance(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const dLon = rad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLon);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
const fmtDist = (m) => (m < 1000 ? Math.round(m / 10) * 10 + " m" : (m / 1000).toFixed(m < 10000 ? 1 : 0) + " km");

async function loadData() {
  const res = await fetch("data/kebaby.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("Brak danych");
  dataInfo = await res.json();
  places = dataInfo.places;
  // format v2: lista obszarów; format v1: jeden środek (center + radiusKm)
  if (!dataInfo.areas) dataInfo.areas = [{ ...dataInfo.center, radiusKm: dataInfo.radiusKm }];
  const stamps = dataInfo.areas.map((a) => a.osmBaseTimestamp).filter(Boolean).sort();
  const d = stamps.length ? stamps[0] : dataInfo.generated;   // najstarszy = ostrożnie
  if (d) $("stamp").textContent = "· stan z " + new Date(d).toLocaleDateString("pl-PL");
}

const covered = (p) => dataInfo.areas.some((a) => distance(p, a) <= a.radiusKm * 1000);

function recompute() {
  if (!pos) return;
  ranked = places
    .map((p) => ({ p, d: distance(pos, p) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, NEAREST_LIST);
  if (selected >= ranked.length) selected = 0;
  render();
}

function render() {
  const t = ranked[selected];
  if (!t) return;
  const { p, d } = t;
  $("dist").textContent = fmtDist(d);
  $("name").textContent = p.name;
  $("extra").textContent = [p.addr, p.hours && "godz.: " + p.hours].filter(Boolean).join(" · ");
  $("btn-map").href = `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=18/${p.lat}/${p.lon}`;
  $("btn-next").textContent = `Następny najbliższy (${selected + 1}/${ranked.length})`;
  $("note").textContent = !covered(pos)
    ? "Jesteś poza obszarami, dla których mamy dane — wskazanie może być odległe."
    : heading == null ? "Brak czujnika kierunku — strzałka pokazuje kierunek względem północy (góra = N)." : "";
  updateArrow();
}

// Kąt ciągły (bez skoku 359°→1°, który kręciłby strzałką dookoła).
const cur = { arrow: 0, ring: 0 };
function setAngle(key, el, angle) {
  const diff = ((angle - cur[key] + 540) % 360) - 180;
  cur[key] += diff;
  el.style.transform = `rotate(${cur[key]}deg)`;
}

// Podziałka i litery na tarczy
(function buildRing() {
  const ns = "http://www.w3.org/2000/svg", ring = $("ring");
  for (let a = 0; a < 360; a += 10) {
    const major = a % 30 === 0, l = document.createElementNS(ns, "line");
    l.setAttribute("class", "tick" + (major ? " major" : ""));
    l.setAttribute("y1", -96); l.setAttribute("y2", major ? -86 : -91);
    l.setAttribute("transform", `rotate(${a})`);
    ring.appendChild(l);
  }
  [["N", 0], ["E", 90], ["S", 180], ["W", 270]].forEach(([s, a]) => {
    const t = document.createElementNS(ns, "text"), r = (a * Math.PI) / 180;
    t.textContent = s; if (s === "N") t.setAttribute("class", "north");
    t.setAttribute("x", Math.sin(r) * 72); t.setAttribute("y", -Math.cos(r) * 72);
    ring.appendChild(t);
  });
})();

let wasLocked = false;
function updateArrow() {
  const t = ranked[selected];
  if (!t || !pos) return;
  const target = bearing(pos, t.p);
  // wygładzanie kierunku telefonu po okręgu
  if (heading != null) {
    const diff = ((heading - shownHeading + 540) % 360) - 180;
    shownHeading = (shownHeading + diff * 0.25 + 360) % 360;
  }
  const h = heading == null ? 0 : shownHeading;
  setAngle("ring", $("ring"), -h);                 // tarcza obraca się tak, że N wskazuje północ
  const rot = target - h;
  setAngle("arrow", $("arrow"), rot);

  const dial = $("dial");
  const off = Math.abs(((rot + 540) % 360) - 180);  // odchyłka od celu
  const locked = heading != null && off < 12 && t.d >= 40;
  dial.classList.toggle("locked", locked);
  dial.classList.toggle("arrived", t.d < 40);
  if (locked && !wasLocked && navigator.vibrate) navigator.vibrate(40);   // „jest cel!”
  wasLocked = locked;
  // im bliżej, tym szybciej pulsuje radar
  dial.style.setProperty("--ping", Math.min(2.4, Math.max(0.7, 0.7 + t.d / 1500)).toFixed(2) + "s");
}

function onOrientation(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === "number") h = e.webkitCompassHeading;          // iOS
  else if (e.absolute && e.alpha != null) h = (360 - e.alpha) % 360;                    // Android (absolute)
  if (h == null) return;
  const ang = (screen.orientation && screen.orientation.angle) || 0;
  heading = (h + ang + 360) % 360;
  updateArrow();
}

async function startSensors() {
  if (fake) {
    pos = fake;
    if (q.has("hdg")) heading = shownHeading = +q.get("hdg");
    recompute();
    return;
  }
  // iOS wymaga zgody wywołanej gestem użytkownika
  if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
    try { if ((await DeviceOrientationEvent.requestPermission()) !== "granted") $("note").textContent = "Brak zgody na czujnik kierunku."; }
    catch { /* ignoruj */ }
  }
  window.addEventListener("deviceorientationabsolute", onOrientation, true);
  window.addEventListener("deviceorientation", onOrientation, true);

  if (!navigator.geolocation) { $("name").textContent = "Ta przeglądarka nie obsługuje geolokalizacji."; return; }
  navigator.geolocation.watchPosition(
    (g) => { pos = { lat: g.coords.latitude, lon: g.coords.longitude }; recompute(); },
    (err) => {
      $("name").textContent = err.code === 1 ? "Brak zgody na lokalizację." : "Nie mogę ustalić lokalizacji.";
      $("note").textContent = err.code === 1 ? "Zezwól na lokalizację w ustawieniach przeglądarki i odśwież stronę." : "";
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
  );
}

$("btn-start").addEventListener("click", async () => {
  $("start").hidden = true;
  $("compass").hidden = false;
  try { await loadData(); } catch (e) { $("name").textContent = "Nie udało się wczytać danych."; return; }
  startSensors();
});
$("btn-next").addEventListener("click", () => { selected = (selected + 1) % Math.max(ranked.length, 1); render(); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
if (fake) $("btn-start").click();
