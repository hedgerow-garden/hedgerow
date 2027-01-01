# ADR 0067: Backups as a streamed tar archive

## Status

Accepted. Amends [ADR 0056](0056-property-backup.md) and
[ADR 0063](0063-journal-and-photo-store.md), whose backup was one JSON file
with every photo inside it.

## Context

A backup was one JSON file of up to 200 MB, built whole in the API's memory
and parsed whole on restore. Journal photos (up to 5 MB each) and planting
photos (up to 400,000 characters each) were inside it as base64. A
household with a few years of photos, some 500 or more, got a backup the
restore refused. Worse, the download still worked, so the household only
found out when it needed the file.

Only the photos are large. Every other list is bounded by the schema and
small next to them.

## Decision

1. **A tar archive, version 2.** `GET /api/gardens/:id/export/backup.tar`
   gives a POSIX ustar archive. Its first file is `backup.json`, the property
   as before (`propertyBackupSchema`), with each photo replaced by its file
   name. Then come the photos themselves: `photos/plantings/N.<type>` and
   `photos/journal/N.<jpg|png|webp>`. A planting's photo is any image the
   browser read, so its file is named for its type (`gif`, `svg+xml`).
2. **Why tar.** Every tar entry states its size before its bytes, so a
   stream is read exactly. A streamed zip puts sizes after the data, and a
   streaming reader then finds an entry's end by scanning for a 4-byte
   signature. Photo bytes would match that by chance about once per 1.4 GB.
   zip with sizes up front would need our own writer, ZIP64 records past
   4 GB or 65,535 entries, and a dependency to read it. Tar needs neither:
   the writer and reader are about 150 lines in `gardens-data` using
   Node's built-ins, and no dependency was added. The archive opens with
   `tar` on Linux, macOS, and Windows 10 and later, and with macOS Archive
   Utility.
3. **Streamed both ways.** The export writes `backup.json`, then reads the
   photos a few at a time and writes each as it comes. The restore reads the
   upload as it arrives:
   - it checks `backup.json` and writes the rows, as before, in one
     transaction;
   - it then takes each photo: a planting's into its row, a journal photo's
     row and then its bytes into the photo store.

   No more than a few photos are held at once, whatever the archive's size.
4. **What a restore refuses.** It refuses:
   - a file that is not a tar archive, or whose first file is not
     `backup.json`;
   - a file a backup does not name;
   - a photo larger than its kind may be (the header says so before any of
     it is read);
   - a journal photo that is not a JPEG, PNG, or WebP;
   - an archive that ends before its two closing blocks, which is how a
     download or upload cut short looks.

   Once the rows are in, any of these failures deletes the new property. The
   photo outbox (ADR 0063) then removes what the store kept.
5. **A lost photo is left out, both ways.** `backup.json` is written before
   any photo is read, so it names every photo the property lists. A photo
   the store has lost is left out of the archive, and a restore leaves out a
   photo the archive names but does not have. A file cut short is caught by
   rule 4, not taken as missing photos.
6. **Version 1 still restores.** A JSON body (`application/json`, up to
   200 MB) is read as before. The service turns its inline photos into the
   same files as an archive's, so one path writes them.
7. **Sizes and time.** The web image's nginx passes up to 20 GB on the
   restore path, streams it on instead of buffering it to disk, and waits an
   hour for the API's answer. The API lets a request's body take an hour, up
   from Node's 5 minutes; headers still have 60 seconds.

## Consequences

- A property of any size can be backed up and restored. The server's memory
  no longer grows with the number of photos.
- A version 1 file is still read. A backup made now is not readable by an
  older Hedgerow, which knows only JSON.
- An operator's reverse proxy has to allow large bodies on
  `/api/gardens/restore` and a long wait for the answer. The deploy guide
  says so. A Cloudflare Tunnel caps a request at 100 MB, so a large restore
  has to go around it.
- A restore that fails partway after the rows are in leaves the property
  visible to its new owner for the moments before it is deleted.
