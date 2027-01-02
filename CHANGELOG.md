# Changelog

What each release of Open Garden changes, for the households who use it and
the people who run it. Every pull request adds a line to **Unreleased**, under
the heading it belongs to (a CI check asks for it; see
[CONTRIBUTING](CONTRIBUTING.md#releasing)). The Release workflow publishes a
version's entry as its release notes.

Headings, in this order (leave one empty when nothing belongs there):

- **Summary**: one or two sentences on what matters most. Written when the
  release is cut.
- **New features**, **Improvements**, **Bug fixes**: one line per change, in
  plain words, for households first.
- **Documentation**: new or changed guides, install and upgrade steps,
  settings references, and ADRs worth reading.
- **Security**: every publicly known vulnerability in Open Garden's own code
  (with a CVE or GitHub security advisory id) that this release fixes. Not
  dependency updates.
- **Known issues**: defects still to fix, with their issue.
- **Deprecated features**: what a later release will remove.

## Unreleased

### Summary


### New features

- **Unraid:** templates in `deploy/unraid/` add Hedgerow as an Unraid app, pointed at a Postgres you already run. `hedgerow-app` is a new image with all of Hedgerow in one container, on one port, with its API reachable only from inside. `hedgerow-api` and `hedgerow-web` can still run apart; the web image's new `API_ADDRESS` setting names the API container ([deploy guide](docs/deploy.md#unraid), [ADR 0064](docs/adr/0064-one-container-image-and-unraid.md), #551).
- **Seed to sow:** a plant's page gives its seeds per gram, the US minimum germination, and how many years its seed keeps. Bed View lists how much seed the bed's direct seedings still need, by crop: seeds, allowing for germination, and grams. The facts come from the plant catalog (#307).
- **Seeds:** a property's Seeds page (under Calendar) keeps the seed packets a household has: the plant, the season it was packed for, and how much is left, in grams, seeds, or both. Each packet says whether its seed is still good, and a **Sow this week** list shows the packets whose sowing window is open at the property. Backups carry the packets ([ADR 0065](docs/adr/0065-seed-packets.md), #307).
- **Varieties:** a property's Varieties page (under Plan) keeps the household's own varieties, such as a family heirloom the catalog lacks: the catalog plant it is a variety of, its name, a note, and, if given, its own days to harvest, which time its harvest reminders. A planting or seed packet can be of one, and is then named by it, as "Tomato (Gran's)". A variety a planting or packet uses cannot be deleted. Backups carry them ([ADR 0068](docs/adr/0068-property-varieties.md), #308).


### Improvements

- **Plant catalog v0.9.0:** 68 crops have seed facts for Seed to sow and the Seeds page: seeds per gram, the US minimum germination, and how many years stored seed keeps. Herbs and flowers are among them, basil, cilantro, thyme, and arugula included. Eleven crops gain 81 varieties to choose from, among them 24 edamame, 28 nasturtiums, 13 sweet alyssums, and seven chives. See the [hedgerow-data v0.9.0 release notes](https://github.com/hedgerow-garden/hedgerow-data/releases/tag/v0.9.0) (#559).
- **Server load:** Today works on three properties at a time instead of all at once, so one member with many properties no longer holds up everyone else's requests. The daily reminder run skips members already sent theirs. Weather forecasts and climate lookups are shared between nearby properties and kept within a fixed size. A pin out at sea is asked about its country only once.
- **Journal:** a note can be written with no connection, out in the garden where the signal is weakest. It waits on the device, shown as waiting to send, and is sent when the connection returns. Photos, and reading the journal, still need a connection ([ADR 0063](docs/adr/0063-journal-and-photo-store.md), #542).
- **Journal:** a property's journal opens on its 200 most recent entries, by whole days, with **Show older entries** below to load more. A property with years of notes no longer loads them all at once.
- **Tasks:** Recently done shows the 100 newest tasks of the last 30 days, and says so when there were more.

### Bug fixes

- **Properties and sharing:** creating a property, or inviting someone, twice at once (a double tap, or two tabs) now says "You already own a garden with that name" or "That person is already a member" instead of "An unexpected error occurred". A restore that loses its name to a property made at the same moment says so and asks to restore again, where it used to call the backup damaged (#585).
- **Calendar link:** the tasks in a calendar link now follow the member's own day, in their time zone, as their reminders do. On a server running in UTC, a member in New York saw tomorrow's tasks from the early evening on (#582).
- **Catalog import:** an API that starts while another API process is importing the catalog no longer marks that import failed and starts a second one beside it; it skips its own import. A run left by a stopped process is marked failed once it is 30 minutes old, when the next import starts (#587).
- **Calendar link:** a property with more than 200 crops on its calendar lost the rest from the link's sowing windows. The link now lists them all (#584).
- **Plan:** making a bed smaller while planning one season no longer leaves the other season's plants outside it. The plan refuses the change and names the season.
- **Plan:** a save cut off after the plan itself was saved, while it was removing a sowing or a bed, no longer deletes the beds and sowings that save had just added. The save shows as not saved, and the next one finishes the removal (#583).
- **Offline:** a planting or bed added while offline and then changed before the connection came back was lost: the change took the place of the addition, and only the change was sent. Both are now sent, in order, and a second change to the same planting no longer drops the first (#586).
- **Backups:** a property with years of photos could be backed up but not restored: past 200 MB the restore refused the file. A backup is now a `.tar` archive, `backup.json` and then each photo as its own file. It is written and restored a photo at a time, so it restores at any size, and a file cut short is refused rather than half restored. Older `.json` backups still restore. Operators: let large bodies through to `/api/gardens/restore` and wait up to an hour for its answer ([deploy guide](docs/deploy.md#https), [ADR 0067](docs/adr/0067-backup-archive.md)).

### Documentation


### Security

- **Sign-in limits:** failed sign-ins, password resets, and password checks are counted in the database rather than in the API's memory. Restarting the API no longer clears a lockout, and several API instances share one count. Only a hash of each email address or IP is stored ([ADR 0066](docs/adr/0066-sign-in-limits-in-postgres.md)).

### Known issues


### Deprecated features

## v0.8.0 (2026-12-30)

### Summary

Hedgerow 0.8.0 adds a journal for each property: dated notes on the
property, a bed, or a planting, with photos and the pest sightings beside
them, all carried in its backup. A household can choose who looks after each
bed, a frost alert can mark a bed covered for the night, and reminders follow
each member's own time zone. Plant catalog v0.8.0 adds two pests of almond
and stone fruit and six companion pairs.

The API applies new database migrations when it starts: back up before you
upgrade. A reverse proxy in front of Hedgerow now needs to let 200 MB through
for a restore and 6 MB for a journal photo.


### New features

- A frost alert on Today can mark a bed covered (row cover, a cold frame) for that night, so the alert and the day's push and email leave it out; Undo brings it back (#315).
- A household can choose who looks after each bed on the Tasks page: everyone still sees its tasks, labelled with that member's name, but only they get them by push and email. The Tasks page also lists what was done in the last 30 days, and by whom (#306).
- A journal for each property: dated notes on the property, a bed, or a planting, with up to 10 photos each (shrunk on the device, location removed), and the pest sightings beside them. Property backups carry the journal, photos and all (#305).

### Improvements

- **Plant catalog v0.8.0:** two pests of almond and stone fruit, peach twig borer and navel orangeworm, with signs to look for and organic-first controls. Six new companion pairs from an Iowa State trial (thyme and basil with cabbage; onion, nasturtium, and thyme with lettuce; thyme with tomato), and the squash pairs now say only what their trials showed. See the [hedgerow-data v0.8.0 release notes](https://github.com/hedgerow-garden/hedgerow-data/releases/tag/v0.8.0) (#548).

- "Show conventional options" in pest advice is remembered for each member, on every device (#344).
- Older asparagus, rhubarb, and strawberry plantings, and canes, bushes, and vines, become perennial, so closing a season no longer removes them (#341).
- Properties saved before their country was kept get it from their pin, so pest advice uses their country instead of the nearest region (#343).
- The Planted date in the planting editor stops at tomorrow and says a later day goes in Planned for, instead of moving the date there on save (#338).
- Reminders go out at the reminder hour in each member's own time zone, which the app fills in from their browser and they can change on the Today page (#316).

### Bug fixes


### Documentation

- Journal photos stay in Postgres by default; `PHOTO_STORE=s3` and the `PHOTO_S3_*` settings keep them in an S3 bucket instead (AWS, SeaweedFS, Garage). A reverse proxy now needs to let 200 MB through for a restore and 6 MB for a journal photo (deploy guide, ADR 0063).

### Security


### Known issues


### Deprecated features

## v0.7.0 (2026-12-24)

### Summary

Hedgerow 0.7.0 lets you keep and move your records: download a property as one
backup file and restore it on any Hedgerow, export plantings and harvests as
spreadsheets, and subscribe a calendar app to a property's tasks. A property
no longer needs an address OpenStreetMap knows: pin it on a map, or enter its
zone and frost dates yourself. Retired plants are marked, with the plant to
grow instead. The images are rebuilt on current OS packages, which fixes the
vulnerabilities the image scan found in 0.6.0's (#485).

### New features

- **Property backup:** Settings → Export → Download backup saves the whole property in one file: its areas, beds, trays, plantings with their notes and photos, harvests, care and scouting history, soil tests, pests and sightings, and companion pairs. Properties → Restore a backup brings that file back as a new property of your own, on this Hedgerow or another; nothing you already have is changed. Members are not in the file, so invite them again. A plant this Hedgerow's catalog doesn't have is named and left out (#301).
- **Calendar link:** Settings → Export → Calendar makes a link that a calendar app subscribes to, showing the property's tasks on their due days and this season's sowing and planting windows. It is yours alone and shown once; making a new one or turning it off stops the old one, and it stops when you leave the property (#301).
- **Spreadsheet export:** a property's Settings page has an Export section with two downloads: every season's plantings, and every harvest, as CSV files that open in a spreadsheet. Any member can download them. Harvest weights are in your units, and a note that looks like a formula stays text (#301).
- **Retired plants:** when the plant catalog retires a crop or variety, Hedgerow stops offering it in the catalog and when you add a planting. Its page says why it was retired and links to the plant to grow instead, if the catalog names one. Your plantings of it keep their dates and harvests, are marked "No longer offered", and can switch to the replacement with one button on the plantings page. The label "(removed from catalog)" on the plan now reads "(no longer offered)" too (#426).

### Improvements

- **Plant catalog v0.7.0:** eighteen crops show values they were missing, each from a cited source: a soil pH for nut trees (black and English walnut, pecan, almond), lemon verbena, stevia, tansy, and miner's lettuce; the soil temperature to sow at for bok choy, radicchio, salsify, black salsify, celeriac, nasturtium, and sweet alyssum; germination days for chives and sweet alyssum; growing temperatures for dill and nasturtium; and about 95 days to harvest for Yukon Gold potatoes. See the [hedgerow-data v0.7.0 release notes](https://github.com/hedgerow-garden/hedgerow-data/releases/tag/v0.7.0) (#522).
- **Properties without a findable address:** a property no longer needs an address OpenStreetMap knows. Choose **Pin it on a map** to move a map until its cross is on your garden (find a nearby town, use your device's location, or type the coordinates); the zone, frost dates, and weather come from that spot as they would from an address. Or choose **Create it without a location** and enter the zone and frost dates yourself; you can pin it later in Settings. The map that shows a property's place is now drawn by Hedgerow itself rather than an OpenStreetMap page inside it, and can be moved and zoomed (#506).
- **Tokens out of the web log:** the `web` container's access log records each path without its query string or Referer, so password reset and calendar link tokens no longer appear in `docker compose logs web`. If your reverse proxy keeps an access log, set it to do the same ([deploy guide](docs/deploy.md#logs)).
- **API description:** with `API_DOCS=true`, the API describes every route at `/api/docs` and `/api/openapi.json`, from the same schemas that check each request and answer ([deploy guide](docs/deploy.md), #408).
- **Walkways:** paths, patios, and sheds on the plan are called walkways everywhere, in their labels, the new walkway form, and their messages, so they are no longer mixed up with a property's vegetable garden, fruit garden, and greenhouse areas (#405).

### Bug fixes

- **Planting photos:** a photo larger than about 75 KB can be saved again; the server refused anything bigger, though the editor allows up to 280 KB. Requests other than a restore are now limited to 1 MB, and a reverse proxy in front needs to allow 50 MB for restores ([deploy guide](docs/deploy.md#https)).
- **Impossible dates:** the soil test form says "Enter the date of the test" for a date that doesn't exist, such as 30 February, before saving, rather than letting the server refuse it. Deleting a harvest and the Today view treat such a date the same way the rest of the app does (#372).

### Documentation

- [ADR 0055](docs/adr/0055-calendar-links.md): calendar links, one per member and property, shown once and kept only as a hash.
- [ADR 0056](docs/adr/0056-property-backup.md): a property's backup file, and why a restore always makes a new property.
- [ADR 0059](docs/adr/0059-openapi-from-zod-schemas.md): the API's OpenAPI description, generated from the zod schemas the app shares.
- [ADR 0060](docs/adr/0060-pinned-places.md): a property pinned on a map or with no location, and the map library and outside services it uses.

### Security


### Known issues


### Deprecated features

## v0.6.0 (2026-12-14)

### Summary

Hedgerow 0.6.0 helps you pick a fruit tree's rootstock: it says how tall the
tree will grow and how soon it fruits, and warns when the rootstock can't
survive your winters. Plant catalog v0.6.0 adds nine crops, among them pecan,
walnuts, Chinese chestnut, black currant, and black raspberry, and 49 apple
and pear varieties for cold winters.

The API applies a new database migration when it starts: back up before you
upgrade.

### New features

- **Tree size and first fruit by rootstock:** picking a rootstock for a fruit tree now says how tall it grows and how many years until it first fruits, for example "About 8–14 ft tall; first fruit in 2–3 years" for a dwarf apple. This shows in Bed View and on the plantings page, and a tree's plant page lists both for each rootstock. The catalog gives years to fruit for most rootstock classes, and heights for apple, pear, peach, sweet cherry, pawpaw, and quince (#397).
- **Rootstock hardiness:** a fruit tree on a rootstock that can't survive the property's winters gets a warning beside its rootstock in Bed View and on the plantings page, and in the plan's advice. For example, an apple on Bud 9 in zone 3 is warned about, because Bud 9 is hardy only to zone 4. The tree is still saved; the warning is advice. It covers the twelve rootstocks the catalog gives a zone for, including Bud 9, G.11, MM.111, and Gisela 3 (#395).

### Improvements

- **Plant catalog v0.5.0:** every crop's values now come from a cited source, and checking them corrected many, such as blueberry's soil pH (4.0 to 5.5), tomato's growing temperatures (18 to 27 °C), and lettuce's and fava bean's fall sowing dates. Values no source gives are gone rather than guessed. Nine more crops show a soil pH, and fava bean, rutabaga, collards, and endive show the soil temperature to sow at. Red Russian and White Russian kale say they are a different species (#430).
- **Plant catalog v0.6.0:** nine more crops to plant, each with its own icon: four nut trees (Chinese chestnut, English and black walnut, and pecan), four fruit bushes (black currant, jostaberry, lingonberry, and goji), and black raspberry. Apple and pear gain 49 varieties for cold winters, and blackberry gains boysenberry, loganberry, and other Oregon State cultivars. A pecan is spaced 27 m apart, as its guides advise. See the [hedgerow-data v0.6.0 release notes](https://github.com/hedgerow-garden/hedgerow-data/releases/tag/v0.6.0) (#451).

### Bug fixes

- Bed View no longer undoes a plant you place while it is still loading. A plant dragged in just after the page opened could go back to Waiting transplants (#439).
- Searching the catalog lists a crop before its varieties, and its varieties by name. Before, the crop could land anywhere among them, and with basil's 25 varieties a search could leave out the one you wanted (#436).
- A plant page shows the soil temperature to sow at even when the catalog gives no air temperature range for the crop; before, it showed neither (#430).

### Documentation


### Security


### Known issues


### Deprecated features

## v0.5.0 (2026-12-09)

### Summary

Hedgerow 0.5.0 adds pest tracking and rootstocks. Record a pest you saw on a
bed and see what to do about it; next season, the plan notes where it was
seen. Pick a tree's rootstock by the name it was sold under, and its bed takes
that rootstock's spacing and watering. The plant catalog adds 11 crops, and
every crop now has watering coefficients.

The images are rebuilt on current base images. The 0.4.0 web image has
fixable vulnerabilities in its operating-system packages, so upgrade soon.
The API applies new database migrations when it starts: back up before you
upgrade.

### New features

- Record a pest you saw on a bed: pick it from a list, starting with pests of the bed's crops, say how bad it was, and see what to do about it next. **Found** on a Scout task opens the bed with that pest chosen, and a pest the list lacks can be added to the property (#299).
- The plan notes where a pest was seen last season: put a crop it attacks in that bed, and the plan suggests protecting it early or growing something else there. Advice only; it never stops a save (#299).
- Pick a tree's rootstock by the name it was sold under, such as M.9, Bud 9, or Gisela 5, in Bed View and on the plantings page. The tree's bed takes that rootstock's spacing, and the rootstock's staking needs and notes show beside it. A rootstock typed in before is kept (#300).
- **11 more crops** from plant catalog v0.4.0, each with its icon: artichoke, sunflower, miner's lettuce, dandelion, ginger, turmeric, lemon verbena, and echinacea, and quince, mulberry, and serviceberry for fruit gardens. Every crop now has watering coefficients, most from recent reviews that update FAO-56, and vegetables' late-season values follow them. The API imports the catalog when it starts.


### Improvements

- Watering reminders for a peach or sweet cherry follow its rootstock: a dwarf tree, which uses more water for its size, is reminded sooner than a standard one. The plant page lists each rootstock's spacing and crop coefficients (#390).
- A fall sowing that must live through the winter, such as fava bean's, is no longer suggested where the property's hardiness zone is too cold for it: the planting calendar, "can sow now", and this week's tasks leave it out. Fava bean's fall sowing now needs zone 8 or warmer, from plant catalog v0.4.0 (#391).
- Today and the property list load faster for a household with many properties: each property's tasks, calendar, and weather are now read at the same time instead of one after another, and the property list shows before its overdue and this-week counts arrive (#416).
- Generating a database migration now formats its journal and snapshot, so a new migration no longer fails the format check.


### Bug fixes

- Planting calendar status and warning badges have space before them, so they no longer run into the crop type (#297).
- Bed View shows each plant's whole name on its mark ("Tomato", not "Tomat"), sized to fit; zoom in to read a small one (#296).
- A tree given a smaller spacing than its crop's, on the plantings page, no longer stops its plan from saving with "Layout has spacing or fit problems": saving checks the tree's own spacing, as the plan shows it.
- The plant catalog no longer shows a plant twice, or skips one, when plants that share a name fall where one page ends and the next begins.

### Documentation

- Verifying an image names a 0.4.0 image, and says to verify images from before the move (`ghcr.io/thedude459/open-garden-*`) with `--owner thedude459` (docs/deploy.md).

### Security


### Known issues


### Deprecated features

## v0.4.0 (2026-11-30)

### Summary

Open Garden is now **Hedgerow**, a garden planner guided by extension
research, with a new mark and a new home at
[hedgerow-garden/hedgerow](https://github.com/hedgerow-garden/hedgerow). Your
data and settings carry over unchanged, but the images have moved: before you
upgrade, back up, then use this release's `compose.yaml` or point the two
`image:` lines in yours at `ghcr.io/hedgerow-garden/hedgerow-api` and
`hedgerow-web`.

### New features


### Improvements

- **Open Garden is now Hedgerow**, a garden planner guided by extension research, at [hedgerow-garden/hedgerow](https://github.com/hedgerow-garden/hedgerow). The app, emails, and notifications use the new name; old GitHub links redirect. Your data, database, and settings are unchanged (ADR 0048).
- Plant catalogs released from the data repository's new home, `hedgerow-garden/hedgerow-data`, verify as well as those from before the move, `thedude459/open-garden-data`, for `PLANT_CATALOG_FILE` (ADR 0048).
- A new mark: a seedling in a harvest basket, drawn in the same style as the crop icons. The app icons and favicon use it too.

### Bug fixes

- A release candidate (`0.4.0-rc.1`) can no longer move the `latest` image
  tag: the Release workflow now reads pre-release from the version's suffix
  instead of a separate checkbox.

### Documentation


### Security


### Known issues


### Deprecated features

- The images moved to `ghcr.io/hedgerow-garden/hedgerow-api` and `ghcr.io/hedgerow-garden/hedgerow-web`. The old `ghcr.io/thedude459/open-garden-*` images get no more updates: download this release's `compose.yaml`, or change the two `image:` lines in yours, then `docker compose up -d`.

## v0.3.1 (2026-11-29)

### Summary

This release helps households inspect pests and diseases with advice matched
to their crops, growing stage, and country, and adds a much larger plant
catalog for vegetables, herbs, fruit, and nuts. It also makes fruit gardens
first-class areas, adds more reliable account and garden operations, and
improves performance and operator protections.

### New features

- **Not a problem here:** on a property's Tasks page, mark a pest its Scout
  tasks name as not a problem at that property, and it is left out from then
  on. Marked pests are listed at the foot of the page, with **Show again**.
- **A weekly Scout task for each bed** on Today and the Tasks page, naming
  the pests to look for: those of what is growing in the bed, at its stage
  (seedlings, growing, flowering, fruiting), and known in your property's
  country. Mark it done or dismiss it like any task; the next one comes a
  week later.
- **Pests and diseases on plant pages,** from plant catalog v0.3.2: 26
  common pests with the signs to look for, the crop stages to check, and the
  steps that need no product, then when to look, when to act, and organic
  products from guidance for your property's country. Conventional products
  show only when you ask. Guidance from elsewhere is labelled; a pest known
  only in other countries is left out.
- **17 more fruits and nuts** from plant catalog v0.3.1 for fruit gardens:
  apricot, plum, nectarine, sour cherry, almond, Asian pear, pawpaw, and
  American persimmon trees; fig, hazelnut, red currant, gooseberry,
  elderberry, haskap, and aronia bushes; and grape and hardy kiwi vines,
  each with its icon, most with soil pH and varieties. Strawberries,
  raspberries, and blackberries now warn against tomatoes, potatoes,
  eggplant, and peppers (Verticillium wilt). The API imports the catalog
  when it starts.
- **32 more vegetables and herbs** from plant catalog v0.3.0, among them
  kohlrabi, turnip, collards, arugula, bok choy, napa cabbage, tomatillo,
  peanut, fava bean, shallot, lavender, rosemary, sage, and chamomile, each
  with its icon. Most water by water balance. The API imports the catalog
  when it starts.
- **Plan for a date from the Calendar:** a crop picked for the season with
  no date gets a **Plan for …** button with the next day it can be sown
  there (today while its window is open), which gives it a Sow task.

### Improvements

- Maintainers can prepare a release from Actions; a pull request cuts
  **Unreleased** into the requested version for a final Summary and review.
- The `api` image installs Debian's security updates when it is built, as
  the `web` image does with Alpine's, so a fix released after the base image
  reaches the next build (#280).
- A property now keeps the country from its address, so advice can follow
  it. Save an existing property's address again to set it.
- The first page downloads about 21 KB less (19%): the planner's code now
  loads when a plan is opened, and the unused zone.js library is gone.
- Operators: the API reports unhealthy when it cannot reach the database,
  stops a query after 30 seconds, no longer sends `X-Powered-By`, and spaces
  address lookups a second apart with a one-hour cache, as Nominatim asks. The
  compose files pin Postgres by digest.
- A new password longer than the 72 bytes bcrypt reads is refused instead of
  being cut short silently, and signing in with an unknown email takes as long
  as with a known one, so its timing does not reveal who has an account.
- The API log shows each request with an id that errors repeat, and a
  `security.` line for sign-ins, lockouts, password changes and resets, account
  deletions, and catalog runs. `LOG_LEVEL` sets how much is logged.
- Error messages say what went wrong more often: the API sends every error in
  one form, and the app no longer shows technical text such as "Http failure
  response" in their place.
- Pages load faster: the `web` container now compresses what it sends
  (a first visit is about 113 kB instead of 408 kB) and lets browsers keep
  the app's code files until a release changes them.
- Online, a plant search always comes from the server, so it no longer
  misses plants past the first saved page. Offline, saved pages still answer.
- Every bed now belongs to an area, and its area alone decides what it
  takes. Beds from before areas join their property's vegetable or fruit
  garden (created if missing) when the API starts.
- **Fruit gardens:** orchards and bramble patches become one area type, the
  fruit garden, for fruit trees, cane fruit, fruit bushes, and grapes and
  kiwis, with herbs or flowers underneath. Existing orchards and bramble
  patches keep their names and beds. **Add fruit row** on the Overview adds
  a row for canes, bushes, or vines; **Add tree** still adds a tree's own
  bed. Vegetable gardens keep taking strawberries, asparagus, and rhubarb,
  and new plantings of those now last past the season.

- **Plant catalog v0.2.3:** twelve more crops water by water balance
  (kale, basil, cilantro, parsley, oregano, thyme, okra, rhubarb, chives,
  leek, Swiss chard, and dill), and borage and calendula get sowing windows
  where frost is rare. The API imports it when it starts.

### Bug fixes

- Signing out could leave a saved copy of your property list on the
  device when a page was still loading: nothing is saved on the device again
  until someone signs in (#277).
- Creating or renaming a bed with a bad size now says what is wrong, not
  "Bed name is required".
- On a shared device, the next member no longer sees the last one's
  properties. Signing out deletes what the app saved on the device for
  offline use, and so does signing in as a different member after a session
  ended.
- Deleting a bed, saving the plan, and repeating a sowing now save
  completely or not at all. Before, a failure part-way could delete a bed's
  plantings and keep the bed, or save half a plan.
- Stopping or upgrading the app no longer cuts off the API mid-request: it
  finishes what it is doing and closes its database connections first. Compose
  files now run the API with `init: true`.
- A mistyped property, plant, or planting address in a link now shows "not
  found" instead of a server error, and no longer fills the server log.
- Behind an HTTPS proxy, failed sign-ins now count against each visitor's
  own address. Before, every visitor shared one limit, so anyone could lock
  the whole household out of signing in for 15 minutes.
- Bed View's plant search fills its list with plants the bed takes, instead
  of hiding most of a page of ones it refuses.
- Catalog filters such as family find every match again; once the catalog
  passed 100 entries, a filter answered from the first page missed the
  rest (Radish under the Cabbage family).
- A newer open-garden-data release mounted with `PLANT_CATALOG_FILE`
  imports again: releases from v0.2.3 on are signed by the release workflow
  run on `main`, which the catalog check refused.

### Documentation

- [ADR 0047](docs/adr/0047-not-a-problem-here.md): pests that are not a
  problem here.
- [ADR 0046](docs/adr/0046-weekly-scout-task.md): a weekly Scout task per
  bed.
- [ADR 0044](docs/adr/0044-organic-first-advice.md): advice is organic
  first. [ADR 0045](docs/adr/0045-pest-advice.md): pest advice by the
  member's country.
- [Deployment](docs/deploy.md#logs): reading the API log, and `LOG_LEVEL`.
- [ADR 0043](docs/adr/0043-atomic-writes.md): writes that span rows commit
  together.
- [Deployment](docs/deploy.md#https): which proxies the `web` container
  trusts to name the visitor's address.
- [ADR 0042](docs/adr/0042-fruit-gardens.md): fruit gardens.

### Security


### Known issues


### Deprecated features

## v0.3.0 (2026-11-22)

### Summary

Plan next season while this one grows, and keep what you planned apart from
what you planted: a planting has a planned date until you mark it planted,
and only then do watering, harvest, and weather alerts begin. Crops you pick
on the walkthrough or the Calendar now wait in Bed View, ready to drag onto a
bed. Database changes apply on their own when the API starts; back up first,
as always.

### New features

- **Planned or planted:** a planting has a planned date and, once it is in
  the ground, a planted date. **Mark planted** (in the planting's editor and
  in Bed View), or finishing its Sow task, records the day. Until then it is
  drawn as an outline on the plan and has one task, to sow it; watering,
  feeding, harvest, and weather alerts start once it is planted. Plantings
  already dated in the future become planned when you upgrade.
- **Plan next season while this one grows:** a Season picker on the plan, in
  Bed View, and on Plantings shows this year or next year (planning). Plants
  added to next year's plan belong to it, and its Sow tasks come up on Today;
  beds, areas, perennials, and trees are the same in both. Closing this
  season makes the planned one current, already laid out. Next year's plan
  needs a connection.
- **Crops you pick are ready to place:** picking a crop on the welcome page,
  the Calendar, or with Plant again adds it to the season's plan, and Bed
  View lists it under "Planned, not in a bed" to drag in. The Calendar has
  the Season picker too. Crops already on your calendar become planned
  plantings when you upgrade.

### Improvements

- The web image runs nginx mainline (1.31) instead of stable (1.30), which
  carried six fixed high and critical nginx CVEs; nginx releases security
  fixes to mainline first.
- Release notes start with the Summary under a release titled with the
  version, and have a Documentation section for guide and install changes.
- Bed View shows the soil test that applies to the bed: its own, otherwise
  its area's.
- Watering and frost and heat alerts share one weather request per property
  an hour, instead of two.


### Bug fixes

- Bed View's Place buttons stay inside the plant panel, so plants can be
  dragged onto the bed again; a long name pushed them off the screen (#236).

### Documentation

- ADR 0041: base-image vulnerabilities are found daily on images built from
  `main`, tracked in one issue that names a clean base when there is one,
  and may be skipped only with a tracking issue and an expiry.
- ADR 0040 plans the next season while this one grows, and keeps planned
  and planted dates apart.

### Security


### Known issues

- Next season's plan, plantings, and calendar need a connection; only the
  current season is kept for offline use.
- A crop picked for the season has no planned date, so it gets no Sow task
  until you give it one in its planting's editor.
- Rate limits for sign-in and password changes are kept in the API process,
  so a restart clears them.
- Soil tests, harvest amounts, and succession series need a connection; they
  are not queued offline.

### Deprecated features

## v0.2.0 (2026-11-18)

### Summary

Areas, watering by water balance, weather alerts, soil tests, succession
planting, harvest totals, and accounts you can manage yourself, on a climate
worked out anywhere in the world. Database changes apply on their own when
the API starts; back up first, as always.

### New features

- **Climate anywhere:** hardiness zone, frost dates (median and 1-in-10), and
  monthly temperatures come from 30 years of Open-Meteo history, with NASA
  POWER as a second source; Southern Hemisphere seasons and frost-free places
  (sowing by temperature) are supported.
- **Metric or imperial**, per member, for lengths, temperatures, and harvest
  weights; dates follow the browser's language and region.
- **Today** is the home page: overdue and due tasks across properties, what
  to start this week, and weather alerts.
- **Plan by area:** a property's vegetable garden, orchard, bramble patch,
  and greenhouse are areas you can rename, delete when empty, and move beds
  between; each is outlined on the plan, and every member can read them.
- **The plan saves itself** a moment after each change, with Undo; it opens
  fitted to your beds and remembers its zoom.
- **Plantings list** with an editor per planting; the calendar follows what
  you planted.
- **Succession planting:** repeat a sowing every few weeks until a date; only
  dates in the crop's sowing windows, and early enough to ripen before frost,
  are added. Plantings dated ahead get **Sow** tasks.
- **Harvest totals:** record a weight or a count for each harvest; the
  Harvests tab totals each crop for a season.
- **Watering by water balance:** plants in beds are watered when the soil is
  about 25 mm (1 in) short, from evapotranspiration, rain, the crop's stage,
  and the bed's sun and mulch.
- **Weather alerts** for frost and heat ahead, for the plants in your beds.
- **Soil tests** per area or bed, with pH advice for what grows there.
- **Reminders by web push and email**, once a day.
- **Companion advice** from the open-garden-data dataset, in the planner and
  on plant pages.
- **Crop rotation hints** when a bed held the same family last year.
- **Plant catalog:** the open-garden-data dataset is the catalog; filter by
  family and by what can be sown this week at a property; crop icons; each
  plant page shows when to sow at your property, its varieties, soil pH, and
  crop coefficients.
- **Guided setup** for a household's first property.
- **Account page:** change your password (other devices are signed out),
  delete your account, and reset a forgotten password by email or by a link
  from whoever runs the server (`docker compose exec api node dist/reset-link.js <email>`).

### Improvements

- Property cards draw a small plan of each property and name its next task.
- Settings are split into sections; the climate can be filled in again from
  the address.
- An ended session sends you to sign-in, then back to where you were, instead
  of showing empty pages.
- The Plants page shows the whole catalog, 100 at a time, with Show more.
- Every main page passes an automated accessibility scan; plants can be
  placed with the keyboard.
- The first page loads less code; sign-in attempts are rate limited per
  address and per IP, and expired sessions are cleaned up.
- A tree's bed is sized by its rootstock; a bramble patch takes cane fruit.
- A new brand mark: a seedling in a raised bed.
- Release notes follow one layout from this release on, with a Security
  section naming any fixed vulnerability in Open Garden by its CVE or
  advisory id.

### Bug fixes

- Dragging catalog plants and transplants onto a bed places them again.
- Tray seedlings can be planted out from Bed View, and no longer vanish from
  its waiting transplants.
- A Save garden click is no longer lost.
- Southern Hemisphere frost dates are kept, and windows across 29 February or
  the year end land on the right day.
- A failed sync shows the server's reason instead of a generic message.

### Security

### Known issues

- Rate limits for sign-in and password changes are kept in the API process,
  so a restart clears them.
- A sowing planned for the next day gets no Sow task (ADR 0037).
- Soil tests, harvest amounts, and succession series need a connection; they
  are not queued offline.

### Deprecated features

## v0.1.0 (2026-11-08)

### Summary

The first published release of Open Garden: a self-hosted garden planner for
households, installed with Docker. Plan beds on a scaled property map, record
plantings by season, get sowing and transplant windows from frost dates and
care reminders with a rain outlook, and share a garden with your household.

### New features

- Properties on a map with beds drawn to scale, plantings by season, a
  planting calendar from frost dates, care reminders, and shared households
  with owner, collaborator, and viewer roles.
- Multi-arch images on ghcr.io with an SBOM and signed build provenance;
  database migrations tracked and applied once on start.

### Security

### Known issues

### Deprecated features
