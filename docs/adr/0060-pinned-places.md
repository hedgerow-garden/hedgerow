# ADR 0060: Pinned places, and properties with no location

## Status

Accepted (#506). Amends [ADR 0016](0016-garden-place.md): the OpenStreetMap
embed is replaced by a Leaflet map.

## Context

A property could only be made at a street address that OpenStreetMap
Nominatim finds. A rural household reported that their address is not in
OpenStreetMap, so they could not make a property at all (#506). The rest of
the app already copes with a property that has no place: Today skips its
weather, its zone and frost dates are typed in on its settings page, and the
page says "No address is set".

The address does three jobs. Its coordinates feed the climate lookup (zone,
frost dates, monthly temperatures, from Open-Meteo's history) and the daily
weather. Its country picks pest guidance. Its map embed lets the household
check the place before saving it.

The property map is an OpenStreetMap embed in an iframe. It shows a point but
cannot take a click, so it cannot be used to choose one. A page cannot tell
whether a cross-origin iframe loaded, so the app checked it with a no-cors
fetch and a 3-second timeout, and the e2e suite needed a click workaround for
it (#187).

## Decision

1. **A place is optional when a property is made.** Without one, the zone and
   frost dates are checked as typed and no climate is looked up. A place can
   be added later in Settings.
2. **A pinned point is a place like an address.** `POST /api/places/pin`
   takes a latitude and longitude and returns a place whose id is `pin:` and
   the point rounded to five decimals (about a metre). The API names it from
   a Nominatim reverse lookup at village level (`zoom=14`), "Pin near …",
   with that area's postal code and country, so the climate lookup and pest
   guidance work as they do for an address. Where Nominatim names nothing
   (open sea, unmapped land), it is "Pin at" the coordinates, with no
   country. A pin is confirmed on the same place map and saved through the
   same `place` field, so ADR 0016's rule holds: the address, coordinates,
   and place id are all set or all empty. Reverse lookups share the search's
   queue (one request a second) and its one-hour cache. At most ten lookups
   wait in that queue; past that one is refused as busy, so a member sending
   pins or searches in a loop cannot hold everyone's lookups up.
3. **Leaflet is the one map library.** It draws both maps: the pin map, and
   the place map that shows a property's place with a marker on the create
   form and in Settings, replacing the embed. Leaflet is the standard
   open-source map library: BSD-2, no dependencies, about 42 KB gzipped
   (OpenLayers, also considered, is about 94 KB and built for full GIS work).
   It is imported on demand, so it is not in the first page load. Tiles come
   from `tile.openstreetmap.org` with its attribution, within the
   OpenStreetMap tile usage policy for an app this size. The place map is
   ready once a tile has loaded; if none loads, it says the map is
   unavailable and the place cannot be saved, as before. The web CSP allows
   those tile images and nothing else from outside: no frames
   (`frame-src 'none'`) and no outside fetches (`connect-src 'self'`).
   Leaflet 1.x is CommonJS, so its loader handles both module shapes;
   Leaflet 2.0, once stable, is a native module and drops that.
4. **The pin is the map's centre.** A fixed cross marks it, and the household
   moves the map under it. Dragging, a click or tap, the arrow keys, and + and
   − all move the map, so no step needs a mouse; latitude and longitude
   fields follow the centre and can be typed. A dragged marker would need a
   pointer. The map can also jump to a town (`scope: area` on the lookup,
   which drops the street-address rule) or to the device's location, which
   the web's Permissions-Policy now allows for its own origin only
   (`geolocation=(self)`). Below zoom 14 the map will not pin, because the
   point would be too rough to mean a garden.

## Consequences

- A household anywhere can make a property and get its climate, with or
  without an address in OpenStreetMap.
- One map library draws every map, and OpenStreetMap is used only for its
  data: tiles and Nominatim. The iframe, its load check, its CSP entries, and
  the e2e click workaround are gone. The e2e suite answers tile requests
  itself.
- A pin's postal code and country are the area's, not the house's; the
  climate comes from the pinned coordinates themselves.
- Nominatim learns roughly where a pinned garden is, as it already learns a
  typed address. `PLACE_PROVIDER=fixture` makes no outside calls.
