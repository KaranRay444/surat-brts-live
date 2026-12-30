# Surat BRTS Live

Live: https://surat-brts-live.vercel.app

A Trainradar-style map for Surat's BRTS (Sitilink) buses: full-screen dark map,
color-coded routes, station details, a journey planner, and bus markers whose
positions are **estimated** from the usual service frequency.

## Honest live-data note (important)

Real-time GPS for Surat BRTS exists inside the official Surat Sitilink app and
in Google Maps (Surat Smart City partnered with Google for real-time arrivals,
reported by Times of India, July 2018). However, **no public live feed was
found** as of 27 Dec 2026:

- No GTFS / GTFS-realtime feed or public API on SMC, Surat Smart City,
  Sitilink or data.gov.in / surat.data.gov.in (the Surat open-data portal
  lists civic datasets, no transit feed).
- `my.sitilink.in` did not resolve.
- OpenStreetMap has almost no Surat BRTS data: 0 bus route relations and only
  a handful of BRTS stop nodes in the city bounding box (checked via Overpass,
  27 Dec 2026).
- Google Transit real-time is consumable only inside Google Maps, not as a
  public feed.

This project does **not** scrape or reverse-engineer the Sitilink app's
private API. Bus markers are therefore frequency-based **estimates**, labelled
as such everywhere in the UI. For real live tracking use the
[official Sitilink app](https://play.google.com/store/apps/details?id=com.suratbrts.app.surat_brts_app)
or Google Maps transit directions (linked from every route/station).

## How positions are estimated

- Departures: each terminal is assumed to dispatch a bus every ~7.5 min in
  peak hours (7–11 AM, 5–9 PM) and ~15 min off-peak — midpoints of the
  reported frequency (5–10 min peak, 10–20 min off-peak; Hi Surat BRTS guide,
  May 2026).
- Service window: approx. 6:00 AM – 10:00 PM IST (reported ~6:00–6:30 to
  20:00–22:00; varies by route). No markers outside this window.
- Motion: buses travel the key-station polyline at an assumed 18 km/h
  commercial speed with 25 s dwell at intermediate key stations.
- Deterministic: the same clock time always produces the same estimated
  positions for every viewer. ETAs are shown as ranges, not false-precision
  seconds.
- Expected error: real buses bunch, get delayed and change headway, so an
  individual marker can be off by several minutes / a few stations. Treat it
  as "roughly where buses should be", not where a specific bus is.

## Data sources and coverage

- Route numbers and endpoints: Wikipedia, "Surat Bus Rapid Transit System"
  (accessed 27 Dec 2026), cross-checked against SMC/Sitilink reporting and
  December 2026 route explainers.
  - Discrepancies noted, not silently resolved: route 23 (Kamrej – Sachin
    Railway Station) appears in Dec 2026 reporting but not in the Wikipedia
    table; route 16's far terminal is listed as Dindoli Varigruh on Wikipedia
    (garbled as "li Varigruh") while one guide says Sachin GIDC — Dindoli
    Varigruh is used here; route 14 endpoint varies between Pal R.T.O. and
    ONGC Colony across sources — ONGC Colony (Wikipedia) is used.
- Station coordinates: OpenStreetMap only (via Nominatim). Stations with no
  OSM coordinate are listed without a map pin rather than guessed.
- Coverage: 17 BRTS routes with ordered **key stations** (52 stations, 38
  with OSM coordinates) plus 38 Sitilink city-bus routes (endpoints only).
  The real BRTS network has 148 stations — intermediate stations are not yet
  mapped, and route lines follow key-station geometry, not exact roads.
- Fare: approx. Rs 5–25 by distance stage, 20% off in the Sitilink app
  (reported Dec 2026). Planner fares are estimates.

## Inspiration

UI concept inspired by [TrainRadar](https://github.com/CodeSarthak/trainradar)
by Sarthak Aggarwal (MIT License): full-screen map, moving service markers,
detail cards with stop timelines. This is a clean-room reimplementation for
buses — no TrainRadar code or assets are used. Key difference: trains have
timetables and public running reports; Surat BRTS has no public live data,
so positions here are labelled estimates.

## Run locally

```sh
npm test
npm start        # http://localhost:3000
```

No dependencies; Node >= 18.

## API

- `GET /api/routes` — all routes + service info
- `GET /api/stations` — stations (coordinates where OSM has them)
- `GET /api/status` — service status + estimated bus positions now
- `GET /api/plan?from=<stationId>&to=<stationId>` — direct-route options
- `GET /api/health`

## Next steps

- Map all 148 BRTS stations with verified coordinates (OSM contribution or
  official station list) and exact corridor geometry.
- If SMC/Sitilink ever publishes GTFS-realtime, plug it in behind the same
  interface and label those markers "Live GPS".
- Android app wrapper once the web version is settled.

## V2 rebuild (28 Dec 2026)

Full visual rebuild after V1 read as tiny pills on straight lines:

- Large top-view bus markers (route colour, white outline, route-number
  badge) rotated to heading, moving smoothly along road geometry; zoom-tier
  sizes (badge dots at city zoom, full buses when zoomed in), selected bus
  gets a ring + label pill, non-selected routes dim.
- Route lines follow real roads: `data/geometry.json` is OSRM routing
  (routing.openstreetmap.de) over OpenStreetMap between verified station
  coordinates, cached in-repo (`scripts/build-geometry.mjs`). Per leg, car
  geometry unless it detours >35% vs the foot profile (one-way loops), then
  foot geometry. Still a road-following approximation, not the exact
  median busway.
- Station pins: 51 of 52 key stations verified (OpenStreetMap / public
  place listings, source recorded per station in `data/network.json`).
  Someshwar Junction remains unpinned — no trustworthy coordinate found;
  it is never guessed.
- MapLibre GL JS 4.7.1 is vendored in `public/vendor/` (BSD-3, see
  MAPLIBRE-LICENSE.txt) so the page has no CDN dependency. Base map:
  Ola Maps dark vector style, fetched through the server-side proxy at
  `/api/ola/*` — the `OLA_MAPS_API_KEY` env var never reaches the browser.
  Without the key the map falls back to OpenStreetMap raster tiles.
  The map is locked to Surat: default frame is the city and pan/zoom are
  bounded to the Surat + BRTS corridor area.
- Position model: departures every ~10 min peak / ~20 min off-peak
  (conservative end of reported 5–10 / 10–20), ~20 km/h along geometry,
  25 s dwell at key stations. `?t=09:00` previews another time of day
  (labelled PREVIEW in the UI).
- Layout inspired by [TrainRadar](https://github.com/CodeSarthak/trainradar)
  (MIT) — clean-room reimplementation, no TrainRadar code, assets or
  branding reused. Independent project, not affiliated with SMC/Sitilink.
