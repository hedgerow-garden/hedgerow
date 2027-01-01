# Deploying Hedgerow

The [README](../README.md#install-with-docker) gets Hedgerow running in four
steps. This page is the reference for everything after that: configuration,
reaching it from other devices, HTTPS, backups, and upgrades. It applies to any
Docker host — a laptop, a home server or NAS, or a cloud VM.

## What runs

| Container | Image | Purpose |
|---|---|---|
| `web` | `ghcr.io/hedgerow-garden/hedgerow-web` (nginx, runs as uid 101) | Serves the app and proxies `/api` to the API. Published on port **8080**. |
| `api` | `ghcr.io/hedgerow-garden/hedgerow-api` (Node, runs as uid 1000) | REST API. On start it waits for the database, applies pending migrations, and loads the plant catalog on first boot. Not published. |
| `postgres` | `postgres:16-alpine` | Data, in the `open-garden_pgdata` volume. Not published. |

A fourth image, `ghcr.io/hedgerow-garden/hedgerow-app`, is the API and the web
app in one container, for hosts that add apps one container at a time
([Unraid](#unraid)). It is not in `compose.yaml`.

All three start with `docker compose up -d` and restart automatically unless
you stopped them. Each release's `compose.yaml` pins the image version; set
`OPEN_GARDEN_VERSION` in `.env` to run a different one.

**Building from source** uses `docker-compose.yml` in the repository instead:
the same containers built locally, started with `docker compose --profile app
up -d --build`. It also publishes Postgres on `127.0.0.1:5432` for development.
Both files use the project name `open-garden`, so they share the same data
volume.

### Verifying an image

Release images carry an SBOM and signed build provenance. With the
[GitHub CLI](https://cli.github.com/):

```bash
gh attestation verify oci://ghcr.io/hedgerow-garden/hedgerow-api:0.4.0 --owner hedgerow-garden
```

Images before 0.4.0 are `ghcr.io/thedude459/open-garden-{api,web}`; verify
those with `--owner thedude459`.

From the next release on, the release's `compose.yaml` is signed too
(`compose.yaml.sigstore.json` beside it). In the folder you downloaded it to:

```bash
gh attestation verify compose.yaml --owner hedgerow-garden
```

## Configuration

Put settings in `.env` next to `docker-compose.yml`, or set them as environment
variables in your host's Docker UI (common on a NAS). Never commit a real `.env`.

| Variable | Default | What it does |
|---|---|---|
| `POSTGRES_PASSWORD` | `open_garden` | Database password. Set your own before the **first** start: Postgres only reads it when it creates the `pgdata` volume. To change it later, change it inside Postgres too (see [Troubleshooting](#troubleshooting)). |
| `POSTGRES_USER`, `POSTGRES_DB` | `open_garden` | Database user and name. Same first-start rule. |
| `ADMIN_EMAIL` | unset | Gives the account with this email the admin role when the API starts. The account must already exist; see [Admin account](#admin-account). |
| `SEED_DEMO_USERS` | unset (off) | `true` creates `gardener@example.com` and `admin@example.com` with password `password123`. For trying the app only. |
| `PLACE_PROVIDER` | `live` | `live` uses real services for address lookup and map previews (OpenStreetMap Nominatim), hardiness zone and frost dates (computed from Open-Meteo's historical temperatures, worldwide), and the daily rain and evapotranspiration for watering (Open-Meteo). `fixture` uses built-in sample data and makes no outside calls; the tests and `.env.example` use it. |
| `WEB_HOST` | `127.0.0.1` | Address the web port binds to on the host. `0.0.0.0` makes it reachable from other devices. |
| `WEB_PORT` | `8080` | Host port for the web container. |
| `COOKIE_SECURE` | `false` | Set `true` when people reach the app over HTTPS, so the session cookie is only sent over TLS. |
| `PLANT_CATALOG_FILE` | unset | Not needed: the image bundles the [hedgerow-data](https://github.com/hedgerow-garden/hedgerow-data/releases) release it was tested with and imports it when the API starts. To use a newer release before the app ships it, mount `open-garden-catalog-<version>.json` and its `open-garden-catalog-<version>.json.sigstore.json` (both from the release) into the API container and set this to the JSON file's path. A file whose provenance attestation does not verify, or that does not match the schema, fails that import and nothing changes. |
| `CLIMATE_SOURCE` | `open-meteo` | Where a property's zone, frost dates, and monthly temperatures come from. `open-meteo` uses Open-Meteo's historical weather and falls back to NASA POWER when it is unreachable; `nasa-power` uses NASA POWER only (public domain, no usage limits), for installs whose use does not fit Open-Meteo's non-commercial terms. Watering still uses Open-Meteo's forecast for rain and evapotranspiration. |
| `API_DOCS` | unset (off) | `true` makes the API describe its routes at `/api/docs` and `/api/openapi.json` ([ADR 0059](adr/0059-openapi-from-zod-schemas.md)). For development; every route still needs a session, but an install need not advertise them. |
| `REMINDER_HOUR` | `7` | Hour of the day (0–23) the daily reminders go out, in each member's own time zone. |
| `LOG_LEVEL` | `log` | How much the API logs: `error`, `warn`, `log`, `debug` (adds per-request timings and health checks), or `verbose`. |
| `TZ` | `UTC` | The API container's time zone, for example `Europe/Berlin`. "Today" on the server follows it, and so do reminders for a member with no time zone of their own. |
| `APP_URL` | unset | The address people open the app at, for example `https://garden.example.com`. Used for the links in reminder and password reset emails. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | unset (push off) | Turn on push reminders. Generate a pair once with `docker run --rm node:24-alpine npx -y web-push generate-vapid-keys` and keep it: a new pair makes every device turn push on again. Set both or neither. People reach the app over HTTPS for push to work in browsers. |
| `VAPID_SUBJECT` | `APP_URL` | A `mailto:` or `https:` contact that push services can use to reach the admin. |
| `SMTP_HOST`, `SMTP_FROM` | unset (email off) | Turn on email: the daily summary, and password reset links when `APP_URL` is also set. Your mail server and the sender address; set both. |
| `SMTP_PORT` | `587` | `465` uses TLS from the start; other ports upgrade with STARTTLS when the server offers it. |
| `SMTP_USER`, `SMTP_PASSWORD` | unset | Mail server login, if it needs one. |
| `PHOTO_STORE` | `postgres` | Where journal photos are kept: `postgres`, in the database with everything else, or `s3`, in an S3 bucket ([Journal photos](#journal-photos)). |
| `PHOTO_S3_BUCKET` | unset | With `PHOTO_STORE=s3`, the bucket. It must exist. |
| `PHOTO_S3_ENDPOINT` | unset (AWS) | A self-hosted S3-compatible server's URL, for example `http://seaweedfs:8333`. |
| `PHOTO_S3_REGION` | `us-east-1` | The bucket's region; most self-hosted servers accept any. |
| `PHOTO_S3_ACCESS_KEY_ID`, `PHOTO_S3_SECRET_ACCESS_KEY` | unset | The key the API uses; set both. Unset, the AWS SDK finds credentials itself (environment, profile, or instance role). Give it read, write, and delete on the bucket only. |
| `PHOTO_S3_FORCE_PATH_STYLE` | `true` with an endpoint, else `false` | Name the bucket in the path (`host/bucket/key`) rather than the host name, as most self-hosted servers need. |

The API's `DATABASE_URL`, `PORT`, and `NODE_ENV` are set by
`docker-compose.yml`; you do not need them in `.env`. `CORS_ORIGIN` only
matters for the development setup in [CONTRIBUTING.md](../CONTRIBUTING.md).

### Reminders

With push or email set up, the API sends each member one reminder a day at
`REMINDER_HOUR` in their own time zone: the watering, feeding, and harvest tasks due or overdue, as
on the Today page. Each member turns push on per device, and the daily email
on or off, at the bottom of the Today page. The app fills in a member's
time zone from their browser, and they can change it there. Nothing is sent to members who
have not turned it on. Push messages go through the browser maker's push
service (Google, Mozilla, Apple, or Microsoft); they are encrypted, and list
task names only. See [ADR 0022](adr/0022-reminder-delivery.md) and
[ADR 0061](adr/0061-reminder-time-zone-per-member.md).

### Journal photos

A household's journal holds photos, shrunk on the device to at most 1600 px
(a few hundred KB each). By default they are kept in Postgres, so a `pg_dump`
holds them. With `PHOTO_STORE=s3` the API keeps them in an S3 bucket
instead: AWS, or a server you run, such as SeaweedFS or Garage. Back that
bucket up as well, since `pg_dump` then holds only what each photo is.
Changing `PHOTO_STORE` later does not move photos already kept; they stop
showing until moved by hand. See [ADR 0063](adr/0063-journal-and-photo-store.md).

### Outside services

By default (`PLACE_PROVIDER=live`), the API sends the addresses people look up to OpenStreetMap Nominatim and the garden's coordinates to Open-Meteo
(forecast and historical weather) and, when Open-Meteo is unreachable or `CLIMATE_SOURCE=nasa-power`, to NASA POWER, and browsers load OpenStreetMap's map tiles for the property maps. A pinned point is sent to Nominatim to name what is near it, and once after an upgrade the API sends the pin of each property saved before its country was kept, to learn that country for pest advice ([ADR 0045](adr/0045-pest-advice.md)). These are
free services with usage policies (Nominatim allows about one request per
second; Open-Meteo's free tier is for non-commercial use). A household
install stays far inside them. If you host for many people, check their terms.

## Unraid

Templates in [`deploy/unraid/`](../deploy/unraid) add Hedgerow as an Unraid
app. Postgres is not included: use a Postgres 16 you already run, with a user
and database for Hedgerow. Hedgerow creates its tables when it starts.

1. Save the templates into Unraid's user templates folder, from the Unraid
   terminal:

   ```bash
   cd /boot/config/plugins/dockerMan/templates-user
   for t in app api web; do
     wget -qO "my-hedgerow-$t.xml" \
       "https://raw.githubusercontent.com/hedgerow-garden/hedgerow/main/deploy/unraid/hedgerow-$t.xml"
   done
   ```

2. On the **Docker** page, **Add Container**, and pick a template:
   - **`hedgerow-app`**: Hedgerow in one container. Set **Database URL**, for
     example `postgresql://hedgerow:PASSWORD@192.168.1.10:5432/hedgerow`.
   - **`hedgerow-api`** and **`hedgerow-web`**: the two halves, apart. First
     make a Docker network for them (`docker network create hedgerow` in the
     Unraid terminal), and add both to it. Keep the API container named
     `hedgerow-api`, or set **API address** in `hedgerow-web` to its
     `name:3000`.
3. Open the web port (8080 by default). Settings under **Show more settings**
   are the same as in [Configuration](#configuration).

Every template sets `--init`, which the one-container image needs to stop
cleanly, and drops the containers' Linux capabilities, as `compose.yaml` does.

**Which to use.** Use `hedgerow-app` unless you need the two apart. It is one
app to add and update, and its API listens only inside the container, so
nothing on your network reaches the API except through nginx. Use
`hedgerow-api` with `hedgerow-web` to update or restart them on their own, to
run the API on another machine, or to have your own reverse proxy route to
each. Even then, do not publish the API's port. The API trusts the visitor
address nginx gives it, and limits sign-in attempts by that address. If the
API's port were reachable directly, anyone could send a different address on
each attempt. Scripts and other tools reach the API at `/api` through the web
port with either setup ([ADR 0064](adr/0064-one-container-image-and-unraid.md)).

The same images run on any Docker host this way. For example, `hedgerow-app`:

```bash
docker run -d --name hedgerow --init --restart unless-stopped \
  --cap-drop ALL --security-opt no-new-privileges:true -p 8080:8080 \
  -e DATABASE_URL=postgresql://hedgerow:PASSWORD@db-host:5432/hedgerow \
  ghcr.io/hedgerow-garden/hedgerow-app:latest
```

## Reaching it from other devices

1. Set `WEB_HOST=0.0.0.0` and run `docker compose up -d`.
2. Open `http://<host-ip>:8080` from another device on the same network.
3. Allow the port in the host's firewall if needed. To use port 80, set
   `WEB_PORT=80` or map host port 80 to container port 8080 in your Docker UI.

Anyone who can reach the page can register an account, and accounts only see
properties they own or were invited to. Do not expose port 8080 directly to the
internet; put HTTPS in front of it (next section) or use a VPN.

## HTTPS

Run a TLS-terminating reverse proxy in front of the `web` container and set
`COOKIE_SECURE=true`. With [Caddy](https://caddyserver.com/), which gets a
certificate automatically:

```caddyfile
garden.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Any proxy works (nginx, Traefik, your NAS's reverse proxy, a Cloudflare
Tunnel). Keep `WEB_HOST=127.0.0.1` if the proxy runs on the same machine.

Let large request bodies through on `/api/gardens/restore`, where a household
uploads a property's backup archive with all its photos (several GB for years
of photos), and wait up to an hour for the answer there. Allow 6 MB on
`/api/gardens/<id>/journal/<entry>/photos` (one journal photo), and 1 MB
elsewhere (a planting's photo). Caddy has no limit by default. With nginx in
front, set these for the restore path:

```nginx
client_max_body_size 20g;
proxy_request_buffering off;
proxy_read_timeout 1h;
```

and `client_max_body_size 6m;` for the photo path. nginx's default of 1 MB
refuses larger backups and photos. A Cloudflare Tunnel caps a request at
100 MB, so restore a large backup from inside your network
([ADR 0067](adr/0067-backup-archive.md)).

The `web` container takes each visitor's address from the `X-Forwarded-For`
header your proxy adds, so sign-in limits apply per visitor rather than to
everyone at once. It believes that header only from loopback and private
addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`), which
covers a proxy on the same machine, in Docker, or on your network. A device on
your own network could therefore claim another address; one on the internet
cannot.

Set `COOKIE_SECURE=true` explicitly: the `web` container's nginx passes its own
scheme (`http`) to the API, so the API cannot tell from headers that the
browser used HTTPS. The `web` container already sends a strict
Content-Security-Policy and other security headers; add HSTS at your proxy
once HTTPS works.

## Backups

Everything is in Postgres, journal photos included unless `PHOTO_STORE=s3`
(then back up the bucket too). Back up with `pg_dump`, which works while the app is
running:

```bash
docker compose exec -T postgres pg_dump -U open_garden -Fc open_garden > hedgerow-$(date +%F).dump
```

Keep copies somewhere other than this machine. To restore a dump, stop the API
first, then load it over the current data:

```bash
docker compose stop api web
docker compose exec -T postgres pg_restore -U open_garden -d open_garden --clean --if-exists < hedgerow-2026-11-08.dump
docker compose up -d
```

Use your own user and database names if you changed `POSTGRES_USER` or
`POSTGRES_DB`.

A household can also back up one property from its Settings → Export, and
restore that file from Properties as a new property, on this install or
another ([ADR 0056](adr/0056-property-backup.md)). That is not a substitute
for `pg_dump`: it leaves out accounts, members, and the plant catalog. It
does hold the property's journal, photos and all.

## Upgrading

```bash
docker compose exec -T postgres pg_dump -U open_garden -Fc open_garden > before-upgrade.dump
curl -fsSLO https://github.com/hedgerow-garden/hedgerow/releases/latest/download/compose.yaml
docker compose up -d
```

Read the release notes first. To pick a specific version, download that
release's `compose.yaml` or set `OPEN_GARDEN_VERSION`. When building from
source, run `git pull && docker compose --profile app up -d --build` instead.

The API applies any new database migrations when it starts; each one runs once.
Check `docker compose logs api` if it does not become healthy.

Postgres itself stays on major version 16. A move to a newer major version
needs a dump and restore into a fresh volume; it will be documented when the
project makes that move.

## Admin account

The admin role is only needed for the plant-catalog pipeline page
(`/admin/pipeline`); the catalog loads by itself on first boot. To make your
own account an admin:

1. Register it in the app as usual.
2. Add `ADMIN_EMAIL=you@example.com` to `.env`.
3. Restart the API: `docker compose up -d --force-recreate api`.
   The log says `ADMIN_EMAIL: you@example.com has the admin role`.
4. Sign out and in again.

The setting only promotes an account that already exists, and only when the
API starts. Email addresses are not verified, so promoting at sign-up would
let whoever registers that address first become admin. Removing the setting
later does not take the role away.

## Forgotten passwords

With SMTP and `APP_URL` set, the sign-in page offers **Forgot password?** and
emails a link that works once, for an hour. Without them (or when the email
does not arrive), make the link yourself and pass it on:

```sh
docker compose exec api node dist/reset-link.js person@example.com
```

It prints the link (with `APP_URL` in front when set; otherwise put the
address you open Hedgerow at in front of the path). Using the link signs
that person out everywhere. A member who still knows their password changes it
on the **Account** page, which also has **Delete account**.

## Logs

`docker compose logs api` shows one line per request, with its method, path,
status, time in milliseconds, and an id. The same id is sent back in the
`X-Request-Id` header, and an error's line repeats it, so a failure can be
traced to the request that caused it. Paths are logged without their query.
`docker compose logs web` (nginx) does the same, and leaves out the Referer.
Password reset links and members' calendar links carry their token in the
query, so if your reverse proxy keeps an access log, set it to leave out the
query string too, or keep that log private.

Sign-ins, lockouts, password changes and resets, account deletions, and
catalog runs each log a line starting `security.`:

```bash
docker compose logs api | grep security.
```

They name an account by its id, or, before sign-in, by `account=`: a short
fingerprint of the email address, the same for every attempt on that
address, so the address itself is never written. Passwords, tokens, and
reset links are never logged. Many `security.sign_in_failed` or
`security.locked_out` lines from one `ip=` mean someone is guessing passwords.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `bind: address already in use` naming 8080 or 5432 | Another program uses the port. Stop it, or set `WEB_PORT`. For 5432, stop the other Postgres. |
| `api` never becomes healthy | `docker compose logs api`. Common causes are below. |
| `ADMIN_EMAIL: no account for … yet` in the API log | Register that email in the app, then restart the API. |
| `password authentication failed for user` | `POSTGRES_PASSWORD` changed after the volume was created. Set it back, or change it in Postgres: `docker compose exec postgres psql -U open_garden -c "ALTER USER open_garden PASSWORD 'new-password'"`. |
| Address lookup returns sample places | `PLACE_PROVIDER` is set to `fixture`, often because `.env` was copied from `.env.example`. Remove it or set `live`. |
| Signing in seems to work, then you are back at the sign-in page | `COOKIE_SECURE=true` while the browser uses plain `http://`, so the browser drops the cookie. Use HTTPS, or set it back to `false`. |
