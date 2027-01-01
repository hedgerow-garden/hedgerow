# ADR 0065: Seed packets, how long seed keeps, and how much to sow

## Status

Accepted (#307). Amends [ADR 0056](0056-property-backup.md), whose backup now
carries seed packets.

## Context

A household buys seed in packets, keeps them for years, and wants to know
three things: which packets are still good, which can be sown this week, and
how much seed a bed needs. hedgerow-data 0.9.0 gives each crop its seeds per
gram, the US minimum germination for seed sold (7 CFR 201.31), and how many
years its seed keeps stored cool and dry (hedgerow-data #53, #98).

## Decision

1. **A seed packet** belongs to a property, like a planting, so every member
   sees the same shelf; owners and collaborators change it
   (`garden_seed_packets`). It names one catalog plant, the season it was
   packed for, and how much is left: grams, a seed count, both, or neither,
   as harvests record amounts (ADR 0038). A note holds anything else.
2. **Nothing sown takes seed off a packet.** Members change amounts by hand.
   Taking it off on sowing would need putting it back when a planting is
   moved or deleted, and households sow from more than one packet.
3. **Viability** is judged for the member's season (the year of their
   today): seed packed for a season is good through `packedFor + keeps − 1`,
   and past its best after. Without a packed-for year or a keeping time from
   the catalog it is unknown, and the page says nothing.
4. **Sow this week** is the calendar's own "can sow now" (ADR 0040), with
   planting out left out: a packet starts plants from seed, sown in place,
   indoors, or for fall.
5. **Seed to sow** in Bed View counts a bed's unsown direct seedings by crop
   or variety, allows for the US minimum germination, and weighs the seeds at
   the fewest seeds per gram, so the weight is enough for any seed lot. It
   counts one seed per plant that comes up; sowing two or three to a spot and
   thinning is not counted.

## Consequences

+ A household sees what it has, what is still worth sowing, and what to sow
  now, on one page, from data with a citation for every value.
+ Backups carry packets; a packet of a plant the restoring install's catalog
  lacks is left out and named, as plantings are.
- Amounts drift from the real packets unless members update them.
- The germination allowance is the legal minimum, so the seed count errs
  high for fresh seed; a packet's own tested rate is not recorded yet.
- Packets cannot be changed offline.
