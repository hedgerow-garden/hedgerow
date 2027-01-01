# hedgerow-app: the API and the web app in one container (ADR 0064), for a
# single-app install such as an Unraid template. Postgres stays outside: set
# DATABASE_URL. The same files and settings as hedgerow-api and hedgerow-web;
# only nginx is published, on 8080, and the API listens on 127.0.0.1 alone.
# Base images are pinned by digest; Dependabot (docker ecosystem) bumps them.

# Build once on the runner's own platform; the output (JS and static files) runs anywhere.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
ENV NX_DAEMON=false
RUN node scripts/docker/build-api.mjs && npx nx build web --configuration=production

# Node for the API, built for Alpine (musl) like the nginx image below.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS node

# Runtime: nginx mainline (see Dockerfile.web) with Node beside it, both as the
# unprivileged nginx user (uid 101).
FROM nginxinc/nginx-unprivileged:mainline-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e
# Apply Alpine security fixes released after the pinned base image was built
# (#355); Node needs the C++ runtime.
ARG OS_PACKAGES_DATE=unset
USER 0
# Unpinned on purpose: like the upgrade beside it, these take the base
# release's current fixes (ADR 0041); a pinned version vanishes from Alpine's
# mirrors once it is replaced, which would break the build.
# hadolint ignore=DL3018
RUN echo "OS packages as of ${OS_PACKAGES_DATE}" \
    && apk upgrade --no-cache \
    && apk add --no-cache libstdc++ libgcc
COPY --from=node /usr/local/bin/node /usr/local/bin/node
USER 101:101
ENV NODE_ENV=production \
    NODE_OPTIONS=--enable-source-maps \
    COOKIE_SECURE=false \
    PORT=3000 \
    API_LISTEN_HOST=127.0.0.1 \
    API_ADDRESS=127.0.0.1:3000 \
    NGINX_ENVSUBST_FILTER=^API_ADDRESS$
WORKDIR /app
COPY --from=build --chown=root:root /app/dist/api-runtime ./dist
COPY --chown=root:root libs/database/migrations ./libs/database/migrations
COPY --chown=root:root libs/plant-provider/catalog ./libs/plant-provider/catalog
COPY --chown=root:root scripts/docker/api-entrypoint.sh ./api-entrypoint.sh
COPY --chown=root:root scripts/docker/app-entrypoint.sh ./app-entrypoint.sh
COPY apps/web/nginx.conf /etc/nginx/templates/default.conf.template
COPY apps/web/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /app/dist/web/browser /usr/share/nginx/html
EXPOSE 8080
# Through nginx to the API, so it fails when either is down.
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# The nginx base image stops with SIGQUIT; the entrypoint passes TERM on to
# both, which the API needs to finish its requests and close its database pool.
STOPSIGNAL SIGTERM
ENTRYPOINT []
CMD ["sh", "/app/app-entrypoint.sh"]
