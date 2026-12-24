# ADR 0060: Pinned places, and properties with no location

## Status

Accepted (#506). Amends [ADR 0016](0016-garden-place.md).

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
cannot take a click, so it cannot be used to choose one.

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
   country. A pin is confirmed on the same map embed and saved through the
   same `place` field, so ADR 0016's rule holds: the address, coordinates,
   and place id are all set or all empty. Reverse lookups share the search's
   queue (one request a second) and its one-hour cache. At most ten lookups
   wait in that queue; past that one is refused as busy, so a member sending
   pins or searches in a loop cannot hold everyone's lookups up.
3. **The pin map is Leaflet.** Leaflet is the standard open-source map
   library: BSD-2, no dependencies, about 42 KB gzipped. The pin component
   imports it on demand, so it is not in the first page load. Tiles come from
   `tile.openstreetmap.org` with its attribution, within the OpenStreetMap
   tile usage policy for an app this size; the web CSP allows those images.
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
- The web app has its first map library, and browsers load OpenStreetMap
  tiles when the pin map is open. The e2e suite answers those requests
  itself, as it does the embed.
- A pin's postal code and country are the area's, not the house's; the
  climate comes from the pinned coordinates themselves.
- Nominatim learns roughly where a pinned garden is, as it already learns a
  typed address. `PLACE_PROVIDER=fixture` makes no outside calls.
