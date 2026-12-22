# Kebab Kompas 🧭🥙

Webowa aplikacja na telefon (PWA): kompas 3D (własny renderer WebGL2, bez bibliotek), którego igła wskazuje najbliższy kebab.
Działa w całości po stronie przeglądarki — brak serwera, brak śledzenia, lokalizacja nie opuszcza telefonu.

**Demo:** https://flyerdam.github.io/kebab-compass/

## Jak używać
Otwórz stronę na telefonie (HTTPS), kliknij „Włącz kompas", zezwól na lokalizację i czujnik ruchu/orientacji.
Strzałka wskazuje kierunek do wybranego kebaba; „Następny" przełącza między 5 najbliższymi.
Można dodać do ekranu głównego (działa offline po pierwszym wejściu).

Podgląd na komputerze: `?lat=50.0614&lon=19.9366&hdg=90` w adresie.

## Dane
`data/kebaby.json` (format v2) — lista **obszarów** (środek + promień; obecnie m.in. 50 km od Rynku Głównego w Krakowie)
i kebaby z OpenStreetMap, każdy z polem `areas` (do których obszarów należy).
Plik jest odświeżany poza repozytorium. Zawiera tylko: id OSM, nazwę, współrzędne, adres i godziny otwarcia (bez telefonów/e-maili).

## Wdrożenie
Workflow `.github/workflows/pages.yml` przy każdym pushu na `main` waliduje `data/kebaby.json`
i publikuje stronę na GitHub Pages (źródło Pages: „GitHub Actions"). Można też uruchomić go ręcznie (workflow_dispatch).

## Licencje
- Kod: MIT (`LICENSE`)
- Dane: ODbL 1.0, © współtwórcy OpenStreetMap (`DATA-LICENSE.md`)
- Analiza legalności: `docs/LEGAL.md`
