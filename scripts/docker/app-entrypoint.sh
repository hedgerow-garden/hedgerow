#!/bin/sh
# hedgerow-app: the API and nginx in one container (ADR 0064). Starts both,
# passes Docker's stop signal to both, and stops the container as soon as
# either ends for any reason (an error, an out-of-memory kill), so Docker's
# restart policy brings the whole container back instead of leaving half of
# it running. Run with an init (`--init`, or `init: true` in Compose) so
# stopped processes are reaped.
#
# ponytail: one ending takes the other down with it, so both restart
# together; give each its own supervisor (s6-overlay) if one ever needs to
# restart alone.
set -u
main=$$

# run <command...>: runs it, passes TERM on to it, waits for it to end, then
# tells the main script (USR1). Plain `wait`: BusyBox's `wait -n` never
# returns for a job killed by a signal.
run() {
  "$@" &
  child=$!
  trap 'kill -TERM "$child" 2>/dev/null' TERM
  wait "$child"
  # Interrupted by TERM: wait again for the process to finish.
  wait "$child" 2>/dev/null
  kill -USR1 "$main" 2>/dev/null
}

# The API: migrations, catalog import, then the server, as in hedgerow-api.
(run sh /app/api-entrypoint.sh) &
api=$!
# nginx through its own entrypoint, which fills API_ADDRESS into the config.
(run /docker-entrypoint.sh nginx -g 'daemon off;') &
web=$!

status=0
stopping=0
stop() { # stop <exit status>: ends both, once
  [ "$stopping" = 1 ] && return
  stopping=1
  status=$1
  kill -TERM "$api" "$web" 2>/dev/null
}
# Docker asking is a clean stop; either one ending on its own is not.
trap 'stop 0' TERM INT
trap 'echo "hedgerow-app: the API or nginx stopped; stopping the container" >&2; stop 1' USR1

# Each trap interrupts `wait`, so wait until both halves have ended.
while kill -0 "$api" 2>/dev/null || kill -0 "$web" 2>/dev/null; do
  wait
done
exit "$status"
