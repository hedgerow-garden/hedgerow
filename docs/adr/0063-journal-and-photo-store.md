# ADR 0063: The journal, and where its photos are kept

## Status

Accepted (#305). Amends [ADR 0051](0051-pest-sightings.md), whose sightings
the journal lists, and [ADR 0056](0056-property-backup.md), whose backup now
carries the journal. Amended for #542: a note can be written offline
(decision 7).

## Context

A household wants to remember what it did and saw: when the beds were
mulched, how the potatoes looked in June, a photo of the first flowers. Notes
on a planting (`garden_plantings.note`) hold one line per planting, not a
record over time, and a planting's single photo is a data URL inside its
row, limited to 400,000 characters.

Journal photos come from phone cameras, at several megabytes each, many per
season. Operators differ on where such files belong: a household on one
small machine wants everything in the Postgres it already backs up; another
already runs an S3-compatible server (SeaweedFS, Garage, AWS) and wants
large files there, out of the database.

## Decision

1. **A journal entry** is a dated note (1–4000 characters) on the property,
   a bed, or a planting, in `garden_journal_entries`, with who wrote it. A
   note on a planting with no bed given is on that planting's bed too. Its
   day may be up to one after the server's today, for a member a time zone
   ahead. Owners and collaborators write, change, and delete entries; every
   member reads them. When the bed, planting, or author is deleted, the entry
   stays, about the property (or by nobody).
2. **Pest sightings are shown in the journal**, beside the notes on their
   day, from their own table (ADR 0051). They are not copied into it.
3. **Photos.** An entry holds up to 10. The browser turns each the way it
   was taken, shrinks it to at most 1600 px on its longest side, and sends it
   as a JPEG (quality 0.85); drawing it anew drops its metadata, location
   included. The API takes at most 5 MB per photo, as the form field `photo`,
   and decides its type from its first bytes: JPEG, PNG, or WebP, nothing
   else, whatever the upload claims. A photo is served only to members, with
   `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, and a
   week's private cache (its id is new for every upload, so it never
   changes).
4. **A photo store port, two adapters.** `garden_journal_photos` holds what
   each photo is; its bytes go through `PhotoStore` (`put`, `get`), chosen by
   `PHOTO_STORE`:
   - `postgres` (the default): a `journal_photo_blobs` row per photo,
     deleted with it, so `pg_dump` backs it up.
   - `s3`: one object per photo, `gardens/<property>/<photo>`, in
     `PHOTO_S3_BUCKET`, through `@aws-sdk/client-s3` (AWS's own SDK, released
     weekly). `PHOTO_S3_ENDPOINT` points it at a self-hosted server, with the
     bucket in the path by default. The API stops at boot on settings it
     cannot use.
5. **Deleting bytes through an outbox.** A photo row goes when it is
   deleted, or with its entry, property, or owner's account, by cascade. An
   `AFTER DELETE` trigger on `garden_journal_photos` records each in
   `journal_photo_deletions`, in the same transaction, so no path is missed.
   The API's sweeper deletes their bytes from the store and clears them: at
   boot, every ten minutes, and after each delete request. A store that
   fails keeps them queued for the next sweep. A photo row is written before
   its bytes; when the store fails, the row is deleted again, so no photo is
   listed without them.
6. **Backups carry the journal.** A property's backup file (version 1) gains
   an optional `journal`: the entries, oldest first, each photo as base64.
   Who wrote a note is not kept, as members are not. A restore writes the
   entries with the other rows, in one transaction, then puts the photos in
   the store; if the store fails, the new property is deleted again and the
   outbox removes what the store kept. A restore may now send 200 MB.
7. **Notes wait offline; the rest is online only.** With no connection, a
   new note (without photos) waits on the device in IndexedDB
   (`og-journal-queue`) and shows above the journal as waiting to send. The
   page sends waiting notes, oldest first, each time it loads and when the
   connection returns. The device chooses the entry's id, and the API keeps
   a note sent twice with the same id once, so a send whose answer was lost
   cannot write it twice. A note the server refuses (its planting was
   deleted, say) stays, with the reason, until the member discards it.
   Reading the journal, changing or deleting an entry, and photos need a
   connection: a photo is too large to keep waiting on a device, so the
   photo field is off while offline (#542).

## Consequences

+ A household keeps a record across seasons and years, with photos, in the
  one place it already backs up, or in object storage the operator runs.
+ Every way a photo can be deleted cleans up its bytes, without each delete
  path having to remember to.
- With `PHOTO_STORE=s3`, `pg_dump` no longer holds the photos: the operator
  backs up the bucket too. The deploy guide says so.
- Switching `PHOTO_STORE` does not move photos already stored; those become
  unreadable (served as not found) until moved by hand.
- A backup and its restore hold the whole file in memory: 200 MB, some 500
  shrunk photos, is the ceiling. A streamed archive would lift it.
- The journal lists every entry at once; past a few thousand it will want
  paging by day.
- A note written offline has no photos, and the journal cannot be read
  offline; the form offers the beds and plantings the device kept.
