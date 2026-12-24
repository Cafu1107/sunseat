# Changelog

All notable changes to Sunseat. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [1.4.0] - 2026-12-24

### Added
- **Stops:** "Add a stop" puts a break of 15 minutes to 2 hours on the route, by search, by tapping the map or by dragging the cup pin. Everything after the stop shifts, seats collect no sun while the car is empty, and the cabin chart shows the parked car heating up. A card says which way to point the nose and whether swapping seats after the break is worth it. Stops are kept in shared links and saved routes.
- **Optional sounds:** the speaker next to the time slider turns on a tick during playback (higher = more sun on your seat) and a chime for new badges. Off by default.
- A 16th hidden badge.

### Fixed
- The TR / EN button was squashed since 1.2.0.
- Numbers on the coloured cells and seats are now readable on every colour, in light and dark mode.

### Changed
- The 1,900-line `app.js` is split by topic into `assets/js/ui/`.

## [1.3.0] - 2026-12-23

### Added
- **The way back:** set a return time and both trips are added up seat by seat, with advice on where to sit going and coming back (or which single seat is coolest overall), glare on the way home and a button that opens the return as its own trip. The return time is kept in shared links.
- **Rear window sunshades:** a switch for the mesh shades families put on the rear side windows (assumed to let about a third of the light through).
- **Baby seat in family mode:** tap a passenger's preference until it says "Baby" and they get the coolest seat in the back, never the front.
- **Right-hand drive:** a "Steering wheel on the right" switch moves the driver to the right in the results, the car drawings, the tan map and the driver arm index. It turns on by itself when the trip starts in a country that drives on the left (UK, Cyprus, Japan, Australia…) unless you set it yourself; shared links keep it.

### Fixed
- On phones the hidden badge tips made the page scroll sideways; tips now also stay inside the screen.

## [1.2.0] - 2026-12-23

### Added
- **Backup routing service:** if OSRM is slow (10 s) or busy, the route comes from Valhalla (FOSSGIS) instead.
- **Tests:** 28 automated tests (sun position checked against NOAA values, routes, simulation, translations, offline cache) that run on every push.

### Fixed
- Sunrise and sunset are computed for the place's own day, so a far-away route (for example Sydney seen from Türkiye) no longer shows the next day's times.
- Atmospheric refraction was counted twice; sunrise and sunset times were 2–5 minutes off.
- Accessibility: the cabin and park charts and the tan map now have spoken summaries, the language button's name matches its visible text, and the season table has no empty header cell.

## [1.1.0] - 2026-10-03

### Added
- **Park mode:** a 24-direction rose shows which way the nose should face so the steering wheel stays coolest, plus the cabin temperature when you return (best vs worst direction).
- **Alternative routes:** up to 3 routes, the shadiest one for your seat is marked; click a card or the dashed line on the map to switch.
- **Precise location picking:** fixed-pin "pick on map" mode with live address, "Start here / Go here" on map tap, GPS, pasted coordinates, recent places.
- **Paint colour** and a **cabin temperature** chart (what the cabin would reach with the AC off).
- **My car builder:** body, roof (metal, panoramic, all glass, soft top), privacy glass, AC, 2/5/7 seats. New Hyundai i20 and 7-seat Dacia Jogger.
- **Tan map** with sunscreen advice, **four-season** comparison table.
- **Live sky** behind the top-down car: blue at noon, orange at sunset, stars at night.
- **Saved routes** and **15 hidden badges**.
- **PWA:** installable, app shell works offline, routes and weather you viewed before are cached.

### Fixed
- Place search no longer pulls results towards Ankara ("Sapanca" used to find a village near Polatlı); towns rank above same-named villages, native names are used, house numbers and neighbourhoods are shown.

## [1.0.0] - 2026-10-03

### Added
- First release: route + departure time + car model in, minute-by-minute sun exposure per seat out.
- Top-down car with the sun orbiting it, per-seat timelines, map coloured by your seat's sun.
- Best departure time (±3 h), glare warnings, driver arm index, family mode, Şahin sweat index, share card, TR/EN, light/dark.

[Unreleased]: https://github.com/cankaragoz11/sunseat/compare/v1.4.0...HEAD
[1.4.0]: https://github.com/cankaragoz11/sunseat/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/cankaragoz11/sunseat/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/cankaragoz11/sunseat/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/cankaragoz11/sunseat/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/cankaragoz11/sunseat/releases/tag/v1.0.0
