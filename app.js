"use strict";
const $ = (id) => document.getElementById(id);
const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
const NEAREST_LIST = 5;

let places = [], dataInfo = null;
let pos = null;            // {lat, lon}
let heading = null;        // stopnie od północy, null = brak czujnika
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
  const [num, unit] = fmtDist(d).split(" "), u = document.createElement("small");
  u.textContent = " " + unit;
  $("dist").replaceChildren(num, u);
  $("name").textContent = p.name;
  $("extra").textContent = [p.addr, p.hours && "godz.: " + p.hours].filter(Boolean).join(" · ");
  $("btn-map").href = `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=18/${p.lat}/${p.lon}`;
  $("btn-next").textContent = `Następny (${selected + 1}/${ranked.length})`;
  $("note").textContent = !covered(pos)
    ? "Jesteś poza obszarami, dla których mamy dane — wskazanie może być odległe."
    : heading == null ? "Brak czujnika kierunku — strzałka pokazuje kierunek względem północy (góra = N)." : "";
  updateArrow();
}

// Kompas 3D; bez WebGL2 zostaje płaska strzałka SVG.
let view = null;
try { view = createCompass3D($("view")); } catch (e) { console.error(e); }
if (!view) { $("view").hidden = true; $("flat").removeAttribute("hidden"); }

let wasLocked = false;
function updateArrow() {
  const t = ranked[selected];
  if (!t || !pos) return;
  const target = bearing(pos, t.p), h = heading ?? 0, rot = target - h;
  const off = Math.abs(((rot + 540) % 360) - 180);     // odchyłka od celu
  const arrived = t.d < 40;
  // osobne progi wejścia i wyjścia, żeby stan nie migotał na granicy
  const locked = heading != null && !arrived && off < (wasLocked ? 16 : 10);
  document.body.dataset.state = arrived ? "arrived" : locked ? "locked" : "point";
  if (locked && !wasLocked && navigator.vibrate) navigator.vibrate(40);   // „jest cel!”
  wasLocked = locked;
  if (view) view.set({ mode: arrived ? "arrived" : "point", heading: h, target, locked });
  else $("flat-arrow").style.transform = `rotate(${rot}deg)`;
}

function onOrientation(e) {
  if (view && e.beta != null && e.gamma != null) view.tilt(e.beta, e.gamma);
  let h = null;
  if (typeof e.webkitCompassHeading === "number") h = e.webkitCompassHeading;          // iOS
  else if (e.absolute && e.alpha != null) h = (360 - e.alpha) % 360;                    // Android (absolute)
  if (h == null) return;
  const ang = (screen.orientation && screen.orientation.angle) || 0;
  heading = (h + ang + 360) % 360;
  updateArrow();
}

// iOS wymaga zgody wywołanej bezpośrednio w geście, więc pytamy przed pobieraniem danych
async function askMotion() {
  if (fake || typeof DeviceOrientationEvent === "undefined" || typeof DeviceOrientationEvent.requestPermission !== "function") return;
  try { if ((await DeviceOrientationEvent.requestPermission()) !== "granted") $("note").textContent = "Brak zgody na czujnik kierunku."; }
  catch { /* ignoruj */ }
}

function startSensors() {
  if (fake) {
    pos = fake;
    if (q.has("hdg")) heading = +q.get("hdg");
    recompute();
    return;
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
  await askMotion();
  try { await loadData(); } catch (e) { $("name").textContent = "Nie udało się wczytać danych."; return; }
  startSensors();
});
$("btn-next").addEventListener("click", () => { selected = (selected + 1) % Math.max(ranked.length, 1); render(); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
if (fake) $("btn-start").click();
