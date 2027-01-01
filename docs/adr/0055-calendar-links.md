# ADR 0055: Calendar links

## Status

Accepted (#301).

## Context

A household's tasks and sowing windows are on the Tasks, Calendar, and Today
pages, and in the daily push and email (ADR 0022). Many people plan their
week in a calendar app instead, and #301 asks for an iCal feed per property to
subscribe to. A calendar app fetches a feed by URL on its own schedule and
cannot sign in, so the session cookie (ADR 0002) cannot protect it: the URL
itself has to be the key.

## Decision

1. **One link per member and property.** Settings → Export → Calendar makes
   it. The feed reads what that member can read, with their access checked on
   every fetch: it stops working when they leave the property, and goes with
   their account or the property.
2. **Shown once, stored as a hash.** The token is 32 random bytes as hex.
   Only its SHA-256 is kept, in `calendar_feeds` (migration 0033), as
   for sessions and reset links (ADR 0036). Settings shows the link when it
   is made, to copy or open as `webcal:`, and later only the day it was made.
   A lost link is replaced by making a new one, which stops the old one.
   **Turn off** deletes it.
3. **The token is in the query:** `GET /api/calendar.ics?token=…`. The API's
   request log writes paths without their query (as for reset links), and the
   web image's nginx now logs the path without its query or Referer, so
   neither log keeps a token. An unknown, replaced, or malformed token is a
   404, like a property the member cannot see. Tokens are 256 bits, so no
   rate limit guards guessing.
4. **What it shows:**
   - every task the Tasks page lists, on its due day, worded as on Today
     ("Water Tomato (Cherry)", "Scout for Aphids"), with the bed; optional
     tasks are left out, as Today leaves them out. A task's event keeps its UID
     when it moves, so the calendar updates it instead of adding another;
   - the current season's indoor start, sowing, planting out, and fall sowing
     windows of the crops on the property's calendar that are not planted yet.

   All are all-day events, so no time zone is involved. "Today" is the
   member's own day, in their time zone, as for the daily reminders
   (ADR 0061); a member with none has the server's. The feed asks to be fetched
   again every six hours (`REFRESH-INTERVAL`); apps decide for themselves, and
   Google Calendar can take a day.
5. **Built per request** by `CalendarFeedService` in `care-reminders`, from the
   same services as the Tasks and Calendar pages. Nothing is cached, so a
   fetch always matches the app.

## Consequences

- A member can see their garden's tasks beside the rest of their week without
  opening Hedgerow. Completing a task is still done in Hedgerow.
- Anyone who gets a member's link can read that property's tasks and windows
  until the member replaces or turns it off. It reads only, and only that
  property.
- A reverse proxy in front of Hedgerow keeps its own access log, which may
  write query strings; `docs/deploy.md` says so.
- Each fetch rebuilds the property's tasks, including the watering outlook. At
  household scale, a few apps fetching every few hours costs nothing to speak
  of.
