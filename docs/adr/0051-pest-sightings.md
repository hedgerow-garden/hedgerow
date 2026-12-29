# ADR 0051: Pest sightings

## Status

Proposed (#299). Builds on [ADR 0045](0045-pest-advice.md) (pest advice),
[ADR 0046](0046-weekly-scout-task.md) (the weekly Scout task), and
[ADR 0047](0047-not-a-problem-here.md) (not a problem here).

## Context

A household is asked every week to scout each bed for the pests of its crops,
but has nowhere to say what it found. ADR 0047 left recording sightings for a
decision of its own: who may record one, and where it is kept. Without a
record, Hedgerow cannot do the two things integrated pest management asks
next: act on what was found now, and plan against it next season (row cover
before the pest arrives, or a bed that grew a pest's crops one year not
growing them the next).

The catalog has 26 pests and diseases (hedgerow-data v0.3.2), each with the
crops it attacks, its controls in IPM order, and per-region timing and
thresholds in words. Households will also find things the catalog does not
list yet. The catalog is the shared dataset, imported read-only (ADR 0020);
nothing lets a household add to it today. The one household-level entry is a
companion pair, which wins over the dataset's for the same two plants
(ADR 0030), and custom varieties are planned the same way (#308).

## Decision

1. **A sighting is a dated record on a bed:** this pest was seen here on this
   day. It may name the planting it was on, and it carries:
   - the **pest**, chosen with a lookup, never typed as free text. The
     lookup holds the shared catalog's pests and the property's own (decision
     2), the property's marked "yours". It lists the pests that attack the
     bed's crops first, then the rest, searchable by name and alias;
   - **how bad**, one of three: *a few* (seen, little damage), *spreading*
     (on several plants), *damaging* (harm worth acting on). These are words a
     gardener can choose at a glance. The dataset's thresholds are regional
     prose, so Hedgerow shows them beside the choice instead of computing one;
   - an optional **note**, and **who recorded it**.
2. **A property can add its own pests** for anything the shared catalog
   doesn't list, the way a household adds its own companion pairs. The
   shared dataset is never changed by a household.
   - **Adding one:** below the lookup, **Not listed? Add it to this
     property** opens a short form: the pest's **name** and **the crops it
     attacks**, both required, the crops chosen from the catalog with a
     lookup too. The name must be unique in the property, ignoring case, and
     may not repeat a shared catalog pest's name or alias, so the same pest
     isn't added twice.
   - **What it gets:** sightings, and next season's advice (decision 6),
     since the household said which crops it attacks. **No controls or
     thresholds:** nothing researched stands behind it, and its page says so. It
     isn't named on Scout tasks: those name pests by the crop's stage
     (ADR 0046), and a property's pest has no stages.
   - **Shared upstream:** its page offers **Suggest it for the shared
     catalog**, a prefilled hedgerow-data issue. If a later release adds the
     same pest, merging the property's pest into it is a later decision.
   - **Editing and deleting:** a property's pest can be renamed or have its
     crops changed. Deleting one that has sightings is refused, saying how many,
     so no history is lost by accident.
3. **Who:** owners and collaborators record, change, and delete sightings,
   and add, edit, and delete the property's own pests, as they complete
   tasks; viewers see them. A sighting is property data, under
   the same membership rules as everything else (principle V); sightings and
   the property's own pests are part of its export when export exists (#301).
4. **Where:**
   - on a **Scout task** (Today and the Tasks page), each pest it names gets
     **Found**, beside **Not a problem here**. Found opens a small form with
     that pest and bed filled in. Recording a sighting does not complete the
     task; the household still marks the scouting done;
   - in **Bed View**, a **Pests seen** list for the bed, newest first, with
     **Record a sighting**, whose lookup covers the whole catalog and the
     property's own pests, including pests the task didn't name;
   - a pest that is in neither is added to the property first (decision 2),
     from the same lookup, then chosen.
5. **What it changes now:**
   - after recording a shared catalog pest, the form shows its controls in IPM
     order, organic first (ADR 0044), with its threshold for the property's
     region where the dataset has one. A property's own pest shows no
     controls;
   - a sighting of a pest marked **not a problem here** clears that mark for
     the property: the household has just seen it there.
6. **What it changes next season:** when the plan puts a crop a pest attacks
   into a bed where that pest was seen the season before (the calendar year
   before the plan's season, as for crop rotation hints), the plan notes it:
   "Flea beetles were seen in North last June: cover until bloom, or grow
   something they don't attack." Advice, never a block (principle VIII), like
   crop rotation hints. It applies to the shared catalog's pests and the
   property's own alike. This is a second, separate pull request.
7. **Stored** in two new tables:
   - `garden_pests`, the property's own pests: property (deleted with it),
     name, the crop ids it attacks, who added it, and timestamps;
   - `garden_pest_sightings`: property, bed (deleted with the bed), planting
     (kept, set to null if the planting is deleted), the pest as **exactly
     one of** a shared catalog pest id (text, without a foreign key, as
     `garden_ignored_pests` keeps it, since the catalog's pests are replaced
     on each import) or a property pest (a foreign key that refuses deletion
     while sightings exist), day seen, how bad, note, recorded by (set to null
     if the member deletes their account), and timestamps.

   The API refuses a catalog id the catalog doesn't hold, as it does for "not
   a problem here", and a property pest from another property. A sighting
   whose catalog pest a later release drops stays in the history, shown by
   its id, and gives no advice. Not copied into the journal: the journal
   (#305, [ADR 0063](0063-journal-and-photo-store.md)) lists sightings
   beside its notes, from this table.
8. **Online only at first,** like "not a problem here": recording needs a
   connection, and offline the form says so. Completing a Scout task stays
   available offline as before.

## Consequences

- Scouting becomes useful twice: once when a pest is found, with what to do,
  and again a season later, when the plan warns where it was.
- Every sighting names a pest from the lookup, never free text, so the same
  pest isn't recorded under two spellings, and every sighting can feed next
  season's advice. A pest the shared catalog lacks can be recorded straight
  away once the household adds it to the property, without waiting for a
  data release.
- A property's own pests carry only what the household entered, not
  extension advice. The **Suggest it for the shared catalog** requests show
  which pests hedgerow-data should add next; merging a property's pest into a
  newly added catalog pest is left for later.
- Both tables are additive (new tables, no change to existing ones), which
  keeps the 1.0 data-model promise (#360).
- Choosing "how bad" in words keeps it quick, but nothing compares it with a
  threshold automatically. If the dataset gains numeric thresholds, a later
  decision can use them.
