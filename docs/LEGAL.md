# Analiza legalności użycia danych OSM

> Nie jest to porada prawna — to analiza oparta na publicznych zasadach OSM (stan wiedzy na grudzień 2026).

## Wniosek
Projekt jest zgodny z licencją i zasadami OSM, pod warunkiem spełnienia czterech rzeczy (wszystkie są zrobione):
atrybucja, dane na ODbL, odrębna licencja kodu, rozsądne korzystanie z Overpass API.

## 1. Licencja danych — ODbL 1.0
- Dane OSM wolno używać komercyjnie i niekomercyjnie, także w aplikacjach.
- **Atrybucja**: „© OpenStreetMap contributors" + informacja o ODbL, w widocznym miejscu. → stopka aplikacji, `DATA-LICENSE.md`, pole `attribution` w JSON.
- **Share-alike**: JSON z kebabami to wyodrębniony fragment bazy, czyli „Derivative Database". Jeśli publikujemy go w publicznym repo, musi być na ODbL. → `DATA-LICENSE.md`.
- Aplikacja wyświetlająca te dane to „Produced Work" / odrębny kod. Nie musi być na ODbL (wybrano MIT), a wymaga tylko atrybucji.
- Nie wolno wmieszać danych z innych źródeł o niekompatybilnej licencji (np. Google Maps) do tego pliku. → tylko OSM.

## 2. Skrypt aktualizujący poza repo
ODbL **nie wymaga** publikowania narzędzi, którymi baza została wytworzona. Wymaga udostępnienia samej pochodnej bazy (czyli JSON, który i tak jest w repo) na tych samych warunkach. Trzymanie skryptu poza repo jest więc legalne.

## 3. Overpass API (pobieranie danych)
- Publiczne instancje (np. overpass-api.de) są darmowe, ale obowiązuje **fair use**: orientacyjnie do ok. 10 000 zapytań i 1 GB danych dziennie, bez zalewania serwera, z rozsądnym User-Agent.
- Nasz skrypt wykonuje **1 zapytanie na uruchomienie** (50 km, kilkaset obiektów), ponawia je z wykładniczym odstępem i ma własny User-Agent. To dużo poniżej limitów.
- Publiczna instancja nie jest przeznaczona do masowego, automatycznego użycia — dlatego aktualizacje ręczne/rzadkie (np. raz na tydzień). Przy częstszym użyciu: własna instancja lub ekstrakt Geofabrik.
- Aplikacja użytkownika **nie** odpytuje Overpass, tylko czyta statyczny plik, więc ruch użytkowników nie obciąża OSM.

## 4. Czego aplikacja NIE używa
- Kafli map OSM (tile.openstreetmap.org) — polityka kafli nie ma zastosowania. Link „Mapa" tylko otwiera stronę openstreetmap.org.
- Nominatim (geokodowania) — brak.

## 5. Dane osobowe (RODO)
- Z OSM pobieramy wyłącznie nazwę, współrzędne, adres i godziny. **Pomijamy telefon, e-mail i inne pola kontaktowe**, które mogą dotyczyć osób fizycznych.
- Lokalizacja użytkownika jest przetwarzana tylko lokalnie w przeglądarce, bez wysyłania na serwer.

## 6. Hosting
GitHub Pages (statyczny hosting HTTPS) — regulamin tego nie zabrania; HTTPS jest też wymagany przez przeglądarki dla geolokalizacji i czujnika orientacji.

## 7. Uwagi
- Nazwy lokali mogą być znakami towarowymi, ale ich wyświetlanie jako opisowych danych o lokalizacji nie jest używaniem znaku w obrocie.
- Dane mogą być nieaktualne lub błędne — aplikacja nie gwarantuje, że lokal jest otwarty.
