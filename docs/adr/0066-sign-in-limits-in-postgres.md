# ADR 0066: Sign-in limits kept in Postgres

## Status

Accepted. Amends [ADR 0036](0036-account-basics.md), whose limits were held in
memory.

## Context

The API limits failed attempts so passwords cannot be guessed and accounts
cannot be probed:
- sign-ins by email address and by client IP;
- reset emails by address;
- reset links by client IP;
- wrong passwords by member.

The counts lived in each API process's memory. A restart cleared every
lockout, and an operator running two API containers behind one proxy would
let each one count separately. The Unraid templates (ADR 0064) already let an
operator run the API on its own.

## Decision

1. **One table, `auth_failures`.** It has one row per failed attempt: the key
   hash and the time. It is indexed by key and time for the count, and by
   time for clean-up.
2. **Only hashes.** The limiter hashes `scope:key` with SHA-256 before the
   store sees it. A key is an email address, IP, or member id, and the scope
   names the limit. The table holds no address or IP, and one key is counted
   apart in each limit.
3. **A port.** `FailureLimiter` in `@hedgerow/auth` declares a `FailureStore`
   (`since`, `add`, `clear`), and `AuthFailureRepository` in
   `@hedgerow/account-data` implements it (ADR 0057). The API builds one
   `AuthLimits` that both controllers share.
4. **Clean-up on write.** Each failure written deletes every key's failures
   older than a day, the longest window a limiter may use; the constructor
   refuses a longer one. No timer or job is needed.
5. **Same limits.** The numbers and windows are unchanged: 5 sign-ins per
   address, 30 failures per IP, 3 reset emails per address, and 5 wrong
   passwords per member, each in 15 minutes.

## Consequences

+ A lockout survives a restart, and API instances share it.
+ A leaked database names no one by their failed sign-ins.
- Every limited request reads the table, and every failure writes it. One
  indexed read and a small transaction are far cheaper than the bcrypt check
  beside them.
- Two requests at the same moment can both pass a limit that has one attempt
  left. The limit slows guessing; it is not a hard count.
- The e2e stack clears the table at the start of each run. Every test comes
  from one IP, so a second run within 15 minutes would otherwise meet the
  first run's failures.
