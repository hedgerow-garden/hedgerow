# ADR 0056: Property backup and restore

## Status

Accepted (#301). Amended by [ADR 0063](0063-journal-and-photo-store.md): the
file carries the journal, and a restore may send 200 MB. Amended by
[ADR 0067](0067-backup-archive.md): a backup is now a streamed tar archive
(version 2), and a version 1 JSON file still restores.

## Context

#301 asks that a household can take its records with it: spreadsheets (done
as CSV), a calendar feed (ADR 0055), and a JSON backup that restores. An
operator already backs up the whole database with `pg_dump` (deploy guide),
but a household cannot run that, cannot take one property to another
install, and cannot restore one property without rolling back everyone
else's. ADR 0051 asks that a property's own pests and their sightings go with
any export.

## Decision

1. **One file per property,** `GET /api/gardens/:id/export/backup.json`, for
   any member, as the spreadsheets are. It holds everything a member sees of
   the property: its settings and place, seasons, areas, trays, beds, other
   shapes, plantings (notes and photos included), harvests, care and scout
   events, ignored pests, soil tests, its own pests and their sightings, and
   household companion pairs, its seed packets (since
   [ADR 0065](0065-seed-packets.md)), and its own varieties (since
   [ADR 0068](0068-property-varieties.md)). The format is `hedgerow-property-backup`,
   version 1, checked by `propertyBackupSchema` in shared-types.
2. **Not in it:** members and invitations, calendar links, accounts, and
   catalog data (plants, catalog pests, catalog companions). Who recorded a
   sighting or added a pest is left out with the members, and is empty in a
   restored property.
3. **Plants by variety key.** A planting or pair names its plant by
   `varietyKey` and name, not by id, since ids differ between installs. A
   restore looks each key up in its own catalog; a planting whose plant is
   missing is left out with its harvests and care events, a pair, seed
   packet, or variety with a plant missing is left out, and a sighting on such a planting stays
   with no planting, as when a planting is deleted. The restore names the
   plants it left out. Catalog pests are named by their id already.
4. **A restore always makes a new property,** `POST /api/gardens/restore`,
   owned by whoever restores it, with every id new. Nothing that exists is
   changed, so a restore cannot lose anyone's work and needs no merge rules.
   If the member owns a property by that name, the new one is named
   "… (restored)", "… (restored 2)", and so on. To replace a property, restore
   it and delete the old one.
5. **All or nothing.** The rows are written in one transaction, in
   foreign-key order. A file that fails the schema, links to a part it does
   not have, repeats an id, or breaks a database rule (two beds by one name,
   a sun value outside its list) is refused with a message saying it is
   damaged, and nothing is written.
6. **Body sizes.** Photos make a backup large: the schema bounds every list,
   and a restore may send up to 50 MB (200 MB since the journal's photos,
   [ADR 0063](0063-journal-and-photo-store.md)). Every other request may send 1 MB,
   which a planting's photo (up to 400,000 characters) needs; the earlier
   100 kB default refused photos over about 75 KB. Nest's own parser takes
   one limit for every route, so the API turns it off and mounts Express's
   JSON parser twice, the restore's first (`express` is now a direct
   dependency). The web image's nginx holds the same sizes per path.

## Consequences

- A household can move a property to another install, keep a copy, or try
  changes on a copy.
- A version 2 of the format will need the restore to read version 1 too.
- A backup and its restore hold the whole property in memory: tens of MB at
  most with photos, within the bounds above.
- An operator's reverse proxy has to allow 200 MB on the restore path; the
  deploy guide says so.
