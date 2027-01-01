# ADR 0062: Household tasks: a bed looked after by one member

## Status

Accepted (#306). Amends [ADR 0022](0022-reminder-delivery.md), which sends
every member every task.

## Context

A household shares its properties, but every member was told about every
task. Two people would water the same bed, or each would leave it to the
other, and nobody could see who had done what.

The work of a garden is usually split by place: one person keeps the
greenhouse, another the vegetable beds. Splitting by task (water, feed,
harvest) or by planting would mean choosing again for every new planting.

## Decision

1. **A bed has an optional assignee**, a member of its property, in
   `garden_beds.assignee_id`. Null means the whole household. Owners and
   collaborators choose it on the Tasks page ("Looked after by"); a viewer
   can be chosen but cannot choose. When a member leaves a property, their
   beds there go back to the household. A backup does not keep it: a
   restored property has its own members.
2. **Everyone still sees every task.** A task in an assigned bed carries
   `assignee` (`userId`, name) in the reminder list and on Today, and is
   labelled "Looked after by …". Anyone who may edit can still do it.
3. **Push and email go to the assignee only.** The daily send leaves out a
   task assigned to someone else; tasks not in an assigned bed, and weather
   alerts, still go to every member.
4. **Who did it is recorded.** A care or Scout event keeps `done_by`, the
   member who completed or dismissed it (null for older events, or once that
   member's account is gone). The Tasks page lists the last 30 days of
   completed tasks as "Recently done", with who did each: the newest 100,
   and a note when there were more. It is a glance at what is done, not a
   history, so it is capped rather than paged.

## Consequences

+ A household splits the work the way it already does, by place, with one
  choice per bed.
+ Nobody misses a task: unassigned beds behave as before, and assigned ones
  stay visible to all.
- Plantings outside a bed (waiting transplants, trays) cannot be assigned.
  A tray could get an assignee the same way if households ask for it.
- The calendar feed (ADR 0055) still lists every task.
