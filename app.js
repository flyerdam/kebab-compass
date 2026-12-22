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

// ------------------------------------------------------------ orientacja telefonu
// Trzymamy kierunki świata (północ i góra) w układzie telefonu: x = prawo, y = góra ekranu, z = z ekranu.
let hasIosCompass = false, north = null, up = null, compassAt = -1e9, gyroAt = 0;
const seen = {};                                       // liczniki zdarzeń dla ?debug
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

function axes(alpha, beta, gamma) {
  const a = rad(alpha || 0), b = rad(beta), g = rad(gamma);
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  return { north: [sA * cG + cA * sB * sG, cA * cB, sA * sG - cA * sB * cG], up: [-cB * sG, sB, cB * cG] };
}

function applyPose(iosHeading) {
  const turn = rad((screen.orientation && screen.orientation.angle) || 0);
  const right = [Math.cos(turn), -Math.sin(turn), 0], top = [Math.sin(turn), Math.cos(turn), 0];   // osie ekranu
  if (view) view.level(dot(up, right), dot(up, top), up[2]);
  const had = heading != null;
  if (iosHeading != null) heading = (iosHeading + deg(turn) + 360) % 360;
  else if (north) {
    // płasko liczy się górna krawędź ekranu, a przy telefonie w pionie kierunek, w który patrzy jego tył
    const k = Math.min(1, Math.max(0, (dot(up, top) - 0.75) / 0.2));
    const fwd = [top[0], top[1], -k], east = cross(north, up);
    heading = (deg(Math.atan2(dot(east, fwd), dot(north, fwd))) + 360) % 360;
  }
  if (!had && heading != null) render(); else updateArrow();
}

function onOrientation(e) {
  seen[e.type] = (seen[e.type] || 0) + 1;
  if (e.beta == null || e.gamma == null) return;
  const pose = axes(e.alpha, e.beta, e.gamma), now = performance.now();
  if (typeof e.webkitCompassHeading === "number") { hasIosCompass = true; up = pose.up; applyPose(e.webkitCompassHeading); }   // iOS
  else if (e.absolute && e.alpha != null) { ({ north, up } = pose); compassAt = now; applyPose(); }        // Android
  else if (!north) { up = pose.up; applyPose(); }     // bez magnetometru: przynajmniej poziomowanie
}

// Firefox na Androidzie wysyła orientację dopiero, gdy WSZYSTKIE trzy kąty zmienią się o 0,1°, więc przy
// spokojnym obrocie kompas by się zacinał. Luki między odczytami wypełniamy żyroskopem.
function onMotion(e) {
  seen.devicemotion = (seen.devicemotion || 0) + 1;
  const r = e.rotationRate, now = performance.now(), dt = Math.min(0.1, (now - gyroAt) / 1000);
  if (!r || r.alpha == null || r.beta == null || r.gamma == null) return;
  gyroAt = now;
  if (!north || now - compassAt < 80 || Math.hypot(r.alpha, r.beta, r.gamma) < 0.4) return;
  const w = [rad(r.alpha) * dt, rad(r.beta) * dt, rad(r.gamma) * dt];
  const spin = (v) => { const c = cross(w, v); return unit([v[0] - c[0], v[1] - c[1], v[2] - c[2]]); };
  up = spin(up); north = spin(north);
  applyPose();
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
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent)) window.addEventListener("devicemotion", onMotion, true);

  if (!navigator.geolocation) { $("name").textContent = "Ta przeglądarka nie obsługuje geolokalizacji."; return; }
  navigator.geolocation.watchPosition(
    (g) => {
      pos = { lat: g.coords.latitude, lon: g.coords.longitude };
      // bez czujnika kierunku pomaga kurs z GPS, gdy użytkownik idzie
      if (!north && !hasIosCompass && g.coords.heading != null && g.coords.speed > 0.7) heading = g.coords.heading;
      recompute();
    },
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

// Diagnostyka na telefonie: ?debug w adresie
if (q.has("debug")) {
  const box = document.createElement("pre");
  box.style.cssText = "position:fixed;left:8px;top:8px;z-index:9;margin:0;padding:8px;font-size:11px;background:#000c;color:#fff;pointer-events:none";
  document.body.append(box);
  setInterval(() => {
    box.textContent = [navigator.userAgent.replace(/.*\) /, ""), "WebGL2: " + !!view, "GPS: " + !!pos,
      "kierunek: " + (heading == null ? "brak" : heading.toFixed(0) + "°"), "góra: " + (up ? up.map((x) => x.toFixed(2)).join(" ") : "brak"),
      ...Object.entries(seen).map(([k, v]) => k + ": " + v)].join("\n");
  }, 250);
}
