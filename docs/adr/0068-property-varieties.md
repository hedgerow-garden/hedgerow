# ADR 0068: A property's own varieties

## Status

Accepted (#308). Amends [ADR 0056](0056-property-backup.md), whose backup now
carries a property's varieties.

## Context

A household grows varieties the catalog does not have: a family heirloom, a
seed-swap find, a local strain. It wants its plantings and seed packets
named by that variety, and the harvest timed by how fast it really grows,
without waiting for hedgerow-data to add it. Catalog varieties are rows of
the shared `plants` table, read by the plantings, calendar, reminders, seeds,
companions, backups, and catalog pages.

## Decision

1. **Its own table.** A variety belongs to a property (`garden_varieties`)
   and names the catalog plant it is a variety of. It is not a row of
   `plants`: every catalog read would then need to filter by property, and
   one missed filter shows one household's varieties to every other.
2. **A name, a note, and days to maturity.** The variety's plant gives every
   other growing fact (spacing, sowing windows, water, companions). Days to
   maturity, when given, time its plantings' harvest in place of the plant's.
   A name is unique per plant in a property, in any case and spacing.
3. **Plantings and seed packets name it** by an optional `variety_id`, which
   must be of the same property and the same plant. Wherever a planting or
   packet is named, the variety's name stands where the catalog cultivar
   would: "Tomato (Gran's)". The calendar stays by crop.
4. **A variety in use cannot be deleted.** The foreign keys from plantings
   and packets refuse it (checked at the end of the statement, so deleting a
   property still takes its plantings and varieties together), and the
   member is told to change them first. A planting moved to a retired
   plant's replacement drops its variety, which is of the old plant.
5. **Members read; owners and collaborators write**, as for seed packets.
   Offering a variety to hedgerow-data is a later feature (#591).

## Consequences

+ A household records what it really grows, and its harvest reminders follow
  that variety's own days to maturity.
+ The shared catalog cannot leak one property's varieties to another.
+ Backups carry varieties and which plantings and packets use them; a
  variety of a plant the restoring install lacks is left out with them.
- A variety cannot change its plant's spacing or sowing windows.
- Varieties are added and changed online; a planting picks one offline, and
  shows the new name once the change reaches the server.
