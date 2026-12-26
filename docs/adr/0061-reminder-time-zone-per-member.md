# ADR 0061: Reminders at the hour in each member's time zone

## Status

Accepted (#316). Amends decision 1 of
[ADR 0022](0022-reminder-delivery.md).

## Context

The daily push and email went out when the server's clock (`TZ`) reached
`REMINDER_HOUR`, for the server's day. A household whose server runs in UTC,
or members who live in different places, got reminders in the middle of the
night, and around midnight a reminder could list the wrong day's tasks.

Reminders belong to a member, not a property (ADR 0022, decision 7): one
member can see several properties, and members of one property can live
apart. A property's time zone would still be wrong for some of them.

## Decision

1. **Each member has a time zone**, an IANA name in `users.time_zone`
   (at most 64 characters; the API accepts only names the runtime knows).
   Null means the server's `TZ`, as before.
2. **The browser fills it in.** When the Today page loads settings with no
   time zone, it saves the browser's (`Intl.DateTimeFormat().resolvedOptions()`).
   The Reminders card shows it and lets the member choose another.
3. **The scheduler asks per member.** Every tick, `ReminderDelivery.run(now)`
   works out each recipient's local day and hour. A member whose hour has
   reached `REMINDER_HOUR` gets that local day's Today, claimed per member,
   channel and local day as before. A zone the runtime no longer knows falls
   back to the server's.

## Consequences

+ Reminders arrive in the morning wherever a member lives, for their own day.
+ No new configuration: `REMINDER_HOUR` keeps its meaning, read in the
  member's zone.
- A member ahead of the server can get a day's reminder before the server's
  day starts; the claim is per local day, so they still get one a day.
- A member who travels keeps their saved zone until they change it.
- Each tick still rebuilds Today for every recipient past their hour,
  as ADR 0022 noted.
