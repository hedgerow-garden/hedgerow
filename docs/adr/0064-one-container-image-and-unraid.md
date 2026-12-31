# ADR 0064: A one-container image, and Unraid templates

## Status

Accepted (#551).

## Context

Hedgerow runs as three containers: Postgres, the API (`hedgerow-api`), and
nginx with the web app (`hedgerow-web`), started together by
`deploy/compose.yaml`. Home servers such as Unraid add apps one container at
a time, each from a template with a settings form, and many households there
already run a Postgres they back up. Adding three apps and wiring them
together is more than most want to do, but some do want the API and web
apart: to update or restart them on their own, to run the API on another
machine, or to let their own reverse proxy route to each.

The web image found the API by a fixed name, `api:3000`, so it only worked
where the API container was called `api`.

The API also takes the visitor's address from the `X-Real-IP` header that
nginx sets, and limits sign-in attempts by it. It must never be reachable
except through nginx, or anyone could name a different address on each
attempt.

## Decision

1. **A third image, `hedgerow-app`** (`Dockerfile.app`), runs nginx and the API
   in one container. It uses the same nginx base, config, and security
   headers as `hedgerow-web`, the same API bundle, migrations, and catalog as
   `hedgerow-api`, and Node from the official Alpine image. Both run as the
   unprivileged nginx user (uid 101). Only port 8080 is published. The API
   listens on `127.0.0.1` alone (`API_LISTEN_HOST`), so nothing outside the
   container reaches it except through nginx. Postgres stays outside: set
   `DATABASE_URL`.
2. **A small shell entrypoint** (`scripts/docker/app-entrypoint.sh`) starts
   both, passes Docker's stop signal on to both, and stops the container as
   soon as either ends, so Docker's restart policy restarts the whole
   container. It needs no new dependency. The image stops with `SIGTERM`, not
   the nginx base's `SIGQUIT`, because the API needs TERM to finish its
   requests and close its database pool. Run it with an init (`--init`).
   BusyBox's `wait -n` does not return for a process killed by a signal, such
   as an out-of-memory kill, so each process runs under a subshell that waits
   for it with plain `wait` and tells the entrypoint when it ends.
3. **The web image's API address is a setting**, `API_ADDRESS` (default
   `api:3000`), filled into the nginx config when the container starts by the
   nginx image's own template step. Only that variable is replaced
   (`NGINX_ENVSUBST_FILTER`), so nginx's `$variables` are untouched.
4. **Unraid templates** for `hedgerow-app`, and for `hedgerow-api` with
   `hedgerow-web`, live in `deploy/unraid/`. They are installed by saving them
   into Unraid's user templates folder (docs/deploy.md, "Unraid").
   `scripts/ci/unraid-check.js` fails CI when
   the app and API templates offer different settings, or when the deploy
   guide documents a setting they lack.
5. **Guidance:** use `hedgerow-app` unless there is a reason to run the two
   apart. Running them apart is never a reason to publish the API's port.
   Scripts reach the API at `/api` through the web port in either case.

CI builds, scans, and smoke-tests the new image like the others
(`scripts/ci/app-image-smoke.sh`). The Release workflow publishes, signs, and
attests it. The daily image scan watches it, and records "not released yet"
until a release has it.

## Consequences

- One image is easier to install, and it exposes less: the API has no port
  on any network.
- A third image to build, scan, and publish. Its two bases (nginx and Node on
  Alpine) are pinned by digest and bumped by Dependabot like the others.
- If the API or nginx fails, both restart together. If one ever needs to
  restart alone, a supervisor such as s6-overlay would replace the entrypoint.
- A Community Applications listing would mean submitting to a repository
  outside hedgerow-garden. That is a later, separate step.
